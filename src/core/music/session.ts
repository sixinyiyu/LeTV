// The current music queue (in-memory): tracks from one music source search, shared by the music
// page and the audio player page.
import { signal } from "nsh";
import type { MusicItem } from "tv-native";
import type { MusicPlaybackMode, MusicQuality } from "./prefs";
import { recordMusicRecent } from "./library";

/** A playback URL resolved while preflighting a source, cached for this queue item. */
export interface MusicResolvedMedia {
  quality: MusicQuality;
  url: string;
  headers: Record<string, string>;
  expiresAt?: number | null;
}

/** One queued track with the source that can resolve its playback URL. */
export interface MusicPlayItem {
  sourceId: string;
  pluginId: string;
  sourceName: string;
  item: MusicItem;
  /**
   * Matched source tracks tried in order when a catalog track's own direct URL fails. These are
   * alternative playback sources for this queue entry, not additional queue entries.
   */
  fallbacks?: MusicPlayItem[];
  /** Index into `fallbacks` currently used for playback (clamped when read). */
  fallbackIndex?: number;
  /** Cached playable media from source preflight; playback uses it without resolving again. */
  resolved?: MusicResolvedMedia;
}

export interface MusicSession {
  title: string;
  items: MusicPlayItem[];
  index: number;
}

const sessionStore = signal<MusicSession | null>(null);

/** The active music queue, or null (reactive). */
export const musicSession = (): MusicSession | null => sessionStore();

/** The source track to resolve for playback: the active fallback candidate when present, else the entry itself. */
export function musicEffectiveItem(entry: MusicPlayItem): MusicPlayItem {
  const candidates = entry.fallbacks;
  if (!candidates || candidates.length === 0) return entry;
  const index = Math.min(Math.max(0, entry.fallbackIndex ?? 0), candidates.length - 1);
  return candidates[index];
}

/** All selectable playback sources for a queue entry and the index of the active one. */
export function musicSourceOptions(entry: MusicPlayItem): { items: MusicPlayItem[]; currentIndex: number } {
  const candidates = entry.fallbacks;
  if (!candidates || candidates.length === 0) return { items: [entry], currentIndex: 0 };
  const currentIndex = Math.min(Math.max(0, entry.fallbackIndex ?? 0), candidates.length - 1);
  return { items: candidates, currentIndex };
}

/** Replaces one queue entry without changing the queue order, length or current index. */
export function replaceMusicQueueItem(index: number, update: (item: MusicPlayItem) => MusicPlayItem): void {
  const current = sessionStore();
  if (!current || index < 0 || index >= current.items.length) return;
  const items = current.items.slice();
  items[index] = update(items[index]);
  sessionStore.set({ ...current, items });
}

function playItemKey(item: MusicPlayItem): string {
  return `${item.sourceId}:${item.item.id}`;
}

/** Starts playing `items` at `index`. */
export function startMusicPlayback(title: string, items: MusicPlayItem[], index = 0): void {
  if (items.length === 0) return;
  const safeIndex = Math.min(Math.max(0, index), items.length - 1);
  const selected = items[safeIndex];
  const current = sessionStore();
  const currentItem = current ? current.items[current.index] ?? null : null;
  // Re-entering the track that is already playing must resume the existing playback instead of
  // rebuilding the queue: the active entry may carry fallback sources and/or a current position.
  // Keeping the session also avoids recording the same play again as a new recent item.
  if (current && currentItem && playItemKey(currentItem) === playItemKey(selected)) return;
  sessionStore.set({ title, items, index: safeIndex });
  recordMusicRecent(selected);
}

/** Switches to another item in the queue. */
export function selectMusicIndex(index: number): void {
  const current = sessionStore();
  if (!current || index < 0 || index >= current.items.length) return;
  sessionStore.set({ ...current, index });
  recordMusicRecent(current.items[index]);
}

/** Stops playback and drops the queue. */
export function clearMusicPlayback(): void {
  if (sessionStore() !== null) sessionStore.set(null);
}

/**
 * Picks the next queue index. Manual "next" always advances sequentially unless shuffle is on;
 * automatic advance (a track ended) honours repeat-one. Returns null when the queue ends.
 */
export function nextMusicIndex(
  index: number,
  total: number,
  mode: MusicPlaybackMode,
  auto = false,
  random: () => number = Math.random,
): number | null {
  if (total <= 0 || index < 0 || index >= total) return null;
  if (mode === "repeat-one" && auto) return index;
  if (mode === "shuffle" && total > 1) {
    const value = random();
    const normalized = Number.isFinite(value) ? Math.min(0.999999, Math.max(0, value)) : 0;
    const pick = Math.floor(normalized * (total - 1));
    return pick >= index ? pick + 1 : pick;
  }
  return index + 1 < total ? index + 1 : null;
}

/** Picks the previous queue index, or null at the start of the queue. */
export function previousMusicIndex(index: number): number | null {
  return index > 0 ? index - 1 : null;
}
