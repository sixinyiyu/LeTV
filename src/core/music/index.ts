// Music sources as the UI sees them: configured instances, plugin calls for each music action
// (`search`, `getMediaSource`, albums, artists, top lists, lyrics), and cross-source matching.
import {
  Music,
  type MusicItem,
  type MusicLyric,
  type MusicPage,
  type MusicTopListGroup,
  type PluginManifest,
  type Resolved,
} from "tv-native";
import { MAX_AGGREGATE_MUSIC_BYTES, fetchSourceAggregate, fetchVerifiedAggregateItem } from "../lib/aggregate";
import { MAX_SIZE } from "../lib/plugin-source";
import { errorMessage } from "../lib/error";
import { createMusicRef, installPluginSource, listPlugins, readPluginManifest, type PluginInfo } from "../plugins";
import {
  addMusicSource,
  findMusicSource,
  hasDuplicateMusicSource,
  musicSources,
  type MusicSourceRecord,
} from "./store";
import { fetchLrclibLyrics } from "./lrclib";
import { parseLyrics } from "./lyrics";
import { directMusicMedia } from "./direct";
import { probeMusicMediaDuration } from "./media-probe";
import { musicQualityPref } from "./prefs";
import type { MusicResolvedMedia } from "./session";

export {
  MUSIC_SOURCES_STORAGE_KEY,
  addMusicSource,
  findMusicSource,
  hasDuplicateMusicSource,
  musicSources,
  removeMusicSource,
  renameMusicSource,
  type MusicSourceRecord,
} from "./store";
export {
  MUSIC_ONLINE_LYRICS_STORAGE_KEY,
  MUSIC_PLAYER_THEMES,
  MUSIC_PLAYBACK_MODES,
  MUSIC_QUALITIES,
  musicPlaybackModePref,
  musicPlayerThemePref,
  musicQualityPref,
  onlineLyricsPref,
  setMusicPlaybackModePref,
  setMusicPlayerThemePref,
  setMusicQualityPref,
  setOnlineLyricsPref,
  type MusicPlayerTheme,
  type MusicPlaybackMode,
  type MusicQuality,
} from "./prefs";
export {
  findActiveLyricLine,
  findActiveLyricWord,
  parseLyrics,
  parseWordSync,
  type LyricLine,
  type LyricWord,
  type ParsedLyrics,
} from "./lyrics";
export { fetchLrclibLyrics, type OnlineLyrics } from "./lrclib";
export {
  nextMusicIndex,
  previousMusicIndex,
  type MusicPlayItem,
  type MusicSession,
} from "./session";
export {
  MUSIC_PLAYLISTS_STORAGE_KEY,
  MUSIC_PLAYLIST_COLORS,
  MUSIC_RECENT_LIMIT,
  MUSIC_RECENT_PREVIEW_LIMIT,
  MUSIC_RECENT_STORAGE_KEY,
  addTrackToMusicPlaylist,
  clearMusicRecent,
  createMusicPlaylist,
  deleteMusicPlaylist,
  findMusicPlaylist,
  moveMusicPlaylistTrack,
  musicPlaylistTitleTaken,
  musicPlaylists,
  musicRecent,
  musicRecentLoaded,
  musicTrackKey,
  pruneExpiredMusicRecent,
  recordMusicRecent,
  removeMusicRecent,
  removeTrackFromMusicPlaylist,
  renameMusicPlaylist,
  toMusicLibraryTrack,
  updateMusicPlaylist,
  type AddTrackResult,
  type MusicLibraryTrack,
  type MusicPlaylist,
  type MusicPlaylistColor,
  type MusicRecentEntry,
} from "./library";

/** Music plugins available for adding a source (localized to `language`). */
export function musicPlugins(language: string): PluginInfo[] {
  return listPlugins(language).filter((plugin) => plugin.provides.includes("music"));
}

/** The plugin providing a configured music source. */
export function musicPluginOf(source: MusicSourceRecord, language: string): PluginInfo | null {
  return listPlugins(language).find((plugin) => plugin.id === source.pluginId) ?? null;
}

export interface MusicAggregateImportResult {
  total: number;
  added: number;
  duplicates: number;
  needsSetup: number;
  failed: { name: string; reason: string }[];
}

