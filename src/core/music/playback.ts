// Global music playback state and actions. The host component (MusicPlaybackHost) owns the
// NativePlayer instance so music keeps playing when the player page is closed or the app is
// backgrounded; the player page and mini-player are only views over this state.
import { computed, signal, type NativeComponentRef } from "nsh";
import type { PlayMedia } from "tv-player";
import { t, uiLanguage } from "../i18n";
import { errorMessage } from "../lib";
import { directMusicMedia } from "./direct";
import {
  findMusicSource,
  matchMusicSources,
  musicDurationMismatch,
  musicMediaSource,
  musicPluginOf,
  musicSources,
  musicTrustedDuration,
} from "./index";
import {
  MUSIC_PLAYBACK_MODES,
  MUSIC_QUALITIES,
  musicPlaybackModePref,
  musicQualityPref,
  setMusicPlaybackModePref,
  setMusicQualityPref,
} from "./prefs";
import {
  clearMusicPlayback,
  musicEffectiveItem,
  musicSourceOptions,
  nextMusicIndex,
  previousMusicIndex,
  replaceMusicQueueItem,
  selectMusicIndex,
  musicSession,
  type MusicPlayItem,
  type MusicSession,
} from "./session";

export interface MusicPlaybackEntry {
  key: string;
  media: PlayMedia;
  item: MusicPlayItem;
  session: MusicSession;
}

export interface MusicPlaybackResourceBridge {
  entry: () => MusicPlaybackEntry | null | undefined;
  error: () => unknown;
}

export const musicPaused = signal(false);
export const musicMuted = signal(false);
export const musicCurrentTime = signal(0);
export const musicDuration = signal(0);
export const musicError = signal<string | null>(null);
/** The playback key the native player has reported loaded; a new track/quality starts unloaded. */
export const musicLoadedKey = signal<string | null>(null);
export const musicFallbackBusy = signal(false);
export const musicFallbackAttempted = signal<string | null>(null);
export const musicReplayNonce = signal(0);
export const musicPendingSeek = signal<number | null>(null);
export const musicPendingPaused = signal<boolean | null>(null);
/** Feedback for the manual source switch action in the player settings sheet. */
export const musicSourceFeedback = signal<string | null>(null);
const playbackBridge = signal<MusicPlaybackResourceBridge | null>(null);

/** Per-queue-item sources rejected after an error or an obviously truncated playback. */
const rejectedMusicSources = new Map<string, Set<string>>();

function musicQueueKey(item: MusicPlayItem): string {
  return `${item.sourceId}:${item.item.id}`;
}

function musicSourceKey(item: MusicPlayItem): string {
  return `${item.sourceId}:${item.item.id}`;
}

function rejectedForQueue(item: MusicPlayItem): Set<string> {
  const key = musicQueueKey(item);
  let rejected = rejectedMusicSources.get(key);
  if (!rejected) {
    rejected = new Set<string>();
    rejectedMusicSources.set(key, rejected);
  }
  return rejected;
}

function musicMatchTarget(item: MusicPlayItem, effective: MusicPlayItem) {
  return {
    title: item.item.title,
    artist: item.item.artist ?? null,
    album: item.item.album ?? null,
    duration: musicTrustedDuration(item.item.duration ?? effective.item.duration ?? null),
  };
}

function asPlayItems(
  candidates: Awaited<ReturnType<typeof matchMusicSources>>,
  artwork: string | null,
): MusicPlayItem[] {
  return candidates.map((candidate) => ({
    sourceId: candidate.sourceId,
    pluginId: candidate.pluginId,
    sourceName: candidate.sourceName,
    item: artwork ? { ...candidate.item, artwork } : candidate.item,
    resolved: candidate.resolved,
  }));
}

/** One playback-key duration check is enough; switching source changes the key and checks again. */
let durationCheckedKey: string | null = null;

let playerRef: NativeComponentRef | undefined;

export function setMusicNativeRef(node: NativeComponentRef | undefined): void {
  playerRef = node;
}

export function bindMusicPlaybackBridge(bridge: MusicPlaybackResourceBridge): void {
  if (playbackBridge() !== bridge) playbackBridge.set(bridge);
}

/** The current queue item, or null when nothing is playing. */
export function musicCurrentItem(): MusicPlayItem | null {
  const current = musicSession();
  return current ? current.items[current.index] ?? null : null;
}

