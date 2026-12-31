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
    name: `影视源${String(index + 1).padStart(2, "0")}`,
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
  }
});
