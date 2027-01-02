// Lightweight media-duration probe used while preflighting matched music sources. It reads only
// the first/tail ranges of a resolved audio URL and parses container headers (MP3, FLAC, MP4),
// so 30-second preview URLs can be rejected before they are shown or played.
const PROBE_TIMEOUT_MS = 4_000;
const FIRST_RANGE_BYTES = 65_536;
const TAIL_RANGE_BYTES = 262_144;

const MPEG1_LAYER3_BITRATES = [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 0];
const MPEG2_LAYER3_BITRATES = [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160, 0];
const MPEG1_SAMPLE_RATES = [44100, 48000, 32000];
const MPEG2_SAMPLE_RATES = [22050, 24000, 16000];
const MPEG25_SAMPLE_RATES = [11025, 12000, 8000];

function ascii(bytes: Uint8Array, start: number, end: number): string {
  let text = "";
  for (let index = start; index < end && index < bytes.length; index += 1) text += String.fromCharCode(bytes[index]);
  return text;
}

function readU32(bytes: Uint8Array, offset: number): number {
  if (offset < 0 || offset + 4 > bytes.length) return 0;
  return ((bytes[offset] << 24) >>> 0) + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3];
}

function parseContentLength(value: string | null): number | null {
  if (!value) return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
}

function parseContentRangeTotal(value: string | null): number | null {
  if (!value) return null;
  const match = /bytes\s+\d+-\d+\/(\d+)/i.exec(value);
  if (!match) return null;
  const total = Number(match[1]);
  return Number.isFinite(total) && total > 0 ? total : null;
}

