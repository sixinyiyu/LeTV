// Direct playback for music tracks embedded in catalog data (for example a curated music subject).
// The track's own `extra.url` is used as the media URL, so no configured music source or plugin
// action is required; MusicPlayerPage falls back to this helper before resolving a music plugin.
import type { MusicItem } from "tv-native";

export interface DirectMusicMedia {
  url: string;
  headers: Record<string, string>;
  expiresAt: number | null;
}

/** Returns the media embedded on a music item, or null when it has no direct HTTP(S) URL. */
export function directMusicMedia(item: MusicItem): DirectMusicMedia | null {
  const extra = item.extra ?? {};
  const rawUrl = typeof extra.url === "string" ? extra.url.trim() : "";
  if (!/^https?:\/\//i.test(rawUrl)) return null;
  const headers: Record<string, string> = {};
  const rawHeaders = extra.headers;
  if (rawHeaders && typeof rawHeaders === "object" && !Array.isArray(rawHeaders)) {
    for (const [key, value] of Object.entries(rawHeaders)) {
      const name = key.trim();
      if (name && typeof value === "string" && value.trim()) headers[name] = value.trim();
    }
  }
  return { url: rawUrl, headers, expiresAt: null };
}
