import { expect, open, test } from "nsh/test";

const API = "https://vod.example.com/api.php/provide/vod/";

const VOD = {
  vod_id: "1",
  vod_name: "测试影片",
  vod_pic: "https://img.example.com/poster.jpg",
  vod_year: "2026",
  vod_play_from: "线路A$$$线路B",
  vod_play_url:
    "第1集$https://stream.example.com/a1.m3u8#第2集$https://stream.example.com/a2.m3u8$$$第1集$https://stream.example.com/b1.m3u8#第2集$https://stream.example.com/b2.m3u8",
};

function apiResponse(url: string) {
  const decoded = decodeURIComponent(url);
  if (decoded.includes("ac=list")) return { body: { code: 1, class: [], list: [] } };
  if (decoded.includes("ids=1")) return { body: { code: 1, page: 1, pagecount: 1, list: [VOD] } };
  if (decoded.includes("wd=")) return { body: { code: 1, page: 1, pagecount: 1, list: [VOD] } };
  return { body: { code: 1, page: 1, pagecount: 1, list: [VOD] } };
}

test("phone episodes page keeps many matched lines in one horizontal row", async () => {
  const sources = Array.from({ length: 12 }, (_, index) => ({
    id: `s${index + 1}`,
    pluginId: "maccms",
    name: index === 2 ? "超长影视播放源名称用于检查省略显示效果" : `影视源${String(index + 1).padStart(2, "0")}`,
    config: { api: API },
    addedAt: index + 1,
  }));
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    width: 360,
    height: 800,
    storage: {
      "letv.sources.v1": JSON.stringify(sources),
      "letv.plugin-home-catalog.v1": '"tvbox:s1"',
    },
    network: { [`GET ${API}*`]: (request) => apiResponse(request.url) },
  });
  await app.waitFor("首页");
  await app.waitFor("测试影片");
  await app.press("role:button[测试影片]");
  await app.waitFor("立即播放");
  await app.press("role:button[立即播放]");
  await app.waitFor("线路");
  await app.waitFor("影视源12 · 线路B · 2 集");

  const first = app.layout("role:button[影视源01 · 线路A · 2 集]");
  const middle = app.layout("role:button[影视源06 · 线路B · 2 集]");
  const last = app.layout("role:button[影视源12 · 线路B · 2 集]");
  const episode = app.layout("role:button[第1集]");
  expect(first).not.toBeNull();
  expect(middle).not.toBeNull();
  expect(last).not.toBeNull();
  expect(episode).not.toBeNull();
  if (first && middle && last && episode) {
    expect(middle.y).toBe(first.y);
    expect(last.y).toBe(first.y);
    expect(last.x).toBeGreaterThan(middle.x);
    expect(episode.y).toBeLessThan(420);
    // Phone line chips show exactly two columns and keep only the source name plus episode count.
    expect(first.width).toBeLessThanOrEqual((360 - 16 * 2) / 2);
    expect(app.shows("线路A")).toBe(false);
    expect(app.shows("影视源01 · 2 集")).toBe(true);
  }
  const longChip = app.layout("role:button[超长影视播放源名称用于检查省略显示效果 · 线路A · 2 集]");
  const longChipText = app.layout("text:超长影视播放源名称用于检查省略显示效果 · 2 集 >> nth=0");
  expect(longChip).not.toBeNull();
  expect(longChipText).not.toBeNull();
  if (longChip && longChipText) {
    expect(longChipText.x).toBeGreaterThanOrEqual(longChip.x + 8 - 0.5);
    expect(longChipText.x + longChipText.width).toBeLessThanOrEqual(longChip.x + longChip.width - 8 + 0.5);
  }

  const secondEpisode = app.layout("role:button[第2集]");
  expect(secondEpisode).not.toBeNull();
  if (episode && secondEpisode) {
    expect(secondEpisode.y).toBe(episode.y);
    expect(secondEpisode.x).toBeGreaterThan(episode.x);
    expect(secondEpisode.x + secondEpisode.width).toBeLessThanOrEqual(360 - 16 + 1);
  }
});

test("a filtered mismatch hint disappears after matching completes", async () => {
  const API_BAD = "https://vod-bad.example.com/api.php/provide/vod/";
  const BAD = {
    ...VOD,
    vod_play_from: "线路C",
    vod_play_url: Array.from({ length: 10 }, (_, index) => `第${index + 1}集$https://stream.example.com/c${index + 1}.m3u8`).join("#"),
  };
  const sources = [
    { id: "s1", pluginId: "maccms", name: "影视源A", config: { api: API }, addedAt: 1 },
    { id: "s2", pluginId: "maccms", name: "影视源B", config: { api: API_BAD }, addedAt: 2 },
    { id: "s3", pluginId: "maccms", name: "影视源C", config: { api: API }, addedAt: 3 },
  ];
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    width: 360,
    height: 800,
    storage: {
      "letv.sources.v1": JSON.stringify(sources),
      "letv.plugin-home-catalog.v1": '"tvbox:s1"',
    },
    network: {
      [`GET ${API}*`]: (request) => apiResponse(request.url),
      [`GET ${API_BAD}*`]: { body: { code: 1, page: 1, pagecount: 1, list: [BAD] } },
    },
  });
  await app.waitFor("首页");
  await app.waitFor("测试影片");
  await app.press("role:button[测试影片]");
  await app.waitFor("立即播放");
  await app.press("role:button[立即播放]");
  await app.waitFor("影视源A · 线路A · 2 集");
  await app.waitFor("影视源C · 线路A · 2 集");
  await app.wait(100);
  expect(app.count("role:button[影视源B · 线路C · 10 集]")).toBe(0);
  expect(app.shows("已过滤 1 个疑似不匹配的来源")).toBe(false);
});