export function musicPlaybackKey(): string | null {
  const current = musicSession();
  const currentItem = musicCurrentItem();
  if (!current || !currentItem) return null;
  const effective = musicEffectiveItem(currentItem);
  // Identify the effective source by its own track id rather than the fallback index: refreshing
  // the selectable source list must not restart playback when the active source is unchanged.
  return `${effective.sourceId}:${current.index}:${effective.item.id}:${musicQualityPref()}:${musicReplayNonce()}`;
}

export const musicActivePlayback = computed(() => {
  const bridge = playbackBridge();
  const entry = bridge?.entry() ?? null;
  const key = musicPlaybackKey();
  return entry && key !== null && entry.key === key ? entry : null;
});

export const musicPlaybackLoading = (): boolean =>
  musicPlaybackKey() !== null && musicActivePlayback() === null && playbackBridge()?.error() === undefined;

export function musicPlaybackError(): string | null {
  const own = musicError();
  if (own) return own;
  const failed = playbackBridge()?.error();
  if (failed !== undefined && musicActivePlayback() === null) return errorMessage(failed);
  return null;
}

export const musicLoaded = (): boolean => {
  const key = musicPlaybackKey();
  return key !== null && musicLoadedKey() === key;
};

export const musicControlsDisabled = (): boolean =>
  !musicActivePlayback() || !musicLoaded() || musicFallbackBusy() || musicPlaybackError() !== null;

export const musicSeekDisabled = (): boolean => musicControlsDisabled() || musicDuration() <= 0;

export const musicCanPrev = (): boolean => (musicSession()?.index ?? 0) > 0;

export const musicCanNext = (): boolean => {
  const current = musicSession();
  return current
    ? nextMusicIndex(current.index, current.items.length, musicPlaybackModePref(), false) !== null
    : false;
};

/** Song metadata for Android's media session / notification. */
export const musicNativeSession = computed(() => {
  const current = musicSession();
  const currentItem = musicCurrentItem();
  if (!current || !currentItem) return null;
  const subtitle = [currentItem.item.artist, currentItem.item.album].filter(Boolean).join(" · ");
  return {
    title: currentItem.item.title,
    subtitle,
    hasNext: musicCanNext(),
  };
});

export function musicSwitchTo(index: number): void {
  musicPendingSeek.set(null);
  musicPendingPaused.set(null);
  selectMusicIndex(index);
  musicPaused.set(false);
  musicError.set(null);
  musicSourceFeedback.set(null);
  musicLoadedKey.set(null);
  musicFallbackAttempted.set(null);
  musicCurrentTime.set(0);
  musicDuration.set(0);
}

function resetMusicSourceState(): void {
  musicPendingSeek.set(null);
  musicPendingPaused.set(null);
  musicPaused.set(false);
  musicError.set(null);
  musicSourceFeedback.set(null);
  musicLoadedKey.set(null);
  musicFallbackAttempted.set(null);
  musicCurrentTime.set(0);
  musicDuration.set(0);
}

/**
 * A catalog track carries its own direct URL and normally never needs a music source. If that
 * URL fails (an expired/blocked CDN link, a redirect the player cannot follow), match the track
 * against the configured music sources. The matches stay alternative playback sources of this
 * queue entry instead of replacing the current playlist.
 */
export async function tryFetchMusicSources(failure?: string): Promise<void> {
  const current = musicSession();
  const currentItem = musicCurrentItem();
  if (!current || !currentItem || musicFallbackBusy()) return;
  if (!directMusicMedia(currentItem.item)) return;
  const fallbacks = currentItem.fallbacks;
  if (fallbacks && fallbacks.length > 0) {
    const active = Math.min(Math.max(0, currentItem.fallbackIndex ?? 0), fallbacks.length - 1);
    const next = active + 1;
    if (next < fallbacks.length) {
      replaceMusicQueueItem(current.index, (item) => ({ ...item, fallbackIndex: next }));
      resetMusicSourceState();
      return;
    }
    musicError.set(failure ?? t("common.failed"));
    return;
  }
  const key = `${currentItem.sourceId}:${currentItem.item.id}`;
  if (musicFallbackAttempted() === key) return;
  musicFallbackAttempted.set(key);
  if (musicSources().length === 0) {
    musicError.set(t("music.no_sources"));
    return;
  }
  musicFallbackBusy.set(true);
  musicError.set(null);
  try {
    const effective = musicEffectiveItem(currentItem);
    const candidates = await matchMusicSources(musicMatchTarget(currentItem, effective), uiLanguage());
    const rejected = rejectedForQueue(currentItem);
    const matched = asPlayItems(
      candidates.filter((candidate) => !rejected.has(`${candidate.sourceId}:${candidate.item.id}`)),
      currentItem.item.artwork ?? null,
    );
    if (matched.length === 0) {
      musicError.set(t("music.match_none"));
      return;
    }
    replaceMusicQueueItem(current.index, (item) => ({ ...item, fallbacks: matched, fallbackIndex: 0 }));
    resetMusicSourceState();
  } catch (reason) {
    musicError.set(t("music.match_failed", { reason: errorMessage(reason) }));
  } finally {
    musicFallbackBusy.set(false);
  }
}

