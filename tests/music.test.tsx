import { expect, open, test } from "nsh/test";

const INDEX_URL = "https://music.example.com/index.json";
const PLUGIN_URL = "https://music.example.com/demo-music.js";

const PLUGIN_SOURCE = [
  "// ==LeTVPlugin==",
  "// {",
  '//   "id": "demo-music",',
  '//   "name": "演示音乐",',
  '//   "version": 1,',
  '//   "api": 2,',
  '//   "provides": ["music"],',
  '//   "description": "最小演示音乐插件",',
  '//   "translations": {"en": {"name": "Demo Music"}}',
  "// }",
  "// ==/LeTVPlugin==",
  "export const music = {",
  "  search(keyword) {",
  "    if (!keyword) return { items: [], hasMore: false };",
  "    return { items: [{",
  "      id: 'track-1',",
  "      title: '晴天',",
  "      artist: '周杰伦',",
  "      album: '叶惠美',",
  "      duration: 269,",
  "      artwork: 'https://music.example.com/cover.jpg',",
  "      extra: { cid: 1 },",
  "    }], hasMore: false };",
  "  },",
  "  getMediaSource(item, quality) {",
  "    return { url: 'https://music.example.com/' + quality + '.mp3', headers: {} };",
  "  },",
  "  getLyric() {",
  "    return { rawLrc: '[00:10.00]故事的小黄花\\n[00:12.00]从出生那年就飘着' };",
  "  },",
  "};",
].join("\n");

const NETWORK = {
  [`GET ${INDEX_URL}`]: {
    body: {
      tvPluginIndex: 2,
      name: "演示音乐仓库",
      plugins: [
        {
          url: "demo-music.js",
          name: "演示音乐",
          description: "最小演示音乐插件",
          provides: ["music"],
        },
      ],
    },
  },
  [`GET ${PLUGIN_URL}`]: { body: PLUGIN_SOURCE },
};

