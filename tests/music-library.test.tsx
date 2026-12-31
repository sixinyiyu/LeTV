import { expect, open, test } from "nsh/test";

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
  "    return { rawLrc: '[00:10.00]故事的小黄花' };",
  "  },",
  "};",
].join("\n");

function track(n: number, title: string, artist: string) {
  return {
    sourceId: "source-1",
    pluginId: "demo-music",
    sourceName: "演示音乐",
    item: {
      id: `track-${n}`,
      title,
      artist,
      album: "演示专辑",
      duration: 180 + n,
      artwork: null,
      extra: { cid: n },
    },
  };
}

const TRACKS = [
  track(1, "歌曲一", "歌手甲"),
  track(2, "歌曲二", "歌手乙"),
  track(3, "歌曲三", "歌手丙"),
  track(4, "歌曲四", "歌手丁"),
  track(5, "歌曲五", "歌手戊"),
  track(6, "歌曲六", "歌手己"),
];

const STORAGE = {
  "letv.plugins.v1": JSON.stringify({
    "demo-music": { source: PLUGIN_SOURCE, installedAt: 1 },
  }),
  "letv.music-sources.v1": JSON.stringify([
    { id: "source-1", pluginId: "demo-music", name: "演示音乐", config: {}, addedAt: 1 },
  ]),
  "letv.music-recent.v1": JSON.stringify(
    TRACKS.map((item, index) => ({ ...item, playedAt: Date.now() - index * 1000 })),
  ),
  "letv.music-playlists.v1": JSON.stringify([
    {
      id: "pl-commute",
      title: "通勤路上",
      description: "",
      color: { c1: "#26e27a", c2: "#0f766e" },
      tracks: [TRACKS[0], TRACKS[1]],
      createdAt: 1,
      updatedAt: 1,
    },
    {
      id: "pl-night",
      title: "夜晚放松",
      description: "",
      color: { c1: "#7b8cff", c2: "#352b8f" },
      tracks: [],
      createdAt: 2,
      updatedAt: 2,
    },
  ]),
};

const NETWORK = {
  "GET https://music.example.com/standard.mp3": { body: "" },
};

type PlaylistData = {
  id: string;
  title: string;
  color: { c1: string; c2: string };
  tracks: { sourceId: string; item: { id: string; title: string } }[];
};

function playlists(app: { storage: () => Record<string, string> }): PlaylistData[] {
  return JSON.parse(app.storage()["letv.music-playlists.v1"] ?? "[]") as PlaylistData[];
}

function recent(app: { storage: () => Record<string, string> }) {
  return JSON.parse(app.storage()["letv.music-recent.v1"] ?? "[]") as {
    sourceId: string;
    item: { id: string; title: string };
    playedAt: number;
  }[];
}

