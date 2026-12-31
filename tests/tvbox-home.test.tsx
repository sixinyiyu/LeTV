import { expect, open, test } from "nsh/test";

const BAD_API = "https://bad.example.com/api.php/provide/vod/";
const GOOD_API = "https://good.example.com/api.php/provide/vod/";
const CONFIG_URL = "https://tvbox.example.com/sites.json";

const NETWORK = {
  [`GET ${BAD_API}?ac=list`]: { body: { code: 1, class: [], list: [] } },
  [`GET ${BAD_API}?ac=videolist&pg=1`]: { body: { code: 1, page: 1, pagecount: 1, list: [] } },
  [`GET ${BAD_API}?ac=detail&pg=1`]: { body: { code: 1, page: 1, pagecount: 1, list: [] } },
  [`GET ${GOOD_API}?ac=list`]: { body: { code: 1, class: [], list: [] } },
  [`GET ${GOOD_API}?ac=videolist&pg=1`]: {
    body: { code: 1, page: 1, pagecount: 1, list: [{ vod_id: "1", vod_name: "有效影片" }] },
  },
  [`GET ${GOOD_API}?ac=detail&pg=1`]: {
    body: { code: 1, page: 1, pagecount: 1, list: [{ vod_id: "1", vod_name: "有效影片" }] },
  },
  [`GET ${CONFIG_URL}`]: {
    body: {
      sites: [
        { name: "无效影视站", type: 1, api: BAD_API },
        { name: "有效影视站", type: 1, api: GOOD_API },
      ],
    },
  },
};

test("TVBox import skips sites without catalog content", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.sources.v1": JSON.stringify([
        { id: "legacy-bad", pluginId: "maccms", name: "旧无效影视站", config: { api: BAD_API }, addedAt: 1 },
      ]),
    },
    network: NETWORK,
    width: 1200,
    height: 900,
  });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.press("影视源");
  await app.waitFor("导入 TVBox 配置");
  await app.type("text:TVBox 配置地址", CONFIG_URL);
  await app.press("导入");
  await app.waitFor("有效影视站");
  expect(app.shows("无效影视站")).toBe(false);
  const sources = JSON.parse(app.storage()["letv.sources.v1"] ?? "[]");
  expect(sources.length).toBe(1);
  expect(sources[0].name).toBe("有效影视站");
  const topics = JSON.parse(app.storage()["letv.tvbox-topics.v1"] ?? "[]");
  expect(topics.length).toBe(1);
  expect(topics[0].sourceIds).toEqual([sources[0].id]);
});

test("desktop sidebar keeps settings visible and scrolls many channels", async () => {
  const CURATED_URL = "https://plugins.example.com/curated/sidebar.json";
  const channels = Array.from({ length: 24 }, (_, index) => ({
    id: `channel-${index}`,
    title: `测试频道${String(index + 1).padStart(2, "0")}`,
    subjects: [
      {
        id: `subject-${index}`,
        title: "内容",
        type: "grid",
        columns: 4,
        widgets: [{ id: `widget-${index}`, widgetType: "movie", itemIds: ["movie-one"] }],
      },
    ],
  }));
  const document = {
    schema: "letv.curated/v1",
    name: "侧栏演示",
    channels,
    items: [{ id: "movie-one", kind: "movie", title: "演示电影" }],
  };
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    platform: "windows",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url: CURATED_URL } }),
    },
    network: { [`GET ${CURATED_URL}`]: { body: document } },
    width: 1200,
    height: 600,
  });
  await app.waitFor("测试频道01");
  await app.waitFor("id:sidebar-nav-scroll");
  const settings = app.layout("role:button[设置]");
  expect(settings !== null && settings.y + settings.height <= 600).toBe(true);
  const before = app.layout("role:button[测试频道24]");
  expect(before?.clipped).toBe(true);
  await app.scroll("id:sidebar-nav-scroll", 800);
  const after = app.layout("role:button[测试频道24]");
  expect(after?.clipped).toBe(false);
  expect(settings !== null && app.layout("role:button[设置]") !== null).toBe(true);
});