test("a music plugin can be installed, added as a source and played with lyrics", async () => {
  const app = await open("../App.tsx", { locale: "zh-CN", clock: {}, network: NETWORK, width: 1200, height: 1800 });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.press("能力插件");
  await app.waitFor("插件仓库");

  await app.type("text:插件仓库地址（index.json）", INDEX_URL);
  await app.press("添加仓库");
  await app.waitFor("演示音乐仓库");
  app.onDialog((dialog) => dialog.buttons[dialog.buttons.length - 1] ?? null);
  await app.press("下载并添加");
  await app.waitFor("已安装");

  await app.press("role:tab[音乐]");
  await app.waitFor("还没有添加音乐源");
  await app.press("role:button[音乐源设置] >> nth=0");
  await app.waitFor("已配置 0 个音乐源");
  await app.press("role:button[演示音乐]");
  await app.press("解析 / 导入");
  await app.waitFor("连接成功：搜索“周杰伦”返回 1 首歌曲");
  await app.press("保存");
  await app.waitFor("已添加音乐源「演示音乐」");
  await app.press("role:button[打开音乐] >> nth=0");

  await app.waitFor("我的歌单");
  await app.type("text:搜索歌曲、歌手或专辑", "晴天");
  await app.press("role:button[搜索] >> nth=0");
  await app.waitFor("晴天");
  await app.press("role:button[播放「晴天」]");

  await app.waitFor("正在播放");
  await app.waitFor("故事的小黄花");
  await app.waitUntil(() => {
    const native = app.nativeProps("id:music-player-native");
    const media = (native?.props as { media?: { url?: string } } | undefined)?.media;
    return media?.url === "https://music.example.com/standard.mp3";
  });
  // While the native player has not reported load yet, transport controls stay disabled.
  expect(app.enabled("role:button[暂停]")).toBe(false);
  await app.nativeEvent("id:music-player-native", "load", {});
  await app.waitUntil(() => app.enabled("role:button[暂停]"));
  await app.nativeEvent("id:music-player-native", "progress", { currentTime: 10, duration: 269 });
  await app.wait(600);
  expect(app.layout("text:故事的小黄花")?.clipped).toBe(false);
  expect(app.shows("标准")).toBe(false);
  const seeks = () =>
    (app.nativeCommands("id:music-player-native") ?? []).filter((command) => command.name === "seek").length;
  const seeksBeforeLyricTap = seeks();
  await app.press("text:故事的小黄花");
  await app.wait(50);
  expect(seeks()).toBe(seeksBeforeLyricTap);
  // Tapping lyrics only toggles the controls; it never seeks back to the tapped line.
  await app.press("role:button[显示或隐藏播放控制]");
  await app.waitFor("正在播放");
  expect(app.shows("顺序播放")).toBe(false);
  expect(app.shows("演示音乐")).toBe(false);
  await app.waitUntil(() => {
    const native = app.nativeProps("id:music-player-native");
    const session = (native?.props as { session?: { title?: string; subtitle?: string } } | undefined)?.session;
    return session?.title === "晴天" && session?.subtitle === "周杰伦 · 叶惠美";
  });

  // Media-session actions from the notification / lock screen drive the same player state.
  await app.nativeEvent("id:music-player-native", "media", { action: "pause" });
  await app.waitUntil(() => app.enabled("role:button[播放]"));
  await app.nativeEvent("id:music-player-native", "media", { action: "play" });
  await app.waitUntil(() => app.enabled("role:button[暂停]"));

  // Playing music hides the header and controls after 3s, like the video player; tapping the backdrop reveals them.
  await app.wait(3100);
  expect(app.shows("正在播放")).toBe(false);
  expect(app.shows("标准")).toBe(false);
  await app.press("role:button[显示或隐藏播放控制]");
  await app.waitFor("正在播放");
  expect(app.shows("标准")).toBe(false);
  expect(app.shows("播放设置")).toBe(true);

  // The player theme opens a two-card chooser, applies the pick, and keeps playing.
  expect(app.shows("播放器主题：极夜暖金")).toBe(true);
  await app.press("role:button[播放器主题：极夜暖金]");
  await app.waitFor("深蓝黑底色，暖金色光晕与控件");
  expect(app.shows("纯黑背景，白色歌词与绿色控件")).toBe(true);
  await app.press("role:button[静谧深黑]");
  await app.waitFor("播放器主题：静谧深黑");
  expect(app.shows("故事的小黄花")).toBe(true);
  expect(app.shows("标准")).toBe(false);
  await app.press("role:button[播放器主题：静谧深黑]");
  await app.waitFor("纯黑背景，白色歌词与绿色控件");
  await app.press("role:button[极夜暖金]");
  await app.waitFor("播放器主题：极夜暖金");

  // The phone layout keeps playback controls compact: no fullscreen entry and no ±10s buttons.
  expect(app.shows("全屏")).toBe(false);
  expect(app.shows("播放列表")).toBe(true);
  expect(app.shows("−10秒")).toBe(false);
  expect(app.shows("+10秒")).toBe(false);

  await app.press("role:button[播放设置]");
  await app.waitFor("音质");
  expect(app.shows("标准")).toBe(true);
  expect(app.shows("顺序播放")).toBe(true);
  await app.press("role:button[高品质]");
  await app.waitUntil(() => app.storage()["letv.music-quality.v1"] === '"high"');
  await app.waitUntil(() => {
    const native = app.nativeProps("id:music-player-native");
    const media = (native?.props as { media?: { url?: string } } | undefined)?.media;
    return media?.url === "https://music.example.com/high.mp3";
  });
  await app.nativeEvent("id:music-player-native", "load", {});
  await app.waitUntil(() => app.enabled("role:button[暂停]"));

  await app.press("role:button[单曲循环]");
  await app.press("role:button[随机播放]");
  await app.waitUntil(() => app.storage()["letv.music-playback-mode.v1"] === '"shuffle"');
  await app.press("role:button[关闭] >> nth=0");
  await app.waitUntil(() => !app.shows("音质"));

  await app.press("role:button[播放列表]");
  await app.waitFor("1 首");
  expect(app.shows("晴天")).toBe(true);

  // Leaving the player page keeps the global native player alive and shows the mini player.
  await app.press("role:button[关闭] >> nth=0");
  await app.waitUntil(() => app.count("role:button[关闭]") === 0);
  await app.press("role:button[返回]");
  await app.waitUntil(() => {
    const native = app.nativeProps("id:music-player-native");
    const media = (native?.props as { media?: { url?: string } } | undefined)?.media;
    return media?.url === "https://music.example.com/high.mp3";
  });

  // The mini player opens the full immersive player again without restarting playback.
  await app.press("role:button[打开音乐播放器：晴天]");
  await app.waitFor("正在播放");
  expect(app.enabled("role:button[暂停]")).toBe(true);
});

test("phone music source cards hide plugin ids and keep row actions together", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    width: 360,
    height: 800,
    storage: {
      "letv.music-sources.v1": JSON.stringify([
        { id: "music-udio-1", pluginId: "music-udio", name: "Udio 音乐", config: {}, addedAt: 1 },
      ]),
    },
  });
  await app.waitFor("首页");
  await app.press("role:tab[音乐]");
  await app.press("role:button[音乐源设置] >> nth=0");
  await app.waitFor("已配置 1 个音乐源");

  expect(app.shows("music-udio")).toBe(false);
  const refresh = app.layout("role:button[测试]");
  const remove = app.layout("role:button[删除]");
  expect(refresh).not.toBeNull();
  expect(remove).not.toBeNull();
  if (refresh && remove) {
    expect(remove.y).toBe(refresh.y);
    expect(remove.x).toBeGreaterThan(refresh.x);
    expect(remove.x + remove.width).toBeLessThanOrEqual(360 - 16 + 1);
  }
  // Only the page header keeps the shortcut; the card no longer repeats it beside refresh/delete.
  expect(app.count("role:button[打开音乐]")).toBe(1);
});