async function fetchSourceOptions(currentItem: MusicPlayItem): Promise<{
  options: MusicPlayItem[];
  currentIndex: number;
  currentKey: string;
}> {
  const effective = musicEffectiveItem(currentItem);
  const currentKey = musicSourceKey(effective);
  const rejected = rejectedForQueue(currentItem);
  const candidates = await matchMusicSources(musicMatchTarget(currentItem, effective), uiLanguage());
  const options: MusicPlayItem[] = [];
  const add = (option: MusicPlayItem) => {
    const key = musicSourceKey(option);
    if (rejected.has(key)) return;
    const existing = options.findIndex((entry) => musicSourceKey(entry) === key);
    if (existing < 0) {
      options.push(option);
      return;
    }
    // Keep the first item's ordering but attach a resolved URL if this duplicate carries one.
    if (!options[existing].resolved && option.resolved) {
      options[existing] = { ...options[existing], resolved: option.resolved };
    }
  };
  if (!rejected.has(currentKey)) add(effective);
  for (const fallback of currentItem.fallbacks ?? []) add(fallback);
  for (const option of asPlayItems(
    candidates.filter((candidate) => !rejected.has(`${candidate.sourceId}:${candidate.item.id}`)),
    currentItem.item.artwork ?? null,
  )) add(option);
  const found = options.findIndex((entry) => musicSourceKey(entry) === currentKey);
  return { options, currentIndex: found >= 0 ? found : 0, currentKey };
}

/**
 * Refreshes the selectable source list for the current track without interrupting the active
 * source. Only sources whose `getMediaSource()` preflight succeeded are kept in the list.
 */
export async function musicRefreshSources(): Promise<void> {
  const current = musicSession();
  const currentItem = musicCurrentItem();
  if (!current || !currentItem || musicFallbackBusy()) return;
  musicSourceFeedback.set(null);
  musicFallbackBusy.set(true);
  musicError.set(null);
  try {
    const { options, currentIndex, currentKey } = await fetchSourceOptions(currentItem);
    if (options.length === 0) {
      const message = t("music.no_alternate_source");
      musicSourceFeedback.set(message);
      if (musicError()) musicError.set(message);
      return;
    }
    replaceMusicQueueItem(current.index, (item) => ({ ...item, fallbacks: options, fallbackIndex: currentIndex }));
    if (!options.some((option) => musicSourceKey(option) !== currentKey)) {
      musicSourceFeedback.set(t("music.no_alternate_source"));
    }
  } catch (reason) {
    musicSourceFeedback.set(t("music.match_failed", { reason: errorMessage(reason) }));
  } finally {
    musicFallbackBusy.set(false);
  }
}

/** Selects one of the current track's preflighted sources from the player settings list. */
export function musicSelectSource(index: number): void {
  const current = musicSession();
  const currentItem = musicCurrentItem();
  if (!current || !currentItem) return;
  const { items } = musicSourceOptions(currentItem);
  const target = items[index];
  if (!target) return;
  if (musicSourceKey(target) === musicSourceKey(musicEffectiveItem(currentItem))) return;
  musicSourceFeedback.set(null);
  replaceMusicQueueItem(current.index, (item) => ({
    ...item,
    fallbacks: items,
    fallbackIndex: index,
  }));
  resetMusicSourceState();
}

/**
 * Switches the current queue item to another preflighted matching source. Used from the playback
 * error overlay and the settings "switch source" shortcut.
 */
