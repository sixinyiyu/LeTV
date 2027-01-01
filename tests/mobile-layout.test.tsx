import { expect, open, test } from "nsh/test";

const PLUGIN_SOURCE = [
  "// ==LeTVPlugin==",
  "// {",
  '//   "id": "demo-mobile",',
  '//   "name": "移动演示",',
  '//   "version": 1,',
  '//   "api": 2,',
  '//   "provides": ["catalog"]',
  "// }",
  "// ==/LeTVPlugin==",
  "export const catalog = {",
  "  home() { return []; },",
  "  channels() { return [{ id: 'tv', title: '电视剧', icon: 'tv', order: 10, list: 'tv_hot' }, { id: 'broken', title: '空频道', icon: 'tv', order: 20 }]; },",
  "  list() {",
  "    const items = Array.from({ length: 9 }, (_, index) => ({",
  "      id: 'tv-' + (index + 1),",
  "      kind: 'tv',",
  "      title: '测试剧集 ' + (index + 1),",
  "    }));",
  "    return { items, hasMore: false };",
  "  },",
  "  detail(id) {",
  "    return {",
  "      id,",
  "      kind: 'tv',",
  "      title: '测试剧集 1',",
  "      backdrops: [", 
  "        'https://img.example.com/still-1.jpg',",
  "        'https://img.example.com/still-2.jpg',",
  "        'https://img.example.com/still-3.jpg',",
  "      ],",
  "    };",
  "  },",
  "  search() { return { items: [], hasMore: false }; },",
  "  page() { return null; },",
  "};",
].join("\n");

const STORAGE = {
  "letv.plugins.v1": JSON.stringify({
    "demo-mobile": { source: PLUGIN_SOURCE, installedAt: 1 },
  }),
  "letv.plugin-home-catalog.v1": '"demo-mobile"',
};

function phoneApp(overrides?: {
  width?: number;
  height?: number;
  safeArea?: { top?: number; bottom?: number };
  fontScale?: number;
  storage?: Record<string, string>;
}) {
  return open("../App.tsx", {
    locale: "zh-CN",
    storage: { ...STORAGE, ...(overrides?.storage ?? {}) },
    width: overrides?.width ?? 360,
    height: overrides?.height ?? 800,
    safeArea: overrides?.safeArea,
    fontScale: overrides?.fontScale,
  });
}

test("phone channel page centers its title with a back arrow and lays posters out in three columns", async () => {
  const app = await phoneApp();
  await app.waitFor("首页");
  await app.waitFor("电视剧");
  await app.press("电视剧");
  await app.waitFor("测试剧集 1");

  const title = app.layout("text:电视剧");
  expect(title).not.toBeNull();
  if (title) {
    expect(Math.abs(title.x + title.width / 2 - 180)).toBeLessThan(4);
  }

  const first = app.layout("role:button[测试剧集 1]");
  const second = app.layout("role:button[测试剧集 2]");
  const third = app.layout("role:button[测试剧集 3]");
  const fourth = app.layout("role:button[测试剧集 4]");
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  expect(third).not.toBeNull();
  expect(fourth).not.toBeNull();
  if (first && second && third && fourth) {
    expect(second.y).toBe(first.y);
    expect(third.y).toBe(first.y);
    expect(fourth.y).toBeGreaterThan(first.y);
    const gap = second.x - (first.x + first.width);
    expect(gap).toBeGreaterThanOrEqual(8);
    expect(gap).toBeLessThanOrEqual(16);
    expect(third.x - (second.x + second.width)).toBeLessThanOrEqual(16);
  }

  await app.press("返回");
  await app.waitFor("首页");

  await app.press("电视剧");
  await app.waitFor("测试剧集 1");
  await app.back();
  await app.waitFor("首页");
});

test("phone detail stills fill two columns instead of a single half-width column", async () => {
  const app = await phoneApp();
  await app.waitFor("首页");
  await app.waitFor("电视剧");
  await app.press("电视剧");
  await app.waitFor("测试剧集 1");
  await app.press("测试剧集 1");
  await app.waitFor("剧照");

  const first = app.layout("id:detail-still-0");
  const second = app.layout("id:detail-still-1");
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  if (first && second) {
    expect(second.y).toBe(first.y);
    expect(first.width).toBeGreaterThan(140);
    expect(second.x - (first.x + first.width)).toBeLessThanOrEqual(16);
    expect(second.x + second.width).toBeLessThanOrEqual(360 - 16 + 1);
  }

  const play = app.layout("role:button[立即播放]");
  const favorite = app.layout("role:button[收藏]");
  const episodes = app.layout("role:button[选集]");
  expect(play).not.toBeNull();
  expect(favorite).not.toBeNull();
  expect(episodes).not.toBeNull();
  if (play && favorite && episodes) {
    expect(favorite.y).toBe(play.y);
    expect(episodes.y).toBe(play.y);
    expect(play.height).toBeLessThanOrEqual(40);
    expect(episodes.x + episodes.width).toBeLessThanOrEqual(360 - 16 + 1);
  }
});

test("phone language choices stay on one row with a larger system font scale", async () => {
  const app = await phoneApp({ width: 360, height: 800, fontScale: 1.15 });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("语言");

  const system = app.layout("role:button[跟随系统]");
  const chinese = app.layout("role:button[简体中文]");
  const english = app.layout("role:button[English]");
  expect(system).not.toBeNull();
  expect(chinese).not.toBeNull();
  expect(english).not.toBeNull();
  if (system && chinese && english) {
    expect(chinese.y).toBe(system.y);
    expect(english.y).toBe(system.y);
    expect(chinese.x).toBeGreaterThan(system.x);
    expect(english.x).toBeGreaterThan(chinese.x);
    expect(english.x + english.width).toBeLessThanOrEqual(360 - 16 + 1);
  }
});

