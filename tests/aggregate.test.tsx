import { expect, open, test } from "nsh/test";
import { sha256Hex } from "../src/core/lib/sha256";

const digest = (text: string) => `sha256:${sha256Hex(text)}`;

test("imports an aggregate live source using each item name", async () => {
  const playlist = "#EXTM3U\n#EXTINF:-1 group-title=\"央视\",CCTV-1\nhttp://stream.example.com/cctv1.m3u8\n";
  const aggregateUrl = "https://plugins.example.com/live.json";
  const network = {
    [`GET ${aggregateUrl}`]: {
      body: {
        desc: "聚合直播源：演示直播源",
        items: [{ name: "演示直播源", url: "live/demo.m3u", digest: digest(playlist) }],
      },
    },
    "GET https://plugins.example.com/live/demo.m3u": { body: playlist },
  };
  const app = await open("../App.tsx", { locale: "zh-CN", network, width: 1200, height: 1200 });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.press("直播源");
  await app.waitFor("添加直播源");
  await app.type("text:直播源地址（如 https://example.com/tv.m3u 或 iptv.txt）", aggregateUrl);
  await app.press("解析 / 导入");
  await app.waitFor("聚合导入完成：新增 1 个直播源，跳过重复 0 个，失败 0 个");
  await app.waitFor("演示直播源");
  const sources = JSON.parse(app.storage()["letv.live-sources.v1"] ?? "[]");
  expect(sources.length).toBe(1);
  expect(sources[0].name).toBe("演示直播源");
  expect(sources[0].pluginId).toBe("live_m3u");
});

test("imports an aggregate music source, installs its plugin and uses each item name", async () => {
  const pluginSource = [
    "// ==LeTVPlugin==",
    '// {"id":"demo-aggregate-music","name":"演示音乐插件","version":1,"api":2,"provides":["music"],"description":"demo"}',
    "// ==/LeTVPlugin==",
    "export const music = { search() { return { items: [], hasMore: false }; } };",
  ].join("\n");
  const aggregateUrl = "https://plugins.example.com/music.json";
  const pluginUrl = "https://plugins.example.com/plugins/music/demo.js";
  const network = {
    [`GET ${aggregateUrl}`]: {
      body: {
        desc: "聚合音乐源：演示音乐源",
        items: [{ name: "演示音乐源", url: "plugins/music/demo.js", digest: digest(pluginSource) }],
      },
    },
    [`GET ${pluginUrl}`]: { body: pluginSource },
  };
  const app = await open("../App.tsx", { locale: "zh-CN", network, width: 1200, height: 1200 });
  await app.waitFor("首页");
  await app.press("role:tab[音乐]");
  await app.press("role:button[音乐源设置] >> nth=0");
  await app.waitFor("添加音乐源");
  await app.type("text:聚合音乐源 JSON 地址（留空添加单个音乐源）", aggregateUrl);
  await app.press("解析 / 导入");
  await app.waitFor("聚合导入完成：新增 1 个音乐源，跳过重复 0 个，需配置 0 个，失败 0 个");
  await app.waitFor("演示音乐源");
  const sources = JSON.parse(app.storage()["letv.music-sources.v1"] ?? "[]");
  expect(sources.length).toBe(1);
  expect(sources[0].name).toBe("演示音乐源");
  expect(sources[0].pluginId).toBe("demo-aggregate-music");
  const plugins = JSON.parse(app.storage()["letv.plugins.v1"] ?? "{}");
  expect(plugins["demo-aggregate-music"]).toBeTruthy();
});

