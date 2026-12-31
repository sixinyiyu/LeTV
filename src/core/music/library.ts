// Local music library: recent plays and user-created playlists, persisted locally in
// `letv.music-recent.v1` and `letv.music-playlists.v1`.
//
// A stored track is a snapshot of `MusicPlayItem` (source identity + MusicItem) so playback can look
// up the configured source later without keeping search results in memory.
import type { MusicItem } from "tv-native";
import { persisted } from "../store/persist";
import { isWithinRecentRetention } from "../store/retention";

export const MUSIC_RECENT_STORAGE_KEY = "letv.music-recent.v1";
export const MUSIC_PLAYLISTS_STORAGE_KEY = "letv.music-playlists.v1";
/** The persisted recent-play list keeps at most this many entries. */
export const MUSIC_RECENT_LIMIT = 50;
/** The music home preview shows at most this many recent entries in one row. */
export const MUSIC_RECENT_PREVIEW_LIMIT = 5;

export interface MusicPlaylistColor {
  c1: string;
  c2: string;
}

export const MUSIC_PLAYLIST_COLORS: readonly MusicPlaylistColor[] = [
  { c1: "#26e27a", c2: "#0f766e" },
  { c1: "#7b8cff", c2: "#352b8f" },
  { c1: "#ffb35c", c2: "#a83b24" },
  { c1: "#f7a1c4", c2: "#7b2956" },
];

/** A track saved in the local music library; structurally the same as `MusicPlayItem` in session.ts. */
export interface MusicLibraryTrack {
  sourceId: string;
  pluginId: string;
  sourceName: string;
  item: MusicItem;
}

export interface MusicRecentEntry extends MusicLibraryTrack {
  playedAt: number;
}

export interface MusicPlaylist {
  id: string;
  title: string;
  description: string;
  color: MusicPlaylistColor;
  tracks: MusicLibraryTrack[];
  createdAt: number;
  updatedAt: number;
}