function defaultMusicConfig(manifest: PluginManifest): { config: Record<string, string>; ready: boolean } {
  const config: Record<string, string> = {};
  let ready = true;
  for (const field of manifest.fields ?? []) {
    if (field.kind === "select") config[field.name] = field.options?.[0]?.value ?? "";
    else if (field.kind === "bool") config[field.name] = "false";
    else config[field.name] = "";
    if (!field.optional && !config[field.name].trim()) ready = false;
  }
  return { config, ready };
}

let musicAggregateSeed = 1;

/**
 * Imports a music aggregate: downloads and verifies each plugin script, installs it from the
 * aggregate address, then adds a music source named after the entry when its config is usable.
 */
export async function importMusicAggregate(
  url: string,
  language: string,
  signal?: AbortSignal,
): Promise<MusicAggregateImportResult> {
  const aggregate = await fetchSourceAggregate(url, signal);
  const failed: { name: string; reason: string }[] = [];
  let added = 0;
  let duplicates = 0;
  let needsSetup = 0;
  for (const item of aggregate.items) {
    if (signal?.aborted) break;
    try {
      const source = await fetchVerifiedAggregateItem(item, Math.min(MAX_AGGREGATE_MUSIC_BYTES, MAX_SIZE), signal);
      const parsed = readPluginManifest(source, language);
      if (!parsed.ok) throw new Error(`invalid plugin manifest: ${parsed.reason}`);
      const manifest = parsed.manifest;
      if (!manifest.provides.includes("music")) {
        throw new Error("plugin does not provide music");
      }
      const existing = listPlugins(language).find((plugin) => plugin.id === manifest.id) ?? null;
      let plugin: PluginInfo;
      if (existing && existing.source === source) {
        plugin = existing;
      } else if (existing) {
        const fromSameAggregate = existing.origin === "subscribed" && existing.repositoryUrl === url;
        if (!fromSameAggregate) throw new Error(`plugin id conflict: ${manifest.id}`);
        plugin = installPluginSource(source, manifest, { repositoryUrl: url, url: item.url });
      } else {
        plugin = installPluginSource(source, manifest, { repositoryUrl: url, url: item.url });
      }
      const { config, ready } = defaultMusicConfig(manifest);
      if (!ready) {
        needsSetup += 1;
        continue;
      }
      if (hasDuplicateMusicSource(plugin.id, config)) {
        duplicates += 1;
        continue;
      }
      addMusicSource({
        id: `music-${Date.now().toString(36)}-${musicAggregateSeed++}`,
        pluginId: plugin.id,
        name: item.name || plugin.name,
        config,
        addedAt: Date.now(),
      });
      added += 1;
    } catch (error) {
      failed.push({ name: item.name, reason: errorMessage(error) });
    }
  }
  if (aggregate.rejected > 0) {
    failed.push({ name: "invalid item", reason: "invalid aggregate item" });
  }
  return { total: aggregate.items.length + aggregate.rejected, added, duplicates, needsSetup, failed };
}

/** Calls `music.search()` on a music source instance. */
export function searchMusicSource(
  plugin: PluginInfo,
  config: Record<string, string>,
  keyword: string,
  page: number,
  kind = "music",
  signal?: AbortSignal,
): Promise<MusicPage> {
  return Music.search(createMusicRef(plugin, config, signal), keyword, page, kind);
}

/** Calls `music.getMediaSource()` on a music source instance. */
export function musicMediaSource(
  plugin: PluginInfo,
  config: Record<string, string>,
  item: MusicItem,
  quality = "standard",
  signal?: AbortSignal,
): Promise<Resolved> {
  return Music.getMediaSource(createMusicRef(plugin, config, signal), item, quality);
}

/** Calls `music.validate()` on a music source instance. */
export function validateMusicSource(
  plugin: PluginInfo,
  config: Record<string, string>,
  signal?: AbortSignal,
): Promise<Record<string, string> | null> {
  return Music.validate(createMusicRef(plugin, config, signal));
}

/** Calls `music.getAlbumInfo()`. */
export function musicAlbumInfo(
  plugin: PluginInfo,
  config: Record<string, string>,
  item: MusicItem,
  signal?: AbortSignal,
): Promise<MusicPage> {
  return Music.getAlbumInfo(createMusicRef(plugin, config, signal), item);
}

