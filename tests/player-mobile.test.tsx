import { expect, open, test } from "nsh/test";

const API = "https://vod.example.com/api.php/provide/vod/";

const EPISODES = Array.from({ length: 7 }, (_, index) => `第${index + 1}集$https://stream.example.com/episode-${index + 1}.m3u8`).join("#");

const VOD = {
  vod_id: "1",
  vod_name: "手机影片",
  vod_pic: "https://img.example.com/poster.jpg",
  vod_year: "2026",
  vod_play_from: "线路A",
  vod_play_url: EPISODES,
};

function apiResponse(url: string) {
  const decoded = decodeURIComponent(url);
  if (decoded.includes("ac=list")) return { body: { code: 1, class: [], list: [] } };
  return { body: { code: 1, page: 1, pagecount: 1, list: [VOD] } };
}

test("phone video player uses compact transport controls, fullscreen, mute and a visible playlist drawer", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    clock: {},
    width: 360,
    height: 800,
    storage: {
      "letv.sources.v1": JSON.stringify([
        { id: "s1", pluginId: "maccms", name: "影视源", config: { api: API }, addedAt: 1 },
      ]),
      "letv.plugin-home-catalog.v1": '"tvbox:s1"',
    },
    network: { [`GET ${API}*`]: (request) => apiResponse(request.url) },
  });
  await app.waitFor("首页");
  await app.waitFor("手机影片");
  await app.press("role:button[手机影片]");
  await app.waitFor("立即播放");
  await app.press("role:button[立即播放]");
  await app.waitFor("线路");
  await app.press("role:button[第1集]");
  await app.waitFor("id:player-native");
  const mediaUrl = () =>
    (app.nativeProps("id:player-native")?.props as { media?: { url?: string } } | undefined)?.media?.url;
  await app.waitUntil(() => mediaUrl() === "https://stream.example.com/episode-1.m3u8");
  await app.nativeEvent("id:player-native", "load", {});
  await app.waitUntil(() => app.enabled("role:button[暂停]"));

  // Phones drag the progress bar instead of using ±10s buttons, and the play button is compact.
  expect(app.count("role:button[-10s]")).toBe(0);
  expect(app.count("role:button[+10s]")).toBe(0);
  const pause = app.layout("role:button[暂停]");
  expect(pause).not.toBeNull();
  if (pause) expect(pause.height).toBeLessThanOrEqual(46);
  expect(app.enabled("role:button[上一集]")).toBe(false);
  expect(app.enabled("role:button[下一集]")).toBe(true);

  await app.press("role:button[下一集]");
  await app.waitUntil(() => mediaUrl() === "https://stream.example.com/episode-2.m3u8");
  expect(app.shows("第 2 集 / 共 7 集")).toBe(true);
  await app.nativeEvent("id:player-native", "load", {});
  await app.waitUntil(() => app.enabled("role:button[上一集]"));
  await app.press("role:button[上一集]");
  await app.waitUntil(() => mediaUrl() === "https://stream.example.com/episode-1.m3u8");
  await app.nativeEvent("id:player-native", "load", {});

  // Speed and quality can be adjusted directly from the phone transport area.
  await app.press("role:button[倍速 1x]");
  await app.waitFor("倍速 1.25x");
  expect((app.nativeProps("id:player-native")?.props as { rate?: number } | undefined)?.rate).toBe(1.25);

  await app.nativeEvent("id:player-native", "tracks", {
    audio: [],
    text: [],
    textOff: true,
    video: [1080, 720],
  });
  await app.waitFor("清晰度 自动");
  const playLayout = app.layout("role:button[暂停]");
  const speedLayout = app.layout("role:button[倍速 1.25x]");
  const qualityLayout = app.layout("role:button[清晰度 自动]");
  const muteLayout = app.layout("role:button[静音]");
  expect(playLayout).not.toBeNull();
  expect(speedLayout).not.toBeNull();
  expect(qualityLayout).not.toBeNull();
  expect(muteLayout).not.toBeNull();
  if (playLayout && speedLayout && qualityLayout && muteLayout) {
    const centerY = (box: { y: number; height: number }) => box.y + box.height / 2;
    expect(centerY(speedLayout)).toBe(centerY(playLayout));
    expect(centerY(qualityLayout)).toBe(centerY(playLayout));
    expect(centerY(muteLayout)).toBe(centerY(playLayout));
    expect(muteLayout.x + muteLayout.width).toBeLessThanOrEqual(360 - 16 + 1);
  }
  await app.press("role:button[清晰度 自动]");
  await app.waitFor("清晰度 1080P");
  expect((app.nativeProps("id:player-native")?.props as { quality?: unknown } | undefined)?.quality).toBe(1080);

  // Mute toggles the native player and reflects the muted icon/label.
  await app.press("role:button[静音]");
  await app.waitUntil(() => (app.nativeProps("id:player-native")?.props as { muted?: boolean } | undefined)?.muted === true);
  expect(app.shows("取消静音")).toBe(true);
  await app.press("role:button[取消静音]");
  await app.waitUntil(() => (app.nativeProps("id:player-native")?.props as { muted?: boolean } | undefined)?.muted === false);
  expect(app.shows("静音")).toBe(true);

  // Fullscreen is available on phones and hardware back exits fullscreen before leaving playback.
  await app.press("role:button[全屏]");
  await app.waitFor("退出全屏");
  await app.back();
  await app.waitFor("全屏");
  expect(app.count("id:player-native")).toBe(1);

  // The top-right playlist opens a tall-enough bottom sheet with visible rows.
  await app.press("role:button[播放列表]");
  await app.waitFor("手机影片 · 7 项");
  const first = app.layout("role:button[第1集]");
  const second = app.layout("role:button[第2集]");
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  if (first && second) {
    expect(first.y).toBeGreaterThan(0);
    expect(second.y).toBeGreaterThan(first.y);
    expect(second.y).toBeLessThan(800);
  }
});