test("music home lists recent plays and playlists; recent rows can be deleted and cleared", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    network: NETWORK,
    storage: STORAGE,
    width: 1200,
    height: 1800,
  });
  await app.waitFor("首页");
  await app.press("role:tab[音乐]");
  await app.waitFor("最近播放");
  await app.waitFor("我的歌单");

  // The home preview is capped at the five most recent songs, newest first.
  expect(app.shows("歌曲一")).toBe(true);
  expect(app.shows("歌曲五")).toBe(true);
  expect(app.shows("歌曲六")).toBe(false);
  expect(app.shows("通勤路上")).toBe(true);
  expect(app.shows("夜晚放松")).toBe(true);

  // Plan A: artwork-less recent previews are compact cards instead of a large blank artwork slot.
  const recentCard = app.layout("role:button[播放「歌曲一」]");
  expect(recentCard?.width).toBe(214);
  expect(recentCard?.height ?? 999).toBeLessThan(100);
  expect(recentCard?.clipped).toBe(false);

  // "查看全部" shows the full list, including the sixth entry and the summary.
  await app.press("role:button[查看全部]");
  await app.waitFor("共 6 首 · 音乐首页展示最近 5 首");
  expect(app.shows("歌曲六")).toBe(true);
  const recentRow = app.layout("role:button[播放「歌曲一」]");
  expect(recentRow?.clipped).toBe(false);

  // Long-pressing a row opens the action sheet; deleting asks for confirmation first.
  app.onDialog((dialog) => {
    if (dialog.title === "删除播放记录？") return "删除";
    if (dialog.buttons.includes("删除播放记录")) return "删除播放记录";
    return null;
  });
  await app.longPress("role:button[播放「歌曲一」]");
  await app.waitUntil(() => recent(app).length === 5);
  await app.waitFor("已删除「歌曲一」的播放记录");
  expect(recent(app)[0].item.title).toBe("歌曲二");
  expect(app.dialogs().some((dialog) => dialog.sheet)).toBe(true);
  expect(app.dialogs().some((dialog) => dialog.title === "删除播放记录？")).toBe(true);

  // Clearing the whole history stays on the full-list page (now empty).
  app.onDialog((dialog) => (dialog.title === "清空最近播放？" ? "清空" : null));
  await app.press("role:button[清空]");
  await app.waitUntil(() => recent(app).length === 0);
  await app.waitFor("已清空最近播放");
  await app.waitFor("还没有最近播放");

  // Back returns to the home view; with no recent plays that section is omitted entirely.
  await app.press("role:button[返回音乐主页] >> nth=0");
  await app.waitFor("我的歌单");
  expect(app.shows("最近播放")).toBe(false);
  expect(app.shows("还没有最近播放")).toBe(false);
  expect(app.shows("通勤路上")).toBe(true);
});

test("playlists can be opened, reordered, trimmed, renamed, deleted and created", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    network: NETWORK,
    storage: STORAGE,
    width: 1200,
    height: 1800,
  });
  await app.waitFor("首页");
  await app.press("role:tab[音乐]");
  await app.waitFor("我的歌单");

  // Open a playlist and inspect its songs.
  await app.press("role:button[打开歌单「通勤路上」]");
  await app.waitFor("播放全部");
  expect(app.shows("歌曲一")).toBe(true);
  expect(app.shows("歌曲二")).toBe(true);

  // Move the first song down.
  app.onDialog((dialog) => (dialog.buttons.includes("下移") ? "下移" : null));
  await app.longPress("role:button[播放「歌曲一」]");
  await app.waitUntil(() => playlists(app)[0].tracks[0].item.id === "track-2");
  expect(playlists(app)[0].tracks.map((item) => item.item.id)).toEqual(["track-2", "track-1"]);

  // Remove a song from the playlist (the library entry stays).
  app.onDialog((dialog) => (dialog.buttons.includes("从歌单移除") ? "从歌单移除" : null));
  await app.longPress("role:button[播放「歌曲一」]");
  await app.waitUntil(() => playlists(app)[0].tracks.length === 1);
  await app.waitFor("已从歌单移除「歌曲一」");
  expect(playlists(app)[0].tracks[0].item.id).toBe("track-2");

  // Rename with the in-page sheet and pick a new cover color.
  await app.press("role:button[重命名]");
  await app.waitFor("封面配色");
  await app.clear("id:music-playlist-name-input");
  await app.type("id:music-playlist-name-input", "上班路上");
  await app.press("role:button[封面配色 3]");
  await app.press("role:button[保存]");
  await app.waitUntil(() => playlists(app)[0].title === "上班路上");
  await app.waitFor("已将歌单重命名为「上班路上」");
  expect(playlists(app)[0].color).toEqual({ c1: "#ffb35c", c2: "#a83b24" });
  await app.waitUntil(() => !app.shows("封面配色"));

  // Duplicate names are rejected by the sheet.
  await app.press("role:button[重命名]");
  await app.waitFor("封面配色");
  await app.clear("id:music-playlist-name-input");
  await app.type("id:music-playlist-name-input", "夜晚放松");
  await app.press("role:button[保存]");
  await app.waitFor("已经有「夜晚放松」这个歌单了");
  expect(playlists(app)[0].title).toBe("上班路上");
  await app.press("role:button[取消]");

  // Deleting a playlist asks for confirmation and returns to the music home.
  app.onDialog((dialog) => (dialog.title === "删除歌单「上班路上」？" ? "删除" : null));
  await app.press("role:button[删除歌单]");
  await app.waitUntil(() => playlists(app).length === 1);
  await app.waitFor("已删除歌单「上班路上」");
  await app.waitFor("我的歌单");
  expect(app.shows("夜晚放松")).toBe(true);
  expect(app.shows("通勤路上")).toBe(false);

  // Create a playlist through the sheet, choosing its cover color.
  await app.press("role:button[新建歌单] >> nth=0");
  await app.waitFor("封面配色");
  await app.type("id:music-playlist-name-input", "周末");
  await app.press("role:button[封面配色 3]");
  await app.press("role:button[创建]");
  await app.waitUntil(() => playlists(app).some((playlist) => playlist.title === "周末"));
  await app.waitFor("已创建歌单「周末」");
  await app.waitFor("歌单还是空的");
  const created = playlists(app).find((playlist) => playlist.title === "周末")!;
  expect(created.color).toEqual({ c1: "#ffb35c", c2: "#a83b24" });
  expect(created.tracks.length).toBe(0);

  // Back home lists the new playlist next to the existing one.
  await app.press("role:button[返回音乐主页] >> nth=0");
  await app.waitFor("我的歌单");
  expect(app.shows("周末")).toBe(true);
  expect(app.shows("夜晚放松")).toBe(true);
});