/** Calls `music.getArtistWorks()`. */
export function musicArtistWorks(
  plugin: PluginInfo,
  config: Record<string, string>,
  item: MusicItem,
  page = 1,
  signal?: AbortSignal,
): Promise<MusicPage> {
  return Music.getArtistWorks(createMusicRef(plugin, config, signal), item, page);
}

/** Calls `music.getTopLists()`. */
export function musicTopLists(
  plugin: PluginInfo,
  config: Record<string, string>,
  signal?: AbortSignal,
): Promise<MusicTopListGroup[]> {
  return Music.getTopLists(createMusicRef(plugin, config, signal));
}

/** Calls `music.getTopListDetail()`. */
export function musicTopListDetail(
  plugin: PluginInfo,
  config: Record<string, string>,
  item: MusicItem,
  signal?: AbortSignal,
): Promise<MusicPage> {
  return Music.getTopListDetail(createMusicRef(plugin, config, signal), item);
}

/** Calls `music.getLyric()`, returning null when the source has no lyrics. */
export function musicLyric(
  plugin: PluginInfo,
  config: Record<string, string>,
  item: MusicItem,
  signal?: AbortSignal,
): Promise<MusicLyric | null> {
  return Music.getLyric(createMusicRef(plugin, config, signal), item);
}

/** Lyrics resolved for a track, including where they came from. */
export interface ResolvedLyrics {
  rawLrc?: string | null;
  translation?: string | null;
  wordSync?: string | null;
  origin: "plugin" | "lrclib";
}

/**
 * Loads lyrics for a track: the plugin's `getLyric` first, then optionally LRCLIB when the plugin
 * has no text. Network/plugin failures degrade to null so playback never depends on lyrics.
 */
export async function resolveMusicLyrics(
  plugin: PluginInfo,
  config: Record<string, string>,
  item: MusicItem,
  onlineFallback: boolean,
  signal?: AbortSignal,
): Promise<ResolvedLyrics | null> {
  try {
    const own = await musicLyric(plugin, config, item, signal);
    if (own && (own.rawLrc?.trim() || own.translation?.trim())) {
      const parsed = parseLyrics(own.rawLrc, own.translation);
      if (parsed.lines.length > 0) {
        return { rawLrc: own.rawLrc, translation: own.translation, origin: "plugin" };
      }
    }
  } catch {
    // Missing plugin exports or a failed lyrics request fall through to the online fallback.
  }
  if (!onlineFallback || signal?.aborted) return null;
  const online = await fetchLrclibLyrics(item, signal).catch(() => null);
  return online ?? null;
}

/** What a track is matched against across music sources. */
export interface MusicMatchTarget {
  title: string;
  artist?: string | null;
  album?: string | null;
  duration?: number | null;
}

/** One music source's best matching track. */
export interface MusicMatchCandidate {
  sourceId: string;
  sourceName: string;
  pluginId: string;
  item: MusicItem;
  score: number;
  /** Playable media resolved during matching preflight; failed sources are omitted entirely. */
  resolved?: MusicResolvedMedia;
}

