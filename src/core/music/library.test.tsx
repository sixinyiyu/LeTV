// Unit tests for recent-play retention.
import { expect, test } from "nsh/test";
import { RECENT_RETENTION_MS } from "../store/retention";
import { musicRecent, pruneExpiredMusicRecent, recordMusicRecent, type MusicLibraryTrack } from "./library";

const track = (id: string, title: string): MusicLibraryTrack => ({
  sourceId: "source-1",
  pluginId: "demo-music",
  sourceName: "演示音乐",
  item: { id, title },
});

test("music recent plays expire after three months", () => {
  const item = track("expiring", "即将过期的歌");
  recordMusicRecent(item);
  expect(musicRecent().some((entry) => entry.item.id === item.item.id)).toBe(true);
  pruneExpiredMusicRecent(Date.now() + RECENT_RETENTION_MS + 1000);
  expect(musicRecent().some((entry) => entry.item.id === item.item.id)).toBe(false);
});
