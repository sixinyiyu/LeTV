import { expect, open, test } from "nsh/test";

test("skeleton app renders the home shell", async () => {
  const app = await open("../App.tsx", { locale: "zh-CN" });
  await app.waitFor("首页");
  expect(app.count("role:tab")).toBe(4);
  expect(app.shows("直播")).toBe(true);
  expect(app.shows("音乐")).toBe(true);
  expect(app.shows("能力插件")).toBe(false);
});

test("music tab shows the add-music-source empty state", async () => {
  const app = await open("../App.tsx", { locale: "zh-CN" });
  await app.waitFor("首页");
  await app.press("role:tab[音乐]");
  await app.waitFor("还没有添加音乐源");
  expect(app.shows("音乐源设置")).toBe(true);
});

test("live tab shows the add-live-source empty state", async () => {
  const app = await open("../App.tsx", { locale: "zh-CN" });
  await app.waitFor("首页");
  await app.press("role:tab[直播]");
  await app.waitFor("暂无直播源");
  expect(app.shows("添加直播源")).toBe(true);
});

test("desktop window has a draggable title bar", async () => {
  const app = await open("../App.tsx", { locale: "zh-CN", platform: "windows", width: 1280, height: 800 });
  await app.waitFor("id:desktop-title-bar");
  expect(app.count("id:desktop-title-bar")).toBe(1);
  expect(app.shows("首页")).toBe(true);
});

test("TV mode shows the remote-friendly top navigation", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: { "letv.tv-mode.v1": '"on"' },
    width: 1920,
    height: 1080,
  });
  await app.waitFor("LeTV");
  expect(app.count("role:button[首页]")).toBe(1);
  expect(app.count("role:button[能力插件]")).toBe(0);
  await app.press("role:button[设置] >> nth=0");
  await app.waitFor("设置");
  await app.press("能力插件 >> nth=0");
  await app.waitFor("插件仓库");
  await app.press("返回");
  await app.waitFor("设置");
});

test("TV top navigation opens settings and the home/channels page", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: { "letv.tv-mode.v1": '"on"' },
    width: 1920,
    height: 1080,
  });
  await app.waitFor("LeTV");
  await app.press("role:button[设置] >> nth=0");
  await app.waitFor("设置");
  await app.press("资源集与频道 >> nth=0");
  await app.waitFor("频道管理");
  expect(app.shows("首页效果预览")).toBe(true);
});

test("TV top navigation opens search, history and sources pages", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: { "letv.tv-mode.v1": '"on"' },
    width: 1920,
    height: 1080,
  });
  await app.waitFor("LeTV");
  await app.press("role:button[搜索] >> nth=0");
  await app.waitFor("输入关键词开始搜索");
  await app.press("返回");
  await app.waitFor("LeTV");
  await app.press("role:button[观看历史] >> nth=0");
  await app.waitFor("还没有观看记录");
  await app.press("返回");
  await app.waitFor("LeTV");
  await app.press("role:button[设置] >> nth=0");
  await app.waitFor("设置");
  await app.press("影视源 >> nth=0");
  await app.waitFor("还没有影视源");
  expect(app.shows("添加影视源")).toBe(true);
});

test("TV top navigation opens the favorites page and lists saved media", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.tv-mode.v1": '"on"',
      "letv.favorites.v1": JSON.stringify([
        {
          media: { id: "movie-demo", kind: "movie", title: "收藏演示电影", year: 2026, rating: 8.5 },
          addedAt: 1,
          pluginId: "curated",
        },
      ]),
    },
    width: 1920,
    height: 1080,
  });
  await app.waitFor("LeTV");
  await app.press("role:button[收藏] >> nth=0");
  await app.waitFor("收藏演示电影");
  expect(app.shows("取消收藏收藏演示电影")).toBe(true);
  expect(app.shows("清空收藏")).toBe(true);
});

test("favorites page shows its empty state", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: { "letv.tv-mode.v1": '"on"' },
    width: 1920,
    height: 1080,
  });
  await app.waitFor("LeTV");
  await app.press("role:button[收藏] >> nth=0");
  await app.waitFor("还没有收藏");
});

test("a favorite whose media library was removed explains why it cannot open", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.tv-mode.v1": '"on"',
      "letv.favorites.v1": JSON.stringify([
        {
          media: { id: "movie-orphan", kind: "movie", title: "已失效收藏" },
          addedAt: 1,
          pluginId: "removed-catalog-plugin",
        },
      ]),
    },
    width: 1920,
    height: 1080,
  });
  app.onDialog((dialog) => dialog.buttons[0] ?? null);
  await app.waitFor("LeTV");
  await app.press("role:button[收藏] >> nth=0");
  await app.waitFor("已失效收藏");
  await app.press("已失效收藏");
  expect(app.dialogs().length).toBeGreaterThan(0);
  expect(app.dialogs()[0]).toMatchObject({ title: "这个收藏暂时打不开" });
});