function normalizeText(value: string | null | undefined): string {
  return (value ?? "")
    .toLowerCase()
    .replace(/[\s\-_.,，。!！?？'"“”‘’()（）[\]【】《》<>]/g, "")
    .trim();
}

function titleScore(target: string, candidate: string): number {
  if (!target || !candidate) return 0;
  if (target === candidate) return 100;
  if (candidate.includes(target) || target.includes(candidate)) {
    const ratio = Math.min(target.length, candidate.length) / Math.max(target.length, candidate.length);
    return 70 + Math.round(ratio * 20);
  }
  // A loose character-bigram overlap catches minor decorations (live, cover, remix versions).
  const grams = (text: string) => {
    const out = new Set<string>();
    for (let i = 0; i + 1 < text.length; i += 1) out.add(text.slice(i, i + 2));
    return out;
  };
  const a = grams(target);
  const b = grams(candidate);
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const gram of a) if (b.has(gram)) shared += 1;
  const overlap = shared / Math.max(a.size, b.size);
  return overlap >= 0.5 ? Math.round(overlap * 70) : 0;
}

function artistScore(target: string | null | undefined, candidate: string | null | undefined): number {
  const a = normalizeText(target);
  const b = normalizeText(candidate);
  if (!a || !b) return 0;
  if (a === b) return 30;
  if (a.includes(b) || b.includes(a)) return 20;
  return -20;
}

/** A source shorter than this is treated as a preview snippet when the target length is unknown. */
const MIN_UNKNOWN_TRACK_DURATION = 45;
/** Titles carrying these markers are non-original versions (preview/karaoke/instrumental). */
const NON_ORIGINAL_TITLE_MARKERS = [
  "伴奏",
  "伴唱",
  "纯音乐",
  "卡拉ok",
  "karaoke",
  "instrumental",
  "消音",
  "试听",
  "铃声",
  "彩铃",
  "片段",
  "剪辑",
  "钢琴版",
  "吉他版",
  "八音盒",
  "翻唱",
  "remix",
  "现场版",
  "演唱会",
  "live版",
];

/** Whether `candidateTitle` is an accompaniment/preview/etc. version the target did not ask for. */
export function isOriginalMusicVersion(targetTitle: string, candidateTitle: string): boolean {
  const target = normalizeText(targetTitle);
  const candidate = normalizeText(candidateTitle);
  if (!candidate) return false;
  return !NON_ORIGINAL_TITLE_MARKERS.some((marker) => candidate.includes(marker) && !target.includes(marker));
}

/** A very short candidate is a preview clip unless the target itself is a short track. */
export function isLikelyPreviewDuration(duration: number | null | undefined, targetDuration?: number | null): boolean {
  if (typeof duration !== "number" || !Number.isFinite(duration) || duration <= 0) return false;
  if (typeof targetDuration === "number" && targetDuration > 0 && targetDuration < MIN_UNKNOWN_TRACK_DURATION * 2) {
    return duration < targetDuration * 0.6;
  }
  return duration < MIN_UNKNOWN_TRACK_DURATION;
}

/** Duration metadata below this is treated as unreliable/preview metadata rather than a target length. */
const MIN_TRUSTED_TARGET_DURATION = 60;

/** Duration metadata below 60 seconds is treated as preview/unreliable metadata, not a target length. */
export function musicTrustedDuration(duration: number | null | undefined): number | null {
  return typeof duration === "number" && Number.isFinite(duration) && duration >= MIN_TRUSTED_TARGET_DURATION
    ? duration
    : null;
}

/** Ignore small metadata drift; reject both truncated previews and much longer versions. */
const DURATION_TOLERANCE_MIN_SECONDS = 45;
const DURATION_TOLERANCE_RATIO = 0.2;

/** Whether a source's duration is clearly different from the expected track length (in either direction). */
export function musicDurationMismatch(
  expected: number | null | undefined,
  actual: number | null | undefined,
): boolean {
  if (!expected || !actual || expected <= 0 || actual <= 0) return false;
  const tolerance = Math.max(DURATION_TOLERANCE_MIN_SECONDS, expected * DURATION_TOLERANCE_RATIO);
  return Math.abs(actual - expected) > tolerance;
}

function durationScore(target: number | null | undefined, candidate: number | null | undefined): number {
  if (!target || !candidate || target <= 0 || candidate <= 0) return 0;
  const delta = Math.abs(target - candidate);
  if (delta <= 5) return 15;
  if (delta <= 20) return 5;
  if (delta > 60) return -15;
  return 0;
}

/** Scores a candidate track against a target: title dominates, then artist, album and duration. */
export function scoreMusicCandidate(target: MusicMatchTarget, item: MusicItem): number {
  if (!isOriginalMusicVersion(target.title, item.title)) return 0;
  const title = titleScore(normalizeText(target.title), normalizeText(item.title));
  if (title < 50) return 0;
  const duration = item.duration;
  const expectedDuration = musicTrustedDuration(target.duration);
  if (typeof duration === "number" && duration > 0) {
    if (isLikelyPreviewDuration(duration, expectedDuration)) return 0;
    if (expectedDuration && musicDurationMismatch(expectedDuration, duration)) return 0;
  }
  const albumA = normalizeText(target.album);
  const albumB = normalizeText(item.album);
  let albumBonus = 0;
  if (albumA && albumB) albumBonus = albumA === albumB ? 10 : albumA.includes(albumB) || albumB.includes(albumA) ? 5 : 0;
  return title + artistScore(target.artist, item.artist) + albumBonus + durationScore(expectedDuration, item.duration);
}

function searchWithTimeout(
  plugin: PluginInfo,
  config: Record<string, string>,
  keyword: string,
  signal?: AbortSignal,
): Promise<MusicPage> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  return searchMusicSource(plugin, config, keyword, 1, "music", controller.signal).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  });
}