export async function musicSwitchSource(): Promise<void> {
  const current = musicSession();
  const currentItem = musicCurrentItem();
  if (!current || !currentItem || musicFallbackBusy()) return;
  musicSourceFeedback.set(null);
  musicFallbackBusy.set(true);
  musicError.set(null);
  try {
    const { options, currentKey } = await fetchSourceOptions(currentItem);
    if (options.length === 0) {
      const message = t("music.no_alternate_source");
      musicSourceFeedback.set(message);
      if (musicError()) musicError.set(message);
      return;
    }
    const nextIndex = options.findIndex((option) => musicSourceKey(option) !== currentKey);
    if (nextIndex < 0) {
      const message = t("music.no_alternate_source");
      musicSourceFeedback.set(message);
      if (musicError()) musicError.set(message);
      return;
    }
    replaceMusicQueueItem(current.index, (item) => ({ ...item, fallbacks: options, fallbackIndex: nextIndex }));
    resetMusicSourceState();
  } catch (reason) {
    musicSourceFeedback.set(t("music.match_failed", { reason: errorMessage(reason) }));
  } finally {
    musicFallbackBusy.set(false);
  }
}

async function correctWrongMusicSource(expectedDuration: number | null): Promise<void> {
  const current = musicSession();
  const currentItem = musicCurrentItem();
  if (!current || !currentItem || musicFallbackBusy()) return;
  const effective = musicEffectiveItem(currentItem);
  const rejected = rejectedForQueue(currentItem);
  rejected.add(musicSourceKey(effective));
  musicFallbackBusy.set(true);
  musicError.set(null);
  try {
    const target = musicMatchTarget(currentItem, effective);
    if (expectedDuration && expectedDuration > 0) target.duration = expectedDuration;
    const candidates = await matchMusicSources(target, uiLanguage());
    const options = asPlayItems(
      candidates.filter((candidate) => !rejected.has(`${candidate.sourceId}:${candidate.item.id}`)),
      currentItem.item.artwork ?? null,
    );
    if (options.length === 0) {
      playerRef?.command("stop");
      musicError.set(t("music.duration_mismatch"));
      return;
    }
    replaceMusicQueueItem(current.index, (item) => ({ ...item, fallbacks: options, fallbackIndex: 0 }));
    resetMusicSourceState();
  } catch {
    playerRef?.command("stop");
    musicError.set(t("music.duration_mismatch"));
  } finally {
    musicFallbackBusy.set(false);
  }
}

export function musicNext(): void {
  const current = musicSession();
  if (!current) return;
  const nextIndex = nextMusicIndex(current.index, current.items.length, musicPlaybackModePref(), false);
  if (nextIndex !== null) musicSwitchTo(nextIndex);
}

export function musicPrevious(): void {
  const current = musicSession();
  if (!current) return;
  const prevIndex = previousMusicIndex(current.index);
  if (prevIndex !== null) musicSwitchTo(prevIndex);
}

export function musicHandleEnd(): void {
  const current = musicSession();
  if (!current) return;
  const nextIndex = nextMusicIndex(current.index, current.items.length, musicPlaybackModePref(), true);
  if (nextIndex === null) {
    musicPaused.set(true);
    musicCurrentTime.set(musicDuration());
    return;
  }
  if (nextIndex === current.index) {
    // Repeat-one: re-resolve and reload the same item without touching the queue.
    musicPendingSeek.set(null);
    musicReplayNonce.update((value) => value + 1);
    return;
  }
  musicSwitchTo(nextIndex);
}

export function musicSeekTo(value: number): void {
  if (musicSeekDisabled()) return;
  if (!Number.isFinite(value) || value < 0) return;
  const target = Math.max(0, Math.min(musicDuration() > 0 ? musicDuration() : value, value));
  playerRef?.command("seek", target);
  musicCurrentTime.set(target);
}

export function musicSeekBy(offset: number): void {
  musicSeekTo(musicCurrentTime() + offset);
}

export function musicTogglePlay(): void {
  if (musicControlsDisabled()) return;
  musicPaused.set(!musicPaused());
}

export function musicCycleQuality(): void {
  const current = musicQualityPref();
  const index = MUSIC_QUALITIES.indexOf(current);
  const nextQuality = MUSIC_QUALITIES[(index + 1) % MUSIC_QUALITIES.length];
  musicPendingSeek.set(musicCurrentTime() > 0 ? musicCurrentTime() : null);
  musicPendingPaused.set(musicPaused());
  setMusicQualityPref(nextQuality);
}