test("search results can be added to a playlist (deduped) and played", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    network: NETWORK,
    storage: STORAGE,
    width: 1200,
    height: 1800,
  });
  await app.waitFor("首页");
  await app.press("role:tab[音乐]");
  await app.waitFor("最近播放");

  await app.type("text:搜索歌曲、歌手或专辑", "晴天");
  await app.press("role:button[搜索] >> nth=0");
  await app.waitFor("晴天");
  expect(app.shows("长按歌曲或按菜单键可打开更多操作。")).toBe(true);

  // Long-press the result, choose 添加到歌单, then pick a playlist.
  app.onDialog((dialog) => (dialog.buttons.includes("添加到歌单") ? "添加到歌单" : null));
  await app.longPress("role:button[播放「晴天」]");
  await app.waitFor("添加到歌单");
  await app.waitFor("为「晴天」选择要加入的歌单");
  await app.press("role:button[添加到「夜晚放松」]");
  await app.waitUntil(() =>
    playlists(app)
      .find((playlist) => playlist.id === "pl-night")!
      .tracks.some((item) => item.item.title === "晴天"),
  );
  await app.waitFor("已把「晴天」加入「夜晚放松」");

  // Adding the same song again reports "already there" and does not duplicate it.
  app.onDialog((dialog) => (dialog.buttons.includes("添加到歌单") ? "添加到歌单" : null));
  await app.longPress("role:button[播放「晴天」]");
  await app.waitFor("为「晴天」选择要加入的歌单");
  await app.press("role:button[添加到「夜晚放松」]");
  await app.waitFor("「晴天」已经在「夜晚放松」里了");
  expect(playlists(app).find((playlist) => playlist.id === "pl-night")!.tracks.length).toBe(1);

  // Go home, open the playlist, play the song: playback records it in recent plays.
  await app.press("role:button[返回音乐主页] >> nth=0");
  await app.waitFor("我的歌单");
  await app.press("role:button[打开歌单「夜晚放松」]");
  await app.waitFor("播放全部");
  await app.press("role:button[播放「晴天」]");
  await app.waitFor("正在播放");
  await app.waitUntil(() => {
    const entries = recent(app);
    return entries.length >= 1 && entries[0].item.title === "晴天";
  });
});