async function preflightMediaWithTimeout(
  plugin: PluginInfo,
  config: Record<string, string>,
  item: MusicItem,
  quality: ReturnType<typeof musicQualityPref>,
  expectedDuration: number | null,
  signal?: AbortSignal,
): Promise<MusicResolvedMedia | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6_000);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener("abort", onAbort, { once: true });
  }
  try {
    let url = "";
    let headers: Record<string, string> = {};
    let expiresAt: number | null = null;
    const direct = directMusicMedia(item);
    if (direct) {
      url = direct.url;
      headers = direct.headers;
      expiresAt = direct.expiresAt;
    } else {
      const resolved = await musicMediaSource(plugin, config, item, quality, controller.signal);
      url = typeof resolved?.url === "string" ? resolved.url.trim() : "";
      if (!/^https?:\/\//i.test(url)) return null;
      for (const [key, value] of Object.entries(resolved.headers ?? {})) {
        if (typeof value === "string" && value.trim()) headers[key] = value;
      }
      expiresAt = resolved.expiresAt ?? null;
    }
    // Metadata can lie (or be missing) on preview endpoints; probe the resolved URL and reject
    // clips before they appear as preflighted sources.
    const probedDuration = await probeMusicMediaDuration(url, headers, signal);
    if (probedDuration !== null) {
      if (isLikelyPreviewDuration(probedDuration, expectedDuration)) return null;
      if (expectedDuration && musicDurationMismatch(expectedDuration, probedDuration)) return null;
    }
    return { quality, url, headers, expiresAt };
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", onAbort);
  }
}

/**
 * Searches every configured music source for `target`, keeps each source's best accepted
 * candidate, then preflights `getMediaSource()` so callers only receive sources that can actually
 * resolve a playable URL. Sources that fail, time out, return unrelated tracks or have no media
 * URL are omitted.
 */
export async function matchMusicSources(
  target: MusicMatchTarget,
  language: string,
  signal?: AbortSignal,
  sources: MusicSourceRecord[] = musicSources(),
): Promise<MusicMatchCandidate[]> {
  const keyword = target.title.trim();
  if (!keyword || sources.length === 0) return [];
  const plugins = listPlugins(language);
  const tasks = sources.map(async (source) => {
    const plugin = plugins.find((entry) => entry.id === source.pluginId);
    if (!plugin) return null;
    try {
      const page = await searchWithTimeout(plugin, source.config, keyword, signal);
      let best: { item: MusicItem; score: number } | null = null;
      for (const item of page.items ?? []) {
        const score = scoreMusicCandidate(target, item);
        if (score > 0 && (!best || score > best.score)) best = { item, score };
      }
      if (!best || best.score < 60) return null;
      return {
        sourceId: source.id,
        sourceName: source.name,
        pluginId: source.pluginId,
        item: best.item,
        score: best.score,
      };
    } catch {
      return null;
    }
  });
  const results = await Promise.all(tasks);
  const candidates = results
    .filter((value): value is MusicMatchCandidate => value !== null)
    .sort((a, b) => b.score - a.score);
  if (candidates.length === 0) return [];
  const quality = musicQualityPref();
  const expectedDuration = musicTrustedDuration(target.duration);
  const preflighted = await Promise.all(
    candidates.map(async (candidate): Promise<MusicMatchCandidate | null> => {
      const source = sources.find((entry) => entry.id === candidate.sourceId);
      const plugin = source ? plugins.find((entry) => entry.id === source.pluginId) : null;
      if (!source || !plugin) return null;
      const resolved = await preflightMediaWithTimeout(
        plugin,
        source.config,
        candidate.item,
        quality,
        expectedDuration,
        signal,
      );
      return resolved ? { ...candidate, resolved } : null;
    }),
  );
  return preflighted.filter((value): value is MusicMatchCandidate => value !== null);
}