test("phone system back unwinds settings sections and root tabs instead of exiting", async () => {
  const app = await phoneApp();
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.scroll("能力插件", 1200);
  await app.press("能力插件");
  await app.waitFor("插件仓库");

  await app.back();
  await app.waitFor("磁力播放缓存");

  await app.back();
  await app.waitFor("首页");
});

test("phone back follows the actual path through channels, settings and favorites", async () => {
  const app = await phoneApp();
  await app.waitFor("首页");
  await app.press("空频道");
  await app.waitFor("当前资源集暂不支持该频道");

  // Opening plugins from an unsupported channel must return to that channel, not to Settings/home.
  await app.press("role:button[能力插件]");
  await app.waitFor("插件仓库");
  await app.back();
  await app.waitFor("当前资源集暂不支持该频道");
  await app.back();
  await app.waitFor("首页");

  // Settings -> Favorites -> back returns to Settings.
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.scroll("收藏", 1200);
  await app.press("收藏");
  await app.waitFor("还没有收藏");
  await app.back();
  await app.waitFor("磁力播放缓存");
  await app.back();
  await app.waitFor("首页");

  // Music -> Music sources -> back returns to Music.
  await app.press("role:tab[音乐]");
  await app.waitFor("还没有添加音乐源");
  await app.press("role:button[音乐源设置] >> nth=0");
  await app.waitFor("已配置 0 个音乐源");
  await app.back();
  await app.waitFor("还没有添加音乐源");
});

test("phone scroll content clears the floating tab bar by the bottom safe area", async () => {
  const app = await phoneApp({ width: 360, height: 640, safeArea: { top: 24, bottom: 24 } });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("磁力播放缓存");
  await app.scroll("磁力播放缓存", 2000);
  const settingsDock = app.layout("id:bottom-tab-track");
  const magnetClear = app.layout("role:button[清空磁力缓存]");
  expect(settingsDock).not.toBeNull();
  expect(magnetClear).not.toBeNull();
  if (settingsDock && magnetClear) {
    expect(magnetClear.y + magnetClear.height).toBeLessThanOrEqual(settingsDock.y + 0.5);
  }

  await app.press("能力插件");
  await app.waitFor("插件仓库");
  await app.scroll("插件仓库", 2000);
  const pluginsDock = app.layout("id:bottom-tab-track");
  const addRepository = app.layout("role:button[添加仓库]");
  expect(pluginsDock).not.toBeNull();
  expect(addRepository).not.toBeNull();
  if (pluginsDock && addRepository) {
    expect(addRepository.y + addRepository.height).toBeLessThanOrEqual(pluginsDock.y + 0.5);
  }
});

test("phone settings returns to the remembered scroll position after visiting a section", async () => {
  const app = await phoneApp();
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.scroll("能力插件", 1200);
  const before = app.layout("role:button[能力插件]");
  expect(before).not.toBeNull();
  await app.press("能力插件");
  await app.waitFor("插件仓库");
  await app.back();
  await app.waitFor("能力插件");
  const after = app.layout("role:button[能力插件]");
  expect(after).not.toBeNull();
  if (before && after) {
    expect(Math.abs(after.y - before.y)).toBeLessThan(40);
  }
});

test("phone TVBox topic cards give the title room and put actions on their own row", async () => {
  const topic = {
    id: "topic-long",
    name: "一个名字很长的电视直播专题",
    configUrl: "https://tvbox.example.com/m.json",
    importedAt: 1,
    hasLive: false,
    sourceIds: [],
    lives: [],
  };
  const app = await phoneApp({
    storage: { "letv.tvbox-topics.v1": JSON.stringify([topic]) },
  });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.press("影视源");
  await app.waitFor("导入 TVBox 配置");

  const name = app.layout("text:一个名字很长的电视直播专题");
  const open = app.layout("role:button[打开专题]");
  const remove = app.layout("role:button[删除]");
  expect(name).not.toBeNull();
  expect(open).not.toBeNull();
  expect(remove).not.toBeNull();
  if (name && open && remove) {
    expect(name.width).toBeGreaterThan(180);
    expect(open.y).toBe(remove.y);
    expect(open.y).toBeGreaterThan(name.y + name.height - 1);
    expect(remove.x + remove.width).toBeLessThanOrEqual(360 - 16 + 1);
  }
});

test("phone live source cards hide the plugin name and keep actions on one row", async () => {
  const app = await phoneApp({
    storage: {
      "letv.live-sources.v1": JSON.stringify([
        {
          id: "live-demo",
          pluginId: "live_m3u",
          name: "演示直播",
          config: { url: "https://live.example.com/tv.m3u" },
          addedAt: 1,
        },
      ]),
    },
  });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.press("直播源");
  await app.waitFor("已配置 1 个直播源");

  expect(app.texts().filter((text) => text === "直播源（M3U / IPTV）").length).toBe(1);
  const refresh = app.layout("role:button[刷新]");
  const remove = app.layout("role:button[删除]");
  expect(refresh).not.toBeNull();
  expect(remove).not.toBeNull();
  if (refresh && remove) {
    expect(remove.y).toBe(refresh.y);
    expect(remove.x).toBeGreaterThan(refresh.x);
    expect(remove.x + remove.width).toBeLessThanOrEqual(360 - 16 + 1);
  }
});
