import { expect, open, test } from "nsh/test";

const CURATED_URL = "https://plugins.example.com/curated/movie.json";

const STORAGE = {
  "letv.plugin-home-catalog.v1": '"curated"',
  "letv.plugin-configs.v1": JSON.stringify({ curated: { url: CURATED_URL } }),
};

const DOCUMENT = {
  schema: "letv.curated/v1",
  name: "Le优选演示",
  channels: [
    {
      id: "home",
      title: "首页",
      subjects: [
        {
          id: "nostalgic-collections",
          title: "怀旧经典-合集",
          type: "collections",
          widgets: [
            {
              id: "collections-widget",
              widgetType: "collections",
              collections: [
                { id: "dajuezhan", title: "大决战系列", kind: "movie", itemIds: ["movie-one", "movie-two"] },
                { id: "fir", title: "F.I.R（飞儿乐团）", kind: "music", itemIds: ["music-one", "music-two"] },
              ],
            },
          ],
        },
      ],
    },
  ],
  items: [
    {
      id: "movie-one",
      kind: "movie",
      title: "大决战之辽沈战役",
      year: 1991,
      rating: 9.3,
      poster: "https://img.example.com/one.jpg",
      genres: ["剧情", "历史", "战争"],
      runtime: "222分钟",
      overview: "辽沈战役简介",
    },
    {
      id: "movie-two",
      kind: "movie",
      title: "大决战之淮海战役",
      year: 1991,
      rating: 9.1,
      poster: "https://img.example.com/two.jpg",
      genres: ["剧情", "历史", "战争"],
      runtime: "219分钟",
      overview: "淮海战役简介",
    },
    {
      id: "music-one",
      kind: "music",
      title: "我们的爱",
      artist: "F.I.R.",
      album: "飞儿乐团",
      duration: "04:47",
      artwork: "https://img.example.com/fir.jpg",
      url: "https://music.example.com/our-love.mp3",
    },
    {
      id: "music-two",
      kind: "music",
      title: "Lydia",
      artist: "F.I.R.",
      album: "飞儿乐团",
      duration: "03:59",
      artwork: "https://img.example.com/fir.jpg",
      url: "https://music.example.com/lydia.mp3",
    },
  ],
};

const NETWORK = { [`GET ${CURATED_URL}`]: { body: DOCUMENT } };

test("collection detail shows the title once and keeps only a compact metadata line", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: STORAGE,
    network: NETWORK,
    width: 1200,
    height: 1600,
  });
  await app.waitFor("怀旧经典-合集");
  await app.press("大决战系列");
  await app.waitFor("影片列表");
  // The Page header carries the title; the content starts with the compact count/type line.
  expect(app.count("大决战系列")).toBe(1);
  expect(app.shows("2 部影片 · 历史 / 战争")).toBe(true);
  expect(app.shows("点击影片查看详情并播放")).toBe(false);

  await app.press("role:button[返回]");
  await app.waitFor("怀旧经典-合集");
  await app.press("F.I.R（飞儿乐团）");
  await app.waitFor("歌曲列表");
  expect(app.count("F.I.R（飞儿乐团）")).toBe(1);
  expect(app.shows("2 首歌曲 · 我们的爱 / Lydia")).toBe(true);
  expect(app.shows("点击任意歌曲即可播放")).toBe(false);
});

test("a visited collection page stays usable from cache when the catalog refresh fails", async () => {
  const first = await open("../App.tsx", {
    locale: "zh-CN",
    storage: STORAGE,
    network: NETWORK,
    width: 1200,
    height: 1600,
  });
  await first.waitFor("怀旧经典-合集");
  await first.press("大决战系列");
  await first.waitFor("影片列表");
  const cached = first.storage();
  expect(cached["letv.catalog-page-cache.v1"]).toBeTruthy();

  // Second launch: the curated URL is unreachable, but the home cache and the visited collection
  // page cache still render their content instead of showing a catalog timeout.
  const offline = await open("../App.tsx", {
    locale: "zh-CN",
    storage: cached,
    network: {},
    width: 1200,
    height: 1600,
  });
  await offline.waitFor("怀旧经典-合集");
  await offline.press("大决战系列");
  await offline.waitFor("影片列表");
  expect(offline.shows("大决战之辽沈战役")).toBe(true);
  expect(offline.shows("9.3")).toBe(true);
  expect(offline.shows("加载失败")).toBe(false);
});

function scrollDocument() {
  const subjects = [];
  const items = [];
  for (let group = 1; group <= 5; group += 1) {
    const itemIds = [];
    for (let index = 1; index <= 4; index += 1) {
      const id = `m-${group}-${index}`;
      itemIds.push(id);
      items.push({
        id,
        kind: "movie",
        title: `滚动影片 ${group}-${index}`,
        year: 2020 + group,
        poster: `https://img.example.com/${id}.jpg`,
      });
    }
    subjects.push({
      id: `subject-${group}`,
      title: `滚动专题 ${group}`,
      type: "grid",
      columns: 4,
      widgets: [{ id: `widget-${group}`, widgetType: "movie", itemIds }],
    });
  }
  items.push({
    id: "collection-movie",
    kind: "movie",
    title: "底部合集影片",
    year: 2024,
    poster: "https://img.example.com/collection.jpg",
  });
  subjects.push({
    id: "bottom-collections",
    title: "底部合集",
    type: "collections",
    widgets: [
      {
        id: "bottom-collections-widget",
        widgetType: "collections",
        collections: [{ id: "bottom", title: "底部合集卡片", kind: "movie", itemIds: ["collection-movie"] }],
      },
    ],
  });
  return {
    schema: "letv.curated/v1",
    name: "Le优选滚动演示",
    channels: [{ id: "home", title: "首页", subjects }],
    items,
  };
}

test("returning from a collection detail restores the home scroll offset", async () => {
  const url = `${CURATED_URL}?scroll=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url } }),
    },
    network: { [`GET ${url}`]: { body: scrollDocument() } },
    width: 1200,
    height: 900,
  });
  await app.waitFor("滚动专题 1");
  await app.scroll("id:home-list", 1500);
  await app.waitFor("底部合集卡片");
  const scrolledY = app.layout("text:滚动专题 1")?.y ?? 0;
  expect(scrolledY).toBeLessThan(0);

  await app.press("底部合集卡片");
  await app.waitFor("影片列表");
  await app.press("role:button[返回]");
  await app.waitFor("底部合集卡片");
  expect(app.shows("底部合集卡片")).toBe(true);
  expect(app.layout("text:滚动专题 1")?.y).toBe(scrolledY);
});
