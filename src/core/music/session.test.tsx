// Unit tests for the in-memory music playback session.
import { expect, test } from "nsh/test";
import { musicSession, startMusicPlayback, clearMusicPlayback, type MusicPlayItem } from "./session";

const catalogTrack: MusicPlayItem = {
  sourceId: "curated:demo",
  pluginId: "curated",
  sourceName: "优选",
  item: { id: "music-one", title: "重入测试歌曲", artist: "测试歌手" },
};

const matchedTrack: MusicPlayItem = {
  sourceId: "source-1",
  pluginId: "demo-music",
  sourceName: "演示音乐",
  item: { id: "matched-track", title: "重入测试歌曲", artist: "测试歌手" },
};

test("re-entering the current track keeps the active queue and its fallback source", () => {
  startMusicPlayback("重入测试歌曲", [{ ...catalogTrack, fallbacks: [matchedTrack], fallbackIndex: 0 }], 0);
  startMusicPlayback("重入测试歌曲", [{ ...catalogTrack }], 0);
  const current = musicSession();
  expect(current?.items[0].fallbacks?.length).toBe(1);
  expect(current?.items[0].fallbackIndex).toBe(0);
  expect(current?.items.length).toBe(1);
  clearMusicPlayback();
  expect(musicSession()).toBe(null);
});
