import { expect, open, test } from "nsh/test";

const CURATED_URL = "https://plugins.example.com/curated/movie.json";
const CURATED_DOCUMENT = {
  schema: "letv.curated/v1",
  name: "Le优选演示",
  channels: [
    {
      id: "home",
      title: "首页",
      subjects: [
        {
          id: "subject",
          title: "演示专题",
          type: "grid",
          columns: 4,
          widgets: [{ id: "widget", widgetType: "movie", itemIds: ["curated-one", "curated-two"] }],
        },
      ],
    },
  ],
  items: [
    { id: "curated-one", kind: "movie", title: "演示电影一", year: 2024 },
    { id: "curated-two", kind: "movie", title: "演示纪录片", year: 2024 },
  ],
};

const EXTRA_PLUGIN_SOURCE = [
  "// ==LeTVPlugin==",
  "// {",
  '//   "id": "demo-extra",',
  '//   "name": "演示扩展资源",',
  '//   "version": 1,',
  '//   "api": 2,',
  '//   "provides": ["catalog"]',
  "// }",
  "// ==/LeTVPlugin==",
  "export const catalog = {",
  "  home() { return []; },",
  "  channels() { return []; },",
  "  list() { return { items: [], hasMore: false }; },",
  "  detail(id) {",
  "    if (id === 'extra-1') return { id, kind: 'movie', title: '全局独有电影详情', year: 2024 };",
  "    return null;",
  "  },",
  "  search(keyword) {",
  "    if (keyword !== '演示') return { items: [], hasMore: false };",
  "    const items = [{ id: 'extra-duplicate', kind: 'movie', title: '演示电影一', year: 2024 }];",
  "    for (let i = 1; i <= 10; i += 1) {",
  "      items.push({ id: 'extra-' + i, kind: 'movie', title: '演示独有' + i, year: 2020 + i });",
  "    }",
  "    return { items, hasMore: false };",
  "  },",
  "};",
].join("\n");

test("global search aggregates catalogs with per-source limits, dedupe and source routing", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.tv-mode.v1": '"on"',
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url: CURATED_URL } }),
      "letv.plugins.v1": JSON.stringify({
        "demo-extra": { source: EXTRA_PLUGIN_SOURCE, installedAt: 1 },
      }),
    },
    network: { [`GET ${CURATED_URL}`]: { body: CURATED_DOCUMENT } },
    width: 1600,
    height: 1600,
  });
  await app.waitFor("演示电影一");
  await app.press("role:button[搜索] >> nth=0");
  await app.waitFor("输入关键词开始搜索");
  expect(app.shows("当前资源集")).toBe(true);
  expect(app.shows("全部资源")).toBe(true);

  await app.type("text:搜索影片、剧集、演员", "演示");
  await app.press("role:button[搜索] >> nth=1");
  await app.waitFor("演示纪录片");
  expect(app.shows("演示独有1")).toBe(false);

  await app.press("role:button[全部资源]");
  await app.waitFor("演示独有1");
  expect(app.shows("演示电影一")).toBe(true);
  expect(app.shows("Le优选 +1")).toBe(true);
  expect(app.shows("演示独有7")).toBe(true);
  expect(app.shows("演示独有8")).toBe(false);

  await app.press("演示独有1");
  await app.waitFor("全局独有电影详情");
});

function bulkPluginSource(index: number): string {
  return [
    "// ==LeTVPlugin==",
    "// {",
    `//   "id": "bulk-${index}",`,
    `//   "name": "海量资源${index}",`,
    '//   "version": 1,',
    '//   "api": 2,',
    '//   "provides": ["catalog"]',
    "// }",
    "// ==/LeTVPlugin==",
    "export const catalog = {",
    "  home() { return []; },",
    "  channels() { return []; },",
    "  list() { return { items: [], hasMore: false }; },",
    "  detail() { return null; },",
    "  search(keyword) {",
    "    if (keyword !== '海量') return { items: [], hasMore: false };",
    "    const items = [];",
    "    for (let i = 1; i <= 12; i += 1) {",
    `      items.push({ id: 'bulk-${index}-' + i, kind: 'movie', title: '海量结果${index}-' + i, year: 2020 + i });`,
    "    }",
    "    return { items, hasMore: false };",
    "  },",
    "};",
  ].join("\n");
}

test("global search caps the total number of returned results", async () => {
  const installed = Object.fromEntries(
    Array.from({ length: 10 }, (_, index) => [
      `bulk-${index}`,
      { source: bulkPluginSource(index), installedAt: 1 },
    ]),
  );
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.tv-mode.v1": '"on"',
      "letv.plugins.v1": JSON.stringify(installed),
    },
    width: 1600,
    height: 1600,
  });
  await app.waitFor("LeTV");
  await app.press("role:button[搜索] >> nth=0");
  await app.waitFor("全部资源");
  await app.press("role:button[全部资源]");
  await app.type("text:搜索影片、剧集、演员", "海量");
  await app.press("role:button[搜索] >> nth=1");
  await app.waitUntil(() => app.texts().some((text) => text.includes("已展示 60 条结果")));
  expect(app.texts().some((text) => text.includes("已展示 60 条结果"))).toBe(true);
});
