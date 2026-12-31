import { expect, open, test } from "nsh/test";

const HOME_CACHE = {
  curated: {
    sections: [
      {
        id: "home-section",
        title: "缓存首页",
        layout: "row",
        list: "home-list",
        builtin: null,
        ranked: false,
        columns: null,
        text: null,
        media: [],
        music: [],
        collections: [],
        live: [],
        tiles: [],
        people: [],
        images: [],
        facts: [],
      },
    ],
    savedAt: Date.now(),
  },
};

const CATALOG_PAGE_CACHE = {
  "curated|page|": {
    page: {
      id: "page",
      template: "channel",
      title: "缓存频道",
      chips: [],
      sorts: [],
      actions: [],
      benefits: [],
      sections: [],
    },
    savedAt: Date.now(),
  },
};

test("settings clears content caches without touching watch history or favorites", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.tv-mode.v1": '"on"',
      "letv.home-cache.v1": JSON.stringify(HOME_CACHE),
      "letv.catalog-page-cache.v1": JSON.stringify(CATALOG_PAGE_CACHE),
      "letv.history.v1": JSON.stringify([
        {
          key: "demo:keep-history",
          pluginId: "curated",
          mediaId: "keep-history",
          title: "保留历史",
          progress: 30,
          duration: 100,
          updatedAt: Date.now() - 1000,
        },
      ]),
      "letv.favorites.v1": JSON.stringify([
        {
          media: { id: "keep-favorite", kind: "movie", title: "保留收藏" },
          addedAt: Date.now() - 1000,
          pluginId: "curated",
        },
      ]),
    },
    width: 1920,
    height: 1080,
  });
  await app.waitFor("LeTV");
  await app.press("role:button[设置] >> nth=0");
  await app.waitFor("设置");
  await app.press("关于");
  await app.waitFor("存储与缓存");
  expect(app.shows("清空缓存")).toBe(true);
  await app.press("清空缓存");
  await app.waitUntil(() => {
    const home = JSON.parse(app.storage()["letv.home-cache.v1"] ?? "{}") as Record<string, unknown>;
    const page = JSON.parse(app.storage()["letv.catalog-page-cache.v1"] ?? "{}") as Record<string, unknown>;
    return Object.keys(home).length === 0 && Object.keys(page).length === 0;
  });
  expect(JSON.parse(app.storage()["letv.history.v1"] ?? "[]").length).toBe(1);
  expect(JSON.parse(app.storage()["letv.history.v1"] ?? "[]")[0].title).toBe("保留历史");
  expect(JSON.parse(app.storage()["letv.favorites.v1"] ?? "[]").length).toBe(1);
  expect(JSON.parse(app.storage()["letv.favorites.v1"] ?? "[]")[0].media.title).toBe("保留收藏");
  expect(app.shows("缓存已清空")).toBe(true);
});
