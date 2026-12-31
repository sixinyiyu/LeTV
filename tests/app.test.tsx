import { expect, open, test } from "nsh/test";

test("skeleton app renders the home shell", async () => {
  const app = await open("../App.tsx", { locale: "zh-CN" });
  await app.waitFor("首页");
  expect(app.count("role:tab")).toBe(4);
  expect(app.shows("直播")).toBe(true);
  expect(app.shows("音乐")).toBe(true);
  expect(app.shows("能力插件")).toBe(false);
});

test("the mobile launch cover fades out once the first screen is drawn", async () => {
  const app = await open("../App.tsx", { locale: "zh-CN" });
  await app.waitFor("首页");
  await app.waitUntil(() => !app.shows("id:launch-cover"));
  expect(app.shows("id:launch-cover")).toBe(false);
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
          addedAt: 2,
          pluginId: "curated",
        },
        {
          media: { id: "movie-demo-2", kind: "movie", title: "收藏演示电影二", year: 2025, rating: 8.1 },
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

  // Plan B: wide screens use two compact cards per row while keeping the per-card remove action.
  const first = app.layout("role:button[收藏演示电影]");
  const second = app.layout("role:button[收藏演示电影二]");
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  if (first && second) {
    expect(second.y).toBe(first.y);
    expect(second.x).toBeGreaterThan(first.x + first.width);
    expect(first.height).toBeLessThan(140);
  }
});

test("TV history uses a multi-column 16:9 card grid", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.tv-mode.v1": '"on"',
      "letv.history.v1": JSON.stringify([
        {
          key: "demo:history-1",
          pluginId: "curated",
          mediaId: "history-1",
          title: "历史演示一",
          poster: null,
          backdrop: null,
          episodeName: "第 1 集",
          progress: 120,
          duration: 2400,
          updatedAt: Date.now() - 1000,
        },
        {
          key: "demo:history-2",
          pluginId: "curated",
          mediaId: "history-2",
          title: "历史演示二",
          poster: null,
          backdrop: null,
          episodeName: "第 2 集",
          progress: 600,
          duration: 2400,
          updatedAt: Date.now() - 2000,
        },
      ]),
    },
    width: 1920,
    height: 1080,
  });
  await app.waitFor("LeTV");
  await app.press("role:button[观看历史] >> nth=0");
  await app.waitFor("历史演示一");
  const first = app.layout("role:button[历史演示一]");
  const second = app.layout("role:button[历史演示二]");
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  if (first && second) {
    expect(second.y).toBe(first.y);
    expect(second.x).toBeGreaterThan(first.x + first.width);
    expect(first.width).toBeLessThan(400);
    expect(first.height).toBeLessThan(220);
  }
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

test("expired watch history and recent plays are cleaned from storage on startup", async () => {
  const now = Date.now();
  const old = now - 100 * 24 * 60 * 60 * 1000;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.history.v1": JSON.stringify([
        {
          key: "demo:old-history",
          pluginId: "curated",
          mediaId: "old-history",
          title: "过期历史",
          progress: 10,
          duration: 100,
          updatedAt: old,
        },
        {
          key: "demo:fresh-history",
          pluginId: "curated",
          mediaId: "fresh-history",
          title: "有效历史",
          progress: 20,
          duration: 100,
          updatedAt: now - 1000,
        },
      ]),
      "letv.music-recent.v1": JSON.stringify([
        {
          sourceId: "source-1",
          pluginId: "demo-music",
          sourceName: "演示音乐",
          item: { id: "old-track", title: "过期歌曲" },
          playedAt: old,
        },
        {
          sourceId: "source-1",
          pluginId: "demo-music",
          sourceName: "演示音乐",
          item: { id: "fresh-track", title: "有效歌曲" },
          playedAt: now - 1000,
        },
      ]),
    },
    width: 1200,
    height: 1200,
  });
  await app.waitFor("首页");
  await app.waitUntil(() => {
    const history = JSON.parse(app.storage()["letv.history.v1"] ?? "[]") as { key?: string }[];
    const recent = JSON.parse(app.storage()["letv.music-recent.v1"] ?? "[]") as { item?: { id?: string } }[];
    return history.length === 1 && recent.length === 1;
  });
  const history = JSON.parse(app.storage()["letv.history.v1"] ?? "[]") as { key?: string }[];
  const recent = JSON.parse(app.storage()["letv.music-recent.v1"] ?? "[]") as { item?: { id?: string } }[];
  expect(history[0]?.key).toBe("demo:fresh-history");
  expect(recent[0]?.item?.id).toBe("fresh-track");
});