test("imports an aggregate TVBox source and names each topic after its item", async () => {
  const siteApi = "https://vod.example.com/api.php/provide/vod/";
  const config = {
    sites: [{ name: "聚合影视站", type: 1, api: siteApi }],
  };
  const aggregateUrl = "https://plugins.example.com/tvbox.json";
  const configUrl = "https://plugins.example.com/sources/demo.json";
  const configText = JSON.stringify(config);
  const network = {
    [`GET ${siteApi}?ac=list`]: { body: { code: 1, class: [], list: [] } },
    [`GET ${siteApi}?ac=videolist&pg=1`]: {
      body: { code: 1, page: 1, pagecount: 1, list: [{ vod_id: "1", vod_name: "示例影片" }] },
    },
    [`GET ${aggregateUrl}`]: {
      body: {
        desc: "聚合 TVBox 配置：演示 TVBox",
        items: [{ name: "演示 TVBox", url: "sources/demo.json", digest: digest(configText) }],
      },
    },
    [`GET ${configUrl}`]: { body: configText },
  };
  const app = await open("../App.tsx", { locale: "zh-CN", network, width: 1200, height: 1200 });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.press("影视源");
  await app.waitFor("导入 TVBox 配置");
  await app.type("text:TVBox 配置地址", aggregateUrl);
  await app.press("导入");
  await app.waitFor("导入完成：新增 1 个影视源，跳过重复 0 个，跳过无内容 0 个，解析失败 0 个，忽略 type 3/不支持 0 个");
  const topics = JSON.parse(app.storage()["letv.tvbox-topics.v1"] ?? "[]");
  expect(topics.length).toBe(1);
  expect(topics[0].name).toBe("演示 TVBox");
  expect(topics[0].sourceIds.length).toBe(1);
});

test("regular live source form detects an aggregate JSON URL and imports its items", async () => {
  const playlist = "#EXTM3U\n#EXTINF:-1 group-title=\"央视\",CCTV-1\nhttp://stream.example.com/cctv1.m3u8\n";
  const aggregateUrl = "https://gh-proxy.com/https://raw.githubusercontent.com/example/catalog/main/live.json";
  const network = {
    [`GET ${aggregateUrl}`]: {
      body: {
        desc: "聚合直播源：演示直播源",
        items: [{ name: "演示聚合直播源", url: "live/demo.m3u", digest: digest(playlist) }],
      },
    },
    "GET https://gh-proxy.com/https://raw.githubusercontent.com/example/catalog/main/live/demo.m3u": { body: playlist },
  };
  const app = await open("../App.tsx", { locale: "zh-CN", network, width: 1200, height: 1200 });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.press("直播源");
  await app.waitFor("添加直播源");
  await app.type("text:直播源地址（如 https://example.com/tv.m3u 或 iptv.txt）", aggregateUrl);
  await app.press("解析 / 导入");
  await app.waitFor("聚合导入完成：新增 1 个直播源，跳过重复 0 个，失败 0 个");
  await app.waitFor("演示聚合直播源");
  const sources = JSON.parse(app.storage()["letv.live-sources.v1"] ?? "[]");
  expect(sources.length).toBe(1);
  expect(sources[0].name).toBe("演示聚合直播源");
  expect(sources[0].pluginId).toBe("live_m3u");
});

test("phone live aggregate import works while the keyboard and floating dock are up", async () => {
  const playlist = "#EXTM3U\n#EXTINF:-1 group-title=\"央视\",CCTV-1\nhttp://stream.example.com/cctv1.m3u8\n";
  const aggregateUrl = "https://gh-proxy.com/https://raw.githubusercontent.com/sixinyiyu/LeTV_plugins/main/live.json";
  const network = {
    [`GET ${aggregateUrl}`]: {
      body: {
        desc: "聚合直播源：演示直播源",
        items: [{ name: "演示聚合直播源", url: "live/demo.m3u", digest: digest(playlist) }],
      },
    },
    "GET https://gh-proxy.com/https://raw.githubusercontent.com/sixinyiyu/LeTV_plugins/main/live/demo.m3u": { body: playlist },
  };
  const app = await open("../App.tsx", { locale: "zh-CN", network, width: 360, height: 800 });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.scroll("直播源", 1200);
  await app.press("直播源");
  await app.waitFor("添加直播源");
  const input = "text:直播源地址（如 https://example.com/tv.m3u 或 iptv.txt）";
  await app.type(input, aggregateUrl);
  await app.setKeyboardHeight(300);

  // The IME replaces the floating bottom navigation instead of stacking over the form.
  expect(app.count("id:bottom-tab-track")).toBe(0);
  await app.scroll(input, 800);
  const parse = app.layout("role:button[解析 / 导入]");
  expect(parse).not.toBeNull();
  if (parse) expect(parse.y + parse.height).toBeLessThanOrEqual(800 - 300 + 0.5);
  await app.press("role:button[解析 / 导入]");
  await app.waitUntil(() => JSON.parse(app.storage()["letv.live-sources.v1"] ?? "[]").length === 1);
  expect(JSON.parse(app.storage()["letv.live-sources.v1"] ?? "[]")[0].name).toBe("演示聚合直播源");

  await app.setKeyboardHeight(0);
  await app.waitFor("id:bottom-tab-track");
});