export function musicCycleMode(): void {
  const current = musicPlaybackModePref();
  const index = MUSIC_PLAYBACK_MODES.indexOf(current);
  setMusicPlaybackModePref(MUSIC_PLAYBACK_MODES[(index + 1) % MUSIC_PLAYBACK_MODES.length]);
}

export function musicRetry(): void {
  musicError.set(null);
  musicFallbackAttempted.set(null);
  musicLoadedKey.set(null);
  musicReplayNonce.update((value) => value + 1);
}

export function musicHandleNativeLoad(): void {
  musicLoadedKey.set(musicPlaybackKey());
  const restorePaused = musicPendingPaused();
  musicPendingPaused.set(null);
  musicPaused.set(restorePaused ?? false);
  musicError.set(null);
  const target = musicPendingSeek();
  if (target !== null) {
    playerRef?.command("seek", target);
    musicCurrentTime.set(target);
    musicPendingSeek.set(null);
  } else {
    musicCurrentTime.set(0);
  }
  musicDuration.set(0);
}

export function musicHandleNativeProgress(currentTime: number, duration: number): void {
  musicCurrentTime.set(currentTime);
  if (duration > 0) musicDuration.set(duration);
  const currentItem = musicCurrentItem();
  const key = musicPlaybackKey();
  if (!currentItem || !key || duration <= 0 || durationCheckedKey === key) return;
  durationCheckedKey = key;
  const effective = musicEffectiveItem(currentItem);
  const expected = musicTrustedDuration(currentItem.item.duration ?? effective.item.duration ?? null);
  if (!musicDurationMismatch(expected, duration)) return;
  void correctWrongMusicSource(expected);
}

export function musicHandleNativeError(message?: string, code?: string): void {
  const current = musicSession();
  const currentItem = musicCurrentItem();
  musicLoadedKey.set(null);
  if (current && currentItem) {
    const rejected = rejectedForQueue(currentItem);
    const effective = musicEffectiveItem(currentItem);
    rejected.add(musicSourceKey(effective));
    // A preflighted fallback failed to load (for example its URL expired between preflight and
    // playback): move to the next preflighted source without showing an error overlay.
    if (currentItem.fallbacks && currentItem.fallbacks.length > 0) {
      const { items, currentIndex } = musicSourceOptions(currentItem);
      const nextIndex = items.findIndex(
        (option, index) => index !== currentIndex && !rejected.has(musicSourceKey(option)),
      );
      if (nextIndex >= 0) {
        replaceMusicQueueItem(current.index, (item) => ({ ...item, fallbackIndex: nextIndex }));
        resetMusicSourceState();
        return;
      }
    }
  }
  if (currentItem && directMusicMedia(currentItem.item)) {
    void tryFetchMusicSources(message ?? code);
    return;
  }
  musicError.set(message ?? code ?? t("common.failed"));
}

export type MusicMediaAction = {
  action: "play" | "pause" | "seek" | "skip" | "next";
  position?: number;
  delta?: number;
};

export function musicHandleMediaAction(event: MusicMediaAction): void {
  switch (event.action) {
    case "play":
      musicPaused.set(false);
      break;
    case "pause":
      musicPaused.set(true);
      break;
    case "seek":
      if (typeof event.position === "number") musicSeekTo(event.position);
      break;
    case "skip":
      if (typeof event.delta === "number") musicSeekBy(event.delta);
      break;
    case "next":
      musicNext();
      break;
  }
}

/** Stops playback and releases the global queue. */
export function musicStop(): void {
  // Ask the native engine to stop immediately, before the host unmounts the NativePlayer.
  playerRef?.command("stop");
  clearMusicPlayback();
  musicPaused.set(false);
  musicCurrentTime.set(0);
  musicDuration.set(0);
  musicError.set(null);
  musicLoadedKey.set(null);
  musicFallbackBusy.set(false);
  musicFallbackAttempted.set(null);
  musicSourceFeedback.set(null);
  musicReplayNonce.set(0);
  musicPendingSeek.set(null);
  musicPendingPaused.set(null);
}

// Re-exported for the host's media resolver so UI modules only import this one playback module.
export { findMusicSource, musicMediaSource, musicPluginOf };