type TrackSource = {
  sourceId: string;
  pluginId: string;
  sourceName: string;
  item: MusicItem;
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function parseDuration(raw: unknown): number | null | undefined {
  if (raw === null) return null;
  if (typeof raw === "number" && Number.isFinite(raw) && raw >= 0) return raw;
  if (typeof raw === "string") {
    const value = raw.trim();
    if (!value) return undefined;
    if (/^\d+(\.\d+)?$/.test(value)) return Number(value);
    const match = /^(\d+):([0-5]\d)$/.exec(value);
    if (match) return Number(match[1]) * 60 + Number(match[2]);
  }
  return undefined;
}

function parseMusicItem(raw: unknown): MusicItem | null {
  if (!isRecord(raw)) return null;
  const id = text(raw.id);
  const title = text(raw.title);
  if (!id || !title) return null;
  const item: MusicItem = { id, title };
  if (typeof raw.artist === "string") item.artist = raw.artist;
  else if (raw.artist === null) item.artist = null;
  if (typeof raw.album === "string") item.album = raw.album;
  else if (raw.album === null) item.album = null;
  if (typeof raw.artwork === "string") item.artwork = raw.artwork;
  else if (raw.artwork === null) item.artwork = null;
  const duration = parseDuration(raw.duration);
  if (duration !== undefined) item.duration = duration;
  if (isRecord(raw.extra)) item.extra = { ...raw.extra };
  return item;
}

function parseTrack(raw: unknown): MusicLibraryTrack | null {
  if (!isRecord(raw)) return null;
  const sourceId = text(raw.sourceId);
  const pluginId = text(raw.pluginId);
  const sourceName = text(raw.sourceName) ?? pluginId;
  if (!sourceId || !pluginId || !sourceName) return null;
  const item = parseMusicItem(raw.item);
  if (!item) return null;
  return { sourceId, pluginId, sourceName, item };
}

function parseRecent(raw: unknown): MusicRecentEntry[] | null {
  if (!Array.isArray(raw)) return null;
  const out: MusicRecentEntry[] = [];
  for (const entry of raw) {
    const track = parseTrack(entry);
    if (!track || !isRecord(entry)) continue;
    const playedAt =
      typeof entry.playedAt === "number" && Number.isFinite(entry.playedAt) && entry.playedAt > 0
        ? entry.playedAt
        : 0;
    out.push({ ...track, playedAt });
  }
  out.sort((a, b) => b.playedAt - a.playedAt);
  const seenKeys = new Set<string>();
  const seenIdentities = new Set<string>();
  const deduped: MusicRecentEntry[] = [];
  for (const entry of out) {
    const key = musicTrackKey(entry);
    const identity = musicTrackIdentity(entry);
    if (seenKeys.has(key) || seenIdentities.has(identity)) continue;
    seenKeys.add(key);
    seenIdentities.add(identity);
    deduped.push(entry);
    if (deduped.length >= MUSIC_RECENT_LIMIT) break;
  }
  return deduped;
}

function parseColor(raw: unknown, index: number): MusicPlaylistColor {
  if (isRecord(raw)) {
    const c1 = text(raw.c1);
    const c2 = text(raw.c2);
    if (c1 && c2) return { c1, c2 };
  }
  return MUSIC_PLAYLIST_COLORS[index % MUSIC_PLAYLIST_COLORS.length];
}

function parsePlaylists(raw: unknown): MusicPlaylist[] | null {
  if (!Array.isArray(raw)) return null;
  const out: MusicPlaylist[] = [];
  const ids = new Set<string>();
  for (const entry of raw) {
    if (!isRecord(entry)) continue;
    const id = text(entry.id);
    const title = text(entry.title);
    if (!id || !title || ids.has(id)) continue;
    ids.add(id);
    const tracks: MusicLibraryTrack[] = [];
    const seen = new Set<string>();
    if (Array.isArray(entry.tracks)) {
      for (const rawTrack of entry.tracks) {
        const track = parseTrack(rawTrack);
        if (!track) continue;
        const key = musicTrackKey(track);
        if (seen.has(key)) continue;
        seen.add(key);
        tracks.push(track);
      }
    }
    const createdAt =
      typeof entry.createdAt === "number" && Number.isFinite(entry.createdAt) ? entry.createdAt : 0;
    const updatedAt =
      typeof entry.updatedAt === "number" && Number.isFinite(entry.updatedAt) ? entry.updatedAt : createdAt;
    out.push({
      id,
      title,
      description: typeof entry.description === "string" ? entry.description : "",
      color: parseColor(entry.color, out.length),
      tracks,
      createdAt,
      updatedAt,
    });
  }
  return out;
}

const recentStore = persisted<MusicRecentEntry[]>(MUSIC_RECENT_STORAGE_KEY, [], parseRecent);
const playlistStore = persisted<MusicPlaylist[]>(MUSIC_PLAYLISTS_STORAGE_KEY, [], parsePlaylists);

let playlistSeed = 1;

/** Stable identity of a saved track (same source + same track id). */
export function musicTrackKey(track: { sourceId: string; item: { id: string } }): string {
  return `${track.sourceId}:${track.item.id}`;
}

function normalizeMusicIdentity(value: string | null | undefined): string {
  return (value ?? "").trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

/** Logical song identity across sources (title + artist), used to keep recent plays deduped. */
export function musicTrackIdentity(track: { item: { title: string; artist?: string | null } }): string {
  const title = normalizeMusicIdentity(track.item.title);
  const artist = normalizeMusicIdentity(track.item.artist);
  return artist ? `${title}|${artist}` : title;
}

/** Copies a playback item into the serializable library snapshot. */
export function toMusicLibraryTrack(track: TrackSource): MusicLibraryTrack {
  return {
    sourceId: track.sourceId,
    pluginId: track.pluginId,
    sourceName: track.sourceName,
    item: {
      ...track.item,
      ...(track.item.extra ? { extra: { ...track.item.extra } } : {}),
    },
  };
}

/** Whether the initial recent-plays hydration has finished. */
export function musicRecentLoaded(): boolean {
  return recentStore.loaded();
}

/** Recent plays within the retention window, most recent first (reactive). */
export function musicRecent(): MusicRecentEntry[] {
  const list = recentStore.get();
  if (list.length === 0) return list;
  const now = Date.now();
  const fresh = list.filter((entry) => isWithinRecentRetention(entry.playedAt, now));
  return fresh.length === list.length ? list : fresh;
}

/** Records a played track: deduped by source key and song identity, moved to the front, capped at MUSIC_RECENT_LIMIT. */
export function recordMusicRecent(track: TrackSource): void {
  const snapshot = toMusicLibraryTrack(track);
  const now = Date.now();
  const entry: MusicRecentEntry = { ...snapshot, playedAt: now };
  const key = musicTrackKey(snapshot);
  const identity = musicTrackIdentity(snapshot);
  recentStore.update((list) => [
    entry,
    ...list.filter(
      (item) =>
        musicTrackKey(item) !== key &&
        musicTrackIdentity(item) !== identity &&
        isWithinRecentRetention(item.playedAt, now),
    ),
  ].slice(0, MUSIC_RECENT_LIMIT));
}

/** Drops recent plays older than the retention window and persists the cleanup. */
export function pruneExpiredMusicRecent(now = Date.now()): void {
  recentStore.update((list) => {
    const next = list.filter((entry) => isWithinRecentRetention(entry.playedAt, now));
    return next.length === list.length ? list : next;
  });
}

/** Removes one recent-play entry by `musicTrackKey`. */
export function removeMusicRecent(trackKey: string): void {
  recentStore.update((list) => {
    const next = list.filter((entry) => musicTrackKey(entry) !== trackKey);
    return next.length === list.length ? list : next;
  });
}

/** Clears all recent plays. */
export function clearMusicRecent(): void {
  recentStore.update((list) => (list.length === 0 ? list : []));
}

/** User-created playlists in creation order (reactive). */
export function musicPlaylists(): MusicPlaylist[] {
  return playlistStore.get();
}

/** Finds a playlist by id. */
export function findMusicPlaylist(id: string): MusicPlaylist | null {
  return playlistStore.get().find((playlist) => playlist.id === id) ?? null;
}

/** Whether another playlist already uses `title` (case-insensitive). */
export function musicPlaylistTitleTaken(title: string, exceptId?: string): boolean {
  const wanted = title.trim().toLocaleLowerCase();
  return playlistStore
    .get()
    .some((playlist) => playlist.id !== exceptId && playlist.title.trim().toLocaleLowerCase() === wanted);
}

/** Creates a playlist; returns null when the name is empty or already used. */
export function createMusicPlaylist(
  title: string,
  description = "",
  color?: MusicPlaylistColor,
): MusicPlaylist | null {
  const name = title.trim();
  if (!name || musicPlaylistTitleTaken(name)) return null;
  const now = Date.now();
  const playlist: MusicPlaylist = {
    id: `pl-${now.toString(36)}-${playlistSeed++}`,
    title: name,
    description: description.trim(),
    color: color ?? MUSIC_PLAYLIST_COLORS[playlistStore.get().length % MUSIC_PLAYLIST_COLORS.length],
    tracks: [],
    createdAt: now,
    updatedAt: now,
  };
  playlistStore.update((list) => [...list, playlist]);
  return playlist;
}

/** Updates a playlist's title, description or cover color; returns false when empty/duplicate/missing/unchanged. */
export function updateMusicPlaylist(
  id: string,
  changes: { title?: string; description?: string; color?: MusicPlaylistColor },
): boolean {
  const name = changes.title?.trim();
  if (changes.title !== undefined) {
    if (!name || musicPlaylistTitleTaken(name, id)) return false;
  }
  let changed = false;
  playlistStore.update((list) =>
    list.map((playlist) => {
      if (playlist.id !== id) return playlist;
      const title = name ?? playlist.title;
      const description = changes.description !== undefined ? changes.description.trim() : playlist.description;
      const color = changes.color ?? playlist.color;
      if (
        title === playlist.title &&
        description === playlist.description &&
        color.c1 === playlist.color.c1 &&
        color.c2 === playlist.color.c2
      ) {
        return playlist;
      }
      changed = true;
      return { ...playlist, title, description, color, updatedAt: Date.now() };
    }),
  );
  return changed;
}

/** Renames a playlist; returns false when empty/duplicate/missing. */
export function renameMusicPlaylist(id: string, title: string): boolean {
  return updateMusicPlaylist(id, { title });
}

/** Deletes a playlist; returns whether it existed. */
export function deleteMusicPlaylist(id: string): boolean {
  const existing = playlistStore.get();
  const next = existing.filter((playlist) => playlist.id !== id);
  if (next.length === existing.length) return false;
  playlistStore.set(next);
  return true;
}

export type AddTrackResult = "added" | "exists" | "missing";

/** Adds a track to a playlist, deduped by `musicTrackKey`. */
export function addTrackToMusicPlaylist(id: string, track: TrackSource): AddTrackResult {
  const existing = findMusicPlaylist(id);
  if (!existing) return "missing";
  const snapshot = toMusicLibraryTrack(track);
  const key = musicTrackKey(snapshot);
  if (existing.tracks.some((item) => musicTrackKey(item) === key)) return "exists";
  playlistStore.update((list) =>
    list.map((playlist) =>
      playlist.id === id
        ? { ...playlist, tracks: [...playlist.tracks, snapshot], updatedAt: Date.now() }
        : playlist,
    ),
  );
  return "added";
}

/** Removes one track from a playlist by `musicTrackKey`. */
export function removeTrackFromMusicPlaylist(id: string, trackKey: string): boolean {
  let removed = false;
  playlistStore.update((list) =>
    list.map((playlist) => {
      if (playlist.id !== id) return playlist;
      const next = playlist.tracks.filter((track) => musicTrackKey(track) !== trackKey);
      if (next.length === playlist.tracks.length) return playlist;
      removed = true;
      return { ...playlist, tracks: next, updatedAt: Date.now() };
    }),
  );
  return removed;
}

/** Moves a track within a playlist; returns false when the indices are out of range or unchanged. */
export function moveMusicPlaylistTrack(id: string, fromIndex: number, toIndex: number): boolean {
  let moved = false;
  playlistStore.update((list) =>
    list.map((playlist) => {
      if (playlist.id !== id) return playlist;
      if (fromIndex === toIndex) return playlist;
      if (fromIndex < 0 || fromIndex >= playlist.tracks.length) return playlist;
      if (toIndex < 0 || toIndex >= playlist.tracks.length) return playlist;
      const tracks = playlist.tracks.slice();
      const [track] = tracks.splice(fromIndex, 1);
      tracks.splice(toIndex, 0, track);
      moved = true;
      return { ...playlist, tracks, updatedAt: Date.now() };
    }),
  );
  return moved;
}
