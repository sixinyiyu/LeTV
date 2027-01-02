import { expect, open, test } from "nsh/test";

function pluginSource(id: string, name: string, mp3: string, duration: number, playable = true) {
  return [
    "// ==LeTVPlugin==",
    "// {",
    `//   "id": "${id}",`,
    `//   "name": "${name}",`,
    '//   "version": 1,',
    '//   "api": 2,',
    '//   "provides": ["music"]',
    "// }",
    "// ==/LeTVPlugin==",
    "export const music = {",
    "  search(keyword) {",
    `    if (!keyword) return { items: [], hasMore: false };`,
    `    return { items: [{ id: 'track-1', title: '我们的爱', artist: 'F.I.R.飞儿乐团', duration: ${duration} }], hasMore: false };`,
    "  },",
    playable
      ? `  getMediaSource() { return { url: '${mp3}', headers: {} }; },`
      : `  getMediaSource() { throw new Error('no playable url'); },`,
    "};",
  ].join("\n");
}

function storage(recentDuration: number, altPlayable = true) {
  return {
    "letv.plugins.v1": JSON.stringify({
      "demo-music": { source: pluginSource("demo-music", "演示音乐", "https://music.example.com/source1.mp3", 240), installedAt: 1 },
      "alt-music": { source: pluginSource("alt-music", "备用音乐", "https://music.example.com/source2.mp3", 240, altPlayable), installedAt: 2 },
    }),
    "letv.music-sources.v1": JSON.stringify([
      { id: "source-1", pluginId: "demo-music", name: "演示音乐", config: {}, addedAt: 1 },
      { id: "source-2", pluginId: "alt-music", name: "备用音乐", config: {}, addedAt: 2 },
    ]),
    "letv.music-recent.v1": JSON.stringify([
      {
        sourceId: "source-1",
        pluginId: "demo-music",
        sourceName: "演示音乐",
        item: { id: "track-1", title: "我们的爱", artist: "F.I.R.飞儿乐团", duration: recentDuration },
        playedAt: Date.now(),
      },
    ]),
  };
}

const NETWORK = {
  "GET https://music.example.com/source1.mp3": { body: "" },
  "GET https://music.example.com/source2.mp3": { body: "" },
};

async function openRecent(duration: number, altPlayable = true) {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    clock: {},
    network: NETWORK,
    storage: storage(duration, altPlayable),
    width: 360,
    height: 800,
  });
  await app.waitFor("首页");
  await app.press("role:tab[音乐]");
  await app.waitFor("最近播放");
  await app.press("role:button[播放「我们的爱」]");
  await app.waitFor("正在播放");
  await app.waitFor("id:music-player-native");
  return app;
}

function mediaUrl(app: Awaited<ReturnType<typeof open>>) {
  const native = app.nativeProps("id:music-player-native");
  return (native?.props as { media?: { url?: string } } | undefined)?.media?.url;
}

test("a truncated playback source is detected from its real duration and replaced automatically", async () => {
  const app = await openRecent(240);
  await app.waitUntil(() => mediaUrl(app) === "https://music.example.com/source1.mp3");
  await app.nativeEvent("id:music-player-native", "load", {});
  await app.nativeEvent("id:music-player-native", "progress", { currentTime: 5, duration: 30 });
  await app.waitUntil(() => mediaUrl(app) === "https://music.example.com/source2.mp3");
  expect(app.shows("当前音源时长与歌曲不匹配，请切换音源")).toBe(false);
});

test("the music player settings lists preflighted sources and switches manually", async () => {
  const app = await openRecent(240);
  await app.waitUntil(() => mediaUrl(app) === "https://music.example.com/source1.mp3");
  await app.nativeEvent("id:music-player-native", "load", {});
  await app.nativeEvent("id:music-player-native", "progress", { currentTime: 5, duration: 240 });
  await app.press("role:button[播放设置]");
  await app.waitFor("音乐源");
  expect(app.shows("演示音乐")).toBe(true);
  await app.press("role:button[切换音源]");
  await app.waitFor("备用音乐");
  expect(mediaUrl(app)).toBe("https://music.example.com/source1.mp3");
  await app.press("role:button[备用音乐]");
  await app.waitUntil(() => mediaUrl(app) === "https://music.example.com/source2.mp3");
});

test("sources whose getMediaSource preflight fails are omitted from the source list", async () => {
  const app = await openRecent(240, false);
  await app.waitUntil(() => mediaUrl(app) === "https://music.example.com/source1.mp3");
  await app.nativeEvent("id:music-player-native", "load", {});
  await app.nativeEvent("id:music-player-native", "progress", { currentTime: 5, duration: 240 });
  await app.press("role:button[播放设置]");
  await app.press("role:button[切换音源]");
  await app.waitFor("没有找到可切换的其他音源");
  expect(app.shows("备用音乐")).toBe(false);
  expect(mediaUrl(app)).toBe("https://music.example.com/source1.mp3");
});
test("a failed preflighted fallback automatically moves to the next source", async () => {
  const app = await openRecent(240);
  await app.waitUntil(() => mediaUrl(app) === "https://music.example.com/source1.mp3");
  await app.nativeEvent("id:music-player-native", "load", {});
  await app.nativeEvent("id:music-player-native", "progress", { currentTime: 5, duration: 240 });
  await app.press("role:button[播放设置]");
  await app.press("role:button[切换音源]");
  await app.waitFor("备用音乐");
  await app.press("role:button[备用音乐]");
  await app.waitUntil(() => mediaUrl(app) === "https://music.example.com/source2.mp3");
  await app.nativeEvent("id:music-player-native", "load", {});
  await app.nativeEvent("id:music-player-native", "error", { message: "expired", code: "HTTP" });
  await app.waitUntil(() => mediaUrl(app) === "https://music.example.com/source1.mp3");
});