async function readAtMost(response: Response, limit: number): Promise<Uint8Array> {
  if (!response.body) {
    const buffer = new Uint8Array(await response.arrayBuffer());
    return buffer.length > limit ? buffer.subarray(0, limit) : buffer;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (total < limit) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      const remaining = limit - total;
      const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value;
      chunks.push(chunk);
      total += chunk.byteLength;
      if (chunk.byteLength < value.byteLength) break;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

async function fetchMediaRange(
  url: string,
  headers: Record<string, string>,
  start: number,
  end: number,
  signal: AbortSignal,
): Promise<{ bytes: Uint8Array; totalSize: number | null }> {
  const requestHeaders: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    if (key.toLowerCase() !== "range" && typeof value === "string") requestHeaders[key] = value;
  }
  requestHeaders.Range = `bytes=${start}-${end}`;
  const response = await fetch(url, { headers: requestHeaders, signal });
  const totalSize =
    parseContentRangeTotal(response.headers.get("content-range")) ??
    (response.status === 200 ? parseContentLength(response.headers.get("content-length")) : null);
  if (!response.ok && response.status !== 206) return { bytes: new Uint8Array(0), totalSize };
  const bytes = await readAtMost(response, Math.max(1, end - start + 1));
  return { bytes, totalSize };
}

function id3v2Size(bytes: Uint8Array): number | null {
  if (bytes.length < 10 || ascii(bytes, 0, 3) !== "ID3") return null;
  if ((bytes[6] & 0x80) || (bytes[7] & 0x80) || (bytes[8] & 0x80) || (bytes[9] & 0x80)) return null;
  const size = ((bytes[6] & 0x7f) << 21) | ((bytes[7] & 0x7f) << 14) | ((bytes[8] & 0x7f) << 7) | (bytes[9] & 0x7f);
  const footer = (bytes[5] & 0x10) !== 0 ? 10 : 0;
  return 10 + size + footer;
}

function mp3DurationFromBytes(bytes: Uint8Array, absoluteOffset: number, totalSize: number | null): number | null {
  if (!totalSize || totalSize <= absoluteOffset) return null;
  const limit = Math.min(bytes.length - 4, 4096);
  for (let index = 0; index <= limit; index += 1) {
    if (bytes[index] !== 0xff || (bytes[index + 1] & 0xe0) !== 0xe0) continue;
    const versionBits = (bytes[index + 1] >> 3) & 0x03;
    const layerBits = (bytes[index + 1] >> 1) & 0x03;
    if (versionBits === 1 || layerBits !== 1) continue; // Layer III only
    const bitrateIndex = (bytes[index + 2] >> 4) & 0x0f;
    if (bitrateIndex === 0 || bitrateIndex === 15) continue;
    const sampleRateIndex = (bytes[index + 2] >> 2) & 0x03;
    if (sampleRateIndex === 3) continue;
    const bitrateKbps = versionBits === 3 ? MPEG1_LAYER3_BITRATES[bitrateIndex] : MPEG2_LAYER3_BITRATES[bitrateIndex];
    if (!bitrateKbps) continue;
    const sampleRate =
      versionBits === 3
        ? MPEG1_SAMPLE_RATES[sampleRateIndex]
        : versionBits === 2
          ? MPEG2_SAMPLE_RATES[sampleRateIndex]
          : MPEG25_SAMPLE_RATES[sampleRateIndex];
    if (!sampleRate) continue;
    const audioStart = absoluteOffset + index;
    const duration = ((totalSize - audioStart) * 8) / (bitrateKbps * 1000);
    return Number.isFinite(duration) && duration > 0 ? duration : null;
  }
  return null;
}

function flacDurationFromBytes(bytes: Uint8Array): number | null {
  if (bytes.length < 26 || ascii(bytes, 0, 4) !== "fLaC") return null;
  if ((bytes[4] & 0x7f) !== 0) return null;
  const sampleRate = (bytes[18] << 12) | (bytes[19] << 4) | (bytes[20] >> 4);
  const totalSamples =
    (bytes[21] & 0x0f) * 4294967296 +
    (((bytes[22] << 24) >>> 0) + (bytes[23] << 16) + (bytes[24] << 8) + bytes[25]);
  if (sampleRate <= 0 || totalSamples <= 0) return null;
  return totalSamples / sampleRate;
}

function findMvhdDuration(bytes: Uint8Array): number | null {
  const marker = "mvhd";
  for (let index = 4; index + 4 <= bytes.length; index += 1) {
    if (ascii(bytes, index, index + 4) !== marker) continue;
    const boxStart = index - 4;
    const version = bytes[boxStart + 8];
    if (version === 1) {
      if (boxStart + 40 > bytes.length) continue;
      const timescale = readU32(bytes, boxStart + 28);
      const high = readU32(bytes, boxStart + 32);
      const low = readU32(bytes, boxStart + 36);
      const duration = high * 4294967296 + low;
      if (timescale > 0 && duration > 0) return duration / timescale;
    } else if (version === 0) {
      if (boxStart + 28 > bytes.length) continue;
      const timescale = readU32(bytes, boxStart + 20);
      const duration = readU32(bytes, boxStart + 24);
      if (timescale > 0 && duration > 0) return duration / timescale;
    }
  }
  return null;
}

/** Best-effort duration parsing from an audio prefix/tail/container header; null when unknown. */
export async function probeMusicMediaDuration(
  url: string,
  headers: Record<string, string> = {},
  signal?: AbortSignal,
): Promise<number | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    const first = await fetchMediaRange(url, headers, 0, FIRST_RANGE_BYTES - 1, controller.signal);
    const bytes = first.bytes;
    let totalSize = first.totalSize;
    if (bytes.length === 0) return null;
    if (totalSize === null) {
      try {
        const headHeaders: Record<string, string> = {};
        for (const [key, value] of Object.entries(headers)) {
          if (typeof value === "string") headHeaders[key] = value;
        }
        const head = await fetch(url, { method: "HEAD", headers: headHeaders, signal: controller.signal });
        if (head.ok) totalSize = parseContentLength(head.headers.get("content-length"));
      } catch {
        // HEAD is only an optimization for MP3 byte-size estimation.
      }
    }

    if (ascii(bytes, 0, 3) === "ID3") {
      const audioStart = id3v2Size(bytes);
      if (audioStart !== null) {
        if (audioStart < bytes.length) {
          const duration = mp3DurationFromBytes(bytes.subarray(audioStart), audioStart, totalSize);
          if (duration !== null) return duration;
        } else if (totalSize && audioStart < totalSize) {
          const audio = await fetchMediaRange(
            url,
            headers,
            audioStart,
            Math.min(totalSize - 1, audioStart + 4095),
            controller.signal,
          );
          totalSize = audio.totalSize ?? totalSize;
          const duration = mp3DurationFromBytes(audio.bytes, audioStart, totalSize);
          if (duration !== null) return duration;
        }
        return null;
      }
    }

    const flac = flacDurationFromBytes(bytes);
    if (flac !== null) return flac;

    const mp3 = mp3DurationFromBytes(bytes, 0, totalSize);
    if (mp3 !== null) return mp3;

    if (bytes.length >= 8 && ascii(bytes, 4, 8) === "ftyp") {
      const fromHead = findMvhdDuration(bytes);
      if (fromHead !== null) return fromHead;
      if (totalSize && totalSize > bytes.length) {
        const tailStart = Math.max(0, totalSize - TAIL_RANGE_BYTES);
        const tail = await fetchMediaRange(url, headers, tailStart, totalSize - 1, controller.signal);
        const fromTail = findMvhdDuration(tail.bytes);
        if (fromTail !== null) return fromTail;
      }
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/** Exported for unit tests; parses duration from an already fetched audio prefix. */
export function durationFromAudioBytes(bytes: Uint8Array, totalSize: number | null = bytes.length): number | null {
  if (ascii(bytes, 0, 3) === "ID3") {
    const audioStart = id3v2Size(bytes);
    if (audioStart === null) return null;
    if (audioStart < bytes.length) {
      return mp3DurationFromBytes(bytes.subarray(audioStart), audioStart, totalSize);
    }
    return null;
  }
  const flac = flacDurationFromBytes(bytes);
  if (flac !== null) return flac;
  const mp3 = mp3DurationFromBytes(bytes, 0, totalSize);
  if (mp3 !== null) return mp3;
  return bytes.length >= 8 && ascii(bytes, 4, 8) === "ftyp" ? findMvhdDuration(bytes) : null;
}
