import { expect, test } from "nsh/test";
import { durationFromAudioBytes } from "./media-probe";

function putAscii(bytes: Uint8Array, offset: number, text: string) {
  for (let index = 0; index < text.length; index += 1) bytes[offset + index] = text.charCodeAt(index);
}

test("parses an MP3 preview/full duration from total byte size and frame bitrate", () => {
  const mp3 = new Uint8Array([0xff, 0xfb, 0x90, 0x00, 0, 0, 0, 0]);
  const fullSize = (240 * 128_000) / 8; // 240 s at 128 kbps
  const previewSize = (30 * 128_000) / 8;
  expect(Math.round(durationFromAudioBytes(mp3, fullSize)!)).toBe(240);
  expect(Math.round(durationFromAudioBytes(mp3, previewSize)!)).toBe(30);
});

test("parses FLAC STREAMINFO duration", () => {
  const bytes = new Uint8Array(42);
  putAscii(bytes, 0, "fLaC");
  const sampleRate = 44_100;
  const channels = 2;
  const bps = 16;
  const totalSamples = sampleRate * 180;
  const high = (sampleRate << 12) | ((channels - 1) << 9) | ((bps - 1) << 4) | Math.floor(totalSamples / 4294967296);
  const low = totalSamples >>> 0;
  bytes.set([(high >>> 24) & 255, (high >>> 16) & 255, (high >>> 8) & 255, high & 255], 18);
  bytes.set([(low >>> 24) & 255, (low >>> 16) & 255, (low >>> 8) & 255, low & 255], 22);
  expect(Math.round(durationFromAudioBytes(bytes)!)).toBe(180);
});

test("parses MP4 mvhd duration", () => {
  const bytes = new Uint8Array(40);
  putAscii(bytes, 4, "ftyp");
  putAscii(bytes, 12, "mvhd");
  bytes[16] = 0; // version 0
  bytes[30] = 0x03;
  bytes[31] = 0xe8; // timescale 1000
  bytes[32] = 0x00;
  bytes[33] = 0x02;
  bytes[34] = 0xbf;
  bytes[35] = 0x20; // duration 180000
  expect(Math.round(durationFromAudioBytes(bytes)!)).toBe(180);
});
