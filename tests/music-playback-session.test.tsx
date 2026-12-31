import { expect, open, test } from "nsh/test";

const PLUGIN_SOURCE = [
  "// ==LeTVPlugin==",
  "// {",
  '//   "id": "demo-music",',
  '//   "name": "演示音乐",',
  '//   "version": 1,',
  '//   "api": 2,',
  '//   "provides": ["music"]',
  "// }",
  "// ==/LeTVPlugin==",
  "export const music = {",
  "  search(keyword) {",
  "    return { items: keyword ? [{ id: 'track-1', title: keyword, artist: '周杰伦', album: '叶惠美' }] : [], hasMore: false };",
  "  },",
  "  getMediaSource() { return { url: 'https://music.example.com/standard.mp3', headers: {} }; },",
  "};",
].join("\n");

const STORAGE = {
  "letv.plugins.v1": JSON.stringify({
    "demo-music": { source: PLUGIN_SOURCE, installedAt: 1 },
  }),
  "letv.music-sources.v1": JSON.stringify([
    { id: "source-1", pluginId: "demo-music", name: "演示音乐", config: {}, addedAt: 1 },
  ]),
  "letv.music-recent.v1": JSON.stringify([
    {
      sourceId: "source-1",
      pluginId: "demo-music",
      sourceName: "演示音乐",
      item: { id: "track-1", title: "晴天", artist: "周杰伦", album: "叶惠美" },
      playedAt: Date.now(),
    },
  ]),
};

test("closing the mini player stops playback and removes the native player", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    network: { "GET https://music.example.com/standard.mp3": { body: "" } },
    storage: STORAGE,
    width: 1200,
    height: 1800,
  });
  await app.waitFor("首页");
  await app.press("role:tab[音乐]");
  await app.waitFor("最近播放");
  await app.press("role:button[播放「晴天」]");
  await app.waitFor("正在播放");
  await app.waitFor("id:music-player-native");
  await app.nativeEvent("id:music-player-native", "load", {});
  await app.nativeEvent("id:music-player-native", "progress", { currentTime: 12, duration: 100 });

  await app.press("role:button[返回]");
  await app.waitFor("id:music-mini-player");
  expect(app.count("id:music-player-native")).toBe(1);

  await app.press("role:button[停止播放]");
  await app.waitUntil(() => app.count("id:music-mini-player") === 0 && app.count("id:music-player-native") === 0);
});
