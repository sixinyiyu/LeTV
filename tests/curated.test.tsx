import { expect, open, test } from "nsh/test";

const CURATED_URL = "https://plugins.example.com/curated/movie.json";

const DOCUMENT = {
  schema: "letv.curated/v1",
  name: "Le优选演示",
  channels: [
    {
      id: "channel-one",
      title: "演示频道一",
      subjects: [
        {
          id: "subject-one",
          title: "演示专题一",
          type: "grid",
          columns: 4,
          widgets: [{ id: "widget-one", widgetType: "movie", itemIds: ["movie-one"] }],
        },
      ],
    },
    {
      id: "channel-two",
      title: "演示频道二",
      subjects: [
        {
          id: "subject-two",
          title: "演示专题二",
          type: "grid",
          columns: 4,
          widgets: [{ id: "widget-two", widgetType: "movie", itemIds: ["movie-two"] }],
        },
      ],
    },
  ],
  items: [
    { id: "movie-one", kind: "movie", title: "演示电影一", year: 2024 },
    { id: "movie-two", kind: "movie", title: "演示电影二", year: 2025 },
  ],
};

test("Le优选 home falls back to the first visible channel when no reserved home channel is defined", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url: CURATED_URL } }),
    },
    network: { [`GET ${CURATED_URL}`]: { body: DOCUMENT } },
    width: 1200,
    height: 1600,
  });
  await app.waitFor("首页");
  await app.waitFor("演示专题一");
  expect(app.shows("演示专题二")).toBe(false);
  expect(app.shows("演示电影一")).toBe(true);
  expect(app.shows("演示电影二")).toBe(false);

  await app.press("演示频道二");
  await app.waitFor("演示专题二");
  expect(app.shows("演示专题一")).toBe(false);
  expect(app.shows("演示电影二")).toBe(true);
});

test("Le优选 renders a music subject and plays a track through the audio player", async () => {
  const document = {
    schema: "letv.curated/v1",
    name: "Le优选演示",
    channels: [
      {
        id: "home",
        title: "首页",
        subjects: [
          {
            id: "classic-music",
            title: "欧美经典音乐",
            type: "grid",
            columns: 4,
            widgets: [
              { id: "music-widget", widgetType: "music", itemIds: ["music-one", "music-two"] },
            ],
          },
        ],
      },
    ],
    items: [
      {
        id: "music-one",
        kind: "music",
        title: "Dancing Queen",
        artist: "ABBA",
        album: "Arrival",
        duration: "03:51",
        artwork: "https://img.example.com/arrival.jpg",
        url: "https://music.example.com/dancing-queen.mp3",
      },
      {
        id: "music-two",
        kind: "music",
        title: "Hotel California",
        artist: "Eagles",
        album: "Hotel California",
        url: "https://music.example.com/hotel-california.mp3",
      },
      { id: "movie-one", kind: "movie", title: "不应出现在音乐专题" },
    ],
  };
  const musicUrl = `${CURATED_URL}?music=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url: musicUrl } }),
    },
    network: { [`GET ${musicUrl}`]: { body: document } },
    width: 1200,
    height: 1600,
  });
  await app.waitFor("欧美经典音乐");
  expect(app.shows("Dancing Queen")).toBe(true);
  expect(app.shows("Hotel California")).toBe(true);
  expect(app.shows("不应出现在音乐专题")).toBe(false);

  await app.press("Dancing Queen");
  await app.waitFor("1 / 2");
  expect(app.shows("正在播放")).toBe(false);
  expect(app.shows("Dancing Queen")).toBe(true);
  expect(app.shows("ABBA")).toBe(true);
  expect(app.shows("Arrival")).toBe(false);
});

test("Le优选 video widget mixes movie and TV items in one section", async () => {
  const document = {
    schema: "letv.curated/v1",
    name: "Le优选演示",
    channels: [
      {
        id: "home",
        title: "首页",
        subjects: [
          {
            id: "mixed-video",
            title: "动画精选",
            type: "grid",
            columns: 4,
            widgets: [
              { id: "video-widget", widgetType: "video", itemIds: ["movie-one", "tv-one"] },
            ],
          },
        ],
      },
    ],
    items: [
      { id: "movie-one", kind: "movie", title: "动画电影" },
      { id: "tv-one", kind: "tv", title: "动画剧集" },
      { id: "music-one", kind: "music", title: "不应出现在影视专题", url: "https://music.example.com/a.mp3" },
    ],
  };
  const mixedUrl = `${CURATED_URL}?video=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url: mixedUrl } }),
    },
    network: { [`GET ${mixedUrl}`]: { body: document } },
    width: 1200,
    height: 1600,
  });
  await app.waitFor("动画精选");
  expect(app.shows("动画电影")).toBe(true);
  expect(app.shows("动画剧集")).toBe(true);
  expect(app.shows("不应出现在影视专题")).toBe(false);
});

test("Le优选 uses a reserved home channel for 首页 without duplicating it in navigation", async () => {
  const document = {
    schema: "letv.curated/v1",
    name: "Le优选演示",
    channels: [
      {
        id: "home",
        title: "首页",
        subjects: [
          {
            id: "home-subject",
            title: "首页专属专题",
            type: "grid",
            columns: 4,
            widgets: [{ id: "home-widget", widgetType: "movie", itemIds: ["home-movie"] }],
          },
        ],
      },
      {
        id: "normal-channel",
        title: "普通频道",
        subjects: [
          {
            id: "normal-subject",
            title: "普通专题",
            type: "grid",
            columns: 4,
            widgets: [{ id: "normal-widget", widgetType: "movie", itemIds: ["normal-movie"] }],
          },
        ],
      },
    ],
    items: [
      { id: "home-movie", kind: "movie", title: "首页电影" },
      { id: "normal-movie", kind: "movie", title: "普通电影" },
    ],
  };
  const homeUrl = `${CURATED_URL}?home=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url: homeUrl } }),
    },
    network: { [`GET ${homeUrl}`]: { body: document } },
    width: 1200,
    height: 1600,
  });
  await app.waitFor("首页");
  await app.waitFor("首页专属专题");
  expect(app.shows("普通专题")).toBe(false);
  expect(app.shows("普通频道")).toBe(true);
  expect(app.count("role:button[首页]")).toBe(1);

  await app.press("普通频道");
  await app.waitFor("普通专题");
  expect(app.shows("普通电影")).toBe(true);
});

test("Le优选 falls back to a configured music source when a direct music URL fails", async () => {
  const pluginSource = [
    "// ==LeTVPlugin==",
    "// {",
    '//   "id": "demo-music",',
    '//   "name": "演示音乐",',
    '//   "version": 1,',
    '//   "api": 2,',
    '//   "provides": ["music"]',
    "// }",
    "// ==/LeTVPlugin==",
    "export const music = {",
    "  search(keyword) {",
    "    if (!keyword) return { items: [], hasMore: false };",
    "    return { items: [{ id: 'track-1', title: 'Dancing Queen', artist: 'ABBA', album: 'Arrival', extra: { cid: 1 } }], hasMore: false };",
    "  },",
    "  getMediaSource() { return { url: 'https://music.example.com/source.mp3', headers: {} }; },",
    "  getLyric() { return { rawLrc: '[00:10.00]You can dance' }; },",
    "};",
  ].join("\n");
  const document = {
    schema: "letv.curated/v1",
    name: "Le优选演示",
    channels: [
      {
        id: "home",
        title: "首页",
        subjects: [
          {
            id: "classic-music",
            title: "欧美经典音乐",
            type: "grid",
            columns: 4,
            widgets: [{ id: "music-widget", widgetType: "music", itemIds: ["music-one"] }],
          },
        ],
      },
    ],
    items: [
      {
        id: "music-one",
        kind: "music",
        title: "Dancing Queen",
        artist: "ABBA",
        album: "Arrival",
        artwork: "https://img.example.com/dancing.jpg",
        url: "https://music.example.com/dancing-queen.mp3",
      },
    ],
  };
  const fallbackUrl = `${CURATED_URL}?fallback=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url: fallbackUrl } }),
      "letv.plugins.v1": JSON.stringify({
        "demo-music": { source: pluginSource, installedAt: 1 },
      }),
      "letv.music-sources.v1": JSON.stringify([
        { id: "demo-source", pluginId: "demo-music", name: "演示音乐", config: {}, addedAt: 1 },
      ]),
    },
    network: { [`GET ${fallbackUrl}`]: { body: document } },
    width: 1200,
    height: 1600,
  });
  await app.waitFor("欧美经典音乐");
  await app.press("Dancing Queen");
  await app.waitFor("正在播放");
  expect(app.shows("Dancing Queen")).toBe(true);
  expect(app.shows("演示音乐")).toBe(false);

  await app.nativeEvent("id:music-player-native", "error", { message: "boom" });
  await app.waitUntil(() => {
    const native = app.nativeProps("id:music-player-native");
    const media = (native?.props as { media?: { url?: string } } | undefined)?.media;
    return media?.url === "https://music.example.com/source.mp3";
  });
  expect(app.shows("Dancing Queen")).toBe(true);
  expect(app.shows("演示音乐")).toBe(false);
  const recent = JSON.parse(app.storage()["letv.music-recent.v1"] ?? "[]") as {
    item?: { title?: string; artwork?: string | null };
  }[];
  expect(recent[0]?.item?.artwork).toBe("https://img.example.com/dancing.jpg");

  // Re-entering the same catalog track resumes the active fallback source instead of retrying
  // the failed direct URL or rebuilding the queue.
  await app.press("role:button[返回]");
  await app.waitFor("欧美经典音乐");
  await app.press("Dancing Queen");
  await app.waitFor("正在播放");
  await app.wait(150);
  expect(
    (app.nativeProps("id:music-player-native")?.props as { media?: { url?: string } } | undefined)?.media?.url,
  ).toBe("https://music.example.com/source.mp3");
});

test("Le优选 music fallback keeps the catalog playlist instead of adding matched sources to the queue", async () => {
  const pluginSource = [
    "// ==LeTVPlugin==",
    "// {",
    '//   "id": "demo-music",',
    '//   "name": "演示音乐",',
    '//   "version": 1,',
    '//   "api": 2,',
    '//   "provides": ["music"]',
    '// }',
    "// ==/LeTVPlugin==",
    "export const music = {",
    "  search(keyword) {",
    "    if (!keyword) return { items: [], hasMore: false };",
    "    return { items: [{ id: 'matched-track', title: keyword, artist: 'ABBA', album: 'Arrival' }], hasMore: false };",
    "  },",
    "  getMediaSource() { return { url: 'https://music.example.com/source.mp3', headers: {} }; },",
    "};",
  ].join("\n");
  const document = {
    schema: "letv.curated/v1",
    name: "Le优选演示",
    channels: [
      {
        id: "home",
        title: "首页",
        subjects: [
          {
            id: "classic-music",
            title: "欧美经典音乐",
            type: "grid",
            columns: 4,
            widgets: [{ id: "music-widget", widgetType: "music", itemIds: ["music-one", "music-two", "music-three"] }],
          },
        ],
      },
    ],
    items: [
      {
        id: "music-one",
        kind: "music",
        title: "Dancing Queen",
        artist: "ABBA",
        album: "Arrival",
        artwork: "https://img.example.com/dancing.jpg",
        url: "https://music.example.com/dancing-queen.mp3",
      },
      {
        id: "music-two",
        kind: "music",
        title: "Mamma Mia",
        artist: "ABBA",
        album: "Arrival",
        artwork: "https://img.example.com/mamma.jpg",
        url: "https://music.example.com/mamma-mia.mp3",
      },
      {
        id: "music-three",
        kind: "music",
        title: "Fernando",
        artist: "ABBA",
        album: "Arrival",
        artwork: "https://img.example.com/fernando.jpg",
        url: "https://music.example.com/fernando.mp3",
      },
    ],
  };
  const fallbackUrl = `${CURATED_URL}?fallback-queue=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url: fallbackUrl } }),
      "letv.plugins.v1": JSON.stringify({
        "demo-music": { source: pluginSource, installedAt: 1 },
      }),
      "letv.music-sources.v1": JSON.stringify(
        Array.from({ length: 8 }, (_, index) => ({
          id: `demo-source-${index + 1}`,
          pluginId: "demo-music",
          name: `演示音乐${index + 1}`,
          config: {},
          addedAt: 1,
        })),
      ),
    },
    network: { [`GET ${fallbackUrl}`]: { body: document } },
    width: 1200,
    height: 1600,
  });
  await app.waitFor("欧美经典音乐");
  await app.press("Dancing Queen");
  await app.waitFor("1 / 3");
  expect(app.shows("Dancing Queen")).toBe(true);

  await app.nativeEvent("id:music-player-native", "error", { message: "boom" });
  await app.waitUntil(() => {
    const native = app.nativeProps("id:music-player-native");
    const media = (native?.props as { media?: { url?: string } } | undefined)?.media;
    return media?.url === "https://music.example.com/source.mp3";
  });
  expect(app.shows("1 / 3")).toBe(true);
  expect(app.shows("1 / 8")).toBe(false);

  await app.press("role:button[播放列表]");
  await app.waitFor("3 首");
  expect(app.shows("Dancing Queen")).toBe(true);
  expect(app.shows("8 首")).toBe(false);
});

test("Le优选 shows name initials for cast without avatars and live channels without logos", async () => {
  const document = {
    schema: "letv.curated/v1",
    name: "Le优选演示",
    channels: [
      {
        id: "home",
        title: "首页",
        subjects: [
          {
            id: "demo-movie-subject",
            title: "演示电影专题",
            type: "grid",
            columns: 4,
            widgets: [{ id: "movie-widget", widgetType: "movie", itemIds: ["movie-one"] }],
          },
          {
            id: "demo-live-subject",
            title: "演示直播专题",
            type: "grid",
            columns: 4,
            widgets: [{ id: "live-widget", widgetType: "live", itemIds: ["live-one"] }],
          },
        ],
      },
    ],
    items: [
      {
        id: "movie-one",
        kind: "movie",
        title: "演示电影",
        directors: [{ name: "宫崎骏" }],
        cast: [{ name: "汤姆·汉克斯" }],
      },
      {
        id: "live-one",
        kind: "live",
        title: "湖南卫视",
        group: "卫视",
        streams: [{ name: "线路1", url: "https://live.example.com/hunan.m3u8" }],
      },
    ],
  };
  const fallbackUrl = `${CURATED_URL}?initials=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url: fallbackUrl } }),
    },
    network: { [`GET ${fallbackUrl}`]: { body: document } },
    width: 1200,
    height: 2400,
  });
  await app.waitFor("演示直播专题");
  const homeTexts = app.texts();
  expect(homeTexts.includes("湖南")).toBe(true);
  expect(homeTexts.includes("湖南卫视")).toBe(true);

  await app.press("演示电影");
  await app.waitFor("演职员");
  const detailTexts = app.texts();
  expect(detailTexts.includes("宫崎")).toBe(true);
  expect(detailTexts.includes("汤姆")).toBe(true);
  expect(detailTexts.includes("汤姆·汉克斯")).toBe(true);
});

const PLAYER_DOCUMENT = {
  schema: "letv.curated/v1",
  name: "Le优选演示",
  channels: [
    {
      id: "home",
      title: "首页",
      subjects: [
        {
          id: "player-subject",
          title: "演示影视专题",
          type: "grid",
          columns: 4,
          widgets: [{ id: "player-widget", widgetType: "movie", itemIds: ["played-movie"] }],
        },
      ],
    },
  ],
  items: [
    {
      id: "played-movie",
      kind: "movie",
      title: "可拖动视频",
      playurl: "https://media.example.com/played-movie.m3u8",
    },
  ],
};

test("video player seeks when dragging the progress slider", async () => {
  const url = `${CURATED_URL}?player-drag=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url } }),
    },
    network: { [`GET ${url}`]: { body: PLAYER_DOCUMENT } },
    width: 1200,
    height: 1600,
  });
  await app.waitFor("可拖动视频");
  await app.press("可拖动视频");
  await app.waitFor("id:video-progress");
  await app.nativeEvent("id:player-native", "load", {});
  await app.nativeEvent("id:player-native", "progress", { currentTime: 60, duration: 300 });
  expect(app.shows("01:00")).toBe(true);
  expect(app.count("id:video-progress")).toBe(1);

  expect(app.count("role:button[-10s]")).toBe(0);
  expect(app.count("role:button[+10s]")).toBe(0);
  const before = (app.nativeCommands("id:player-native") ?? []).filter((command) => command.name === "seek").length;
  expect(app.count("role:adjustable[播放进度]")).toBe(1);
  await app.drag("role:adjustable[播放进度]", { x: 120 });
  await app.waitUntil(
    () => (app.nativeCommands("id:player-native") ?? []).filter((command) => command.name === "seek").length > before,
  );
  expect(app.shows("01:00")).toBe(false);
});

test("video player shows quality control only for multi-quality streams", async () => {
  const url = `${CURATED_URL}?player-quality=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url } }),
    },
    network: { [`GET ${url}`]: { body: PLAYER_DOCUMENT } },
    width: 1200,
    height: 1600,
  });
  await app.waitFor("可拖动视频");
  await app.press("可拖动视频");
  await app.waitFor("id:video-progress");
  await app.nativeEvent("id:player-native", "load", {});
  expect(app.count("role:button[倍速 1x]")).toBe(1);
  expect(app.count("role:button[清晰度 自动]")).toBe(0);

  // Options live in the playback-settings sheet; quality only appears once multiple qualities are reported.
  await app.press("role:button[播放设置]");
  await app.waitFor("播放速度");
  expect(app.shows("清晰度")).toBe(false);
  await app.press("role:button[关闭] >> nth=0");
  await app.waitUntil(() => !app.shows("播放速度"));

  await app.nativeEvent("id:player-native", "tracks", {
    audio: [],
    text: [],
    textOff: true,
    video: [1080, 720, 480],
  });
  await app.press("role:button[播放设置]");
  await app.waitFor("清晰度");
  expect(app.shows("自动")).toBe(true);
  await app.press("role:button[1080P]");
  await app.waitUntil(() => {
    const native = app.nativeProps("id:player-native");
    return (native?.props as { quality?: unknown } | undefined)?.quality === 1080;
  });

  const rateBefore = (app.nativeCommands("id:player-native") ?? []).filter((command) => command.name === "rate").length;
  await app.press("role:button[1.25x]");
  await app.waitUntil(
    () => (app.nativeCommands("id:player-native") ?? []).filter((command) => command.name === "rate").length > rateBefore,
  );

  await app.nativeEvent("id:player-native", "tracks", {
    audio: [],
    text: [],
    textOff: true,
    video: [720],
  });
  await app.waitUntil(() => app.count("role:button[1080P]") === 0);
  await app.press("role:button[关闭] >> nth=0");
  await app.waitUntil(() => !app.shows("播放速度"));
});

test("TV video player auto-hides controls and reveals them on demand", async () => {
  const url = `${CURATED_URL}?player-tv-controls=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    clock: {},
    storage: {
      "letv.tv-mode.v1": '"on"',
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url } }),
    },
    network: { [`GET ${url}`]: { body: PLAYER_DOCUMENT } },
    width: 1920,
    height: 1080,
  });
  await app.waitFor("可拖动视频");
  await app.press("可拖动视频");
  await app.waitFor("正在播放");
  await app.nativeEvent("id:player-native", "load", {});
  await app.nativeEvent("id:player-native", "progress", { currentTime: 60, duration: 300 });
  expect(app.shows("01:00")).toBe(true);
  await app.wait(3100);
  expect(app.shows("01:00")).toBe(false);
  await app.press("显示或隐藏播放控制");
  expect(app.shows("01:00")).toBe(true);
});

test("TV video player long-presses next episode to seek forward", async () => {
  const url = `${CURATED_URL}?player-tv=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.tv-mode.v1": '"on"',
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url } }),
    },
    network: { [`GET ${url}`]: { body: PLAYER_DOCUMENT } },
    width: 1920,
    height: 1080,
  });
  await app.waitFor("可拖动视频");
  await app.press("可拖动视频");
  await app.waitFor("正在播放");
  await app.nativeEvent("id:player-native", "load", {});
  await app.nativeEvent("id:player-native", "progress", { currentTime: 60, duration: 300 });
  expect(app.shows("01:00")).toBe(true);
  expect(app.count("id:video-progress")).toBe(0);

  await app.waitUntil(() => app.enabled("role:button[下一集]"));
  await app.longPress("role:button[下一集]");
  await app.waitFor("01:10");
  expect(app.shows("01:10")).toBe(true);
});

test("Le优选 renders movie and music collection cards and opens their collection pages", async () => {
  const document = {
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
  const url = `${CURATED_URL}?collections=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url } }),
    },
    network: { [`GET ${url}`]: { body: document } },
    width: 1200,
    height: 1600,
  });
  await app.waitFor("怀旧经典-合集");
  expect(app.shows("大决战系列")).toBe(true);
  expect(app.shows("影视合集")).toBe(true);
  expect(app.shows("2 部影片 · 历史 / 战争")).toBe(true);
  expect(app.shows("F.I.R（飞儿乐团）")).toBe(true);
  expect(app.shows("音乐歌单")).toBe(true);
  expect(app.shows("2 首歌曲 · 我们的爱 / Lydia")).toBe(true);

  await app.press("大决战系列");
  await app.waitFor("影片列表");
  expect(app.shows("大决战之辽沈战役")).toBe(true);
  expect(app.shows("9.3")).toBe(false);
  expect(app.shows("222分钟 · 历史 / 战争")).toBe(true);
  expect(app.shows("1991 · 222分钟 · 历史 / 战争")).toBe(false);
  expect(app.shows("辽沈战役简介")).toBe(true);

  await app.press("role:button[返回]");
  await app.waitFor("怀旧经典-合集");
  await app.press("F.I.R（飞儿乐团）");
  await app.waitFor("歌曲列表");
  expect(app.shows("我们的爱")).toBe(true);
  expect(app.shows("Lydia")).toBe(true);
  expect(app.shows("F.I.R. · 飞儿乐团")).toBe(false);
  expect(app.shows("播放全部")).toBe(true);

  await app.press("role:button[播放全部]");
  await app.waitFor("1 / 2");
  await app.back();
  await app.waitFor("歌曲列表");
  expect(app.layout("id:music-track-active-music-one")).not.toBeNull();

  await app.press("Lydia");
  await app.waitFor("2 / 2");
});

test("Le优选 renders a live collection card and plays a selected live channel directly", async () => {
  const document = {
    schema: "letv.curated/v1",
    name: "Le优选演示",
    channels: [
      {
        id: "home",
        title: "首页",
        subjects: [
          {
            id: "demo-live-collections",
            title: "直播合集",
            type: "collections",
            widgets: [
              {
                id: "live-collections-widget",
                widgetType: "collections",
                collections: [
                  { id: "live-demo", title: "直播合集示例", kind: "live", itemIds: ["live-a", "live-b", "live-c"] },
                ],
              },
            ],
          },
        ],
      },
    ],
    items: [
      { id: "live-a", kind: "live", title: "A 频道", group: "综合频道", streams: [{ url: "https://live.example.com/a.m3u8" }] },
      { id: "live-b", kind: "live", title: "B 频道", group: "体育频道", streams: [{ url: "https://live.example.com/b.m3u8" }] },
      { id: "live-c", kind: "live", title: "C 频道", group: "电影频道", streams: [{ url: "https://live.example.com/c.m3u8" }] },
    ],
  };
  const url = `${CURATED_URL}?live-collection=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url } }),
    },
    network: { [`GET ${url}`]: { body: document } },
    width: 1200,
    height: 1600,
  });
  await app.waitFor("直播合集");
  expect(app.shows("直播合集示例")).toBe(true);
  expect(app.shows("3 个直播频道 · A 频道 / B 频道 / C 频道")).toBe(true);

  await app.press("直播合集示例");
  await app.waitFor("直播频道");
  expect(app.shows("A 频道")).toBe(true);
  expect(app.shows("B 频道")).toBe(true);
  expect(app.shows("C 频道")).toBe(true);
  expect(app.shows("综合频道 · 直播中")).toBe(true);
  expect(app.shows("播放")).toBe(true);

  await app.press("A 频道");
  await app.waitFor("id:player-native");
  await app.waitUntil(() => {
    const native = app.nativeProps("id:player-native");
    const media = (native?.props as { media?: { url?: string } } | undefined)?.media;
    return media?.url === "https://live.example.com/a.m3u8";
  });
});

test("Le优选 live collection fits long channel summaries and compacts rows on phones", async () => {
  const document = {
    schema: "letv.curated/v1",
    name: "Le优选演示",
    channels: [
      {
        id: "home",
        title: "首页",
        subjects: [
          {
            id: "demo-live-collections",
            title: "直播合集",
            type: "collections",
            widgets: [
              {
                id: "live-collections-widget",
                widgetType: "collections",
                collections: [
                  {
                    id: "live-long",
                    title: "长直播合集",
                    kind: "live",
                    itemIds: ["live-a", "live-b", "live-c", "live-d", "live-e"],
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    items: [
      { id: "live-a", kind: "live", title: "央视综合频道高清版", group: "综合频道", streams: [{ url: "https://live.example.com/a.m3u8" }] },
      { id: "live-b", kind: "live", title: "央视财经频道高清版", group: "财经频道", streams: [{ url: "https://live.example.com/b.m3u8" }] },
      { id: "live-c", kind: "live", title: "央视体育频道高清版", group: "体育频道", streams: [{ url: "https://live.example.com/c.m3u8" }] },
      { id: "live-d", kind: "live", title: "央视电影频道高清版", group: "电影频道", streams: [{ url: "https://live.example.com/d.m3u8" }] },
      { id: "live-e", kind: "live", title: "央视少儿频道高清版", group: "少儿频道", streams: [{ url: "https://live.example.com/e.m3u8" }] },
    ],
  };
  const url = `${CURATED_URL}?live-collection-phone=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url } }),
    },
    network: { [`GET ${url}`]: { body: document } },
    width: 360,
    height: 800,
  });
  await app.waitFor("直播合集");
  await app.press("长直播合集");
  await app.waitFor("直播频道");

  const subtitle = app.layout("text:5 个直播频道 · 央视综合频道高清版 / 央视财经频道高清版 / 央视体育频道高清版 / 央视电影频道高清版");
  expect(subtitle).not.toBeNull();
  if (subtitle) {
    expect(subtitle.x).toBeGreaterThanOrEqual(0);
    expect(subtitle.x + subtitle.width).toBeLessThanOrEqual(360.5);
  }

  const firstRow = app.layout("role:button[央视综合频道高清版]");
  expect(firstRow).not.toBeNull();
  if (firstRow) {
    expect(firstRow.height).toBeLessThanOrEqual(72);
  }
});

test("phone music player queue drawer shows the queued songs", async () => {
  const songs = Array.from({ length: 7 }, (_, index) => ({
    id: `queue-music-${index + 1}`,
    kind: "music",
    title: `队列歌曲 ${index + 1}`,
    artist: "测试歌手",
    album: "测试专辑",
    duration: "03:30",
    artwork: "https://img.example.com/queue.jpg",
    url: `https://music.example.com/queue-${index + 1}.mp3`,
  }));
  const document = {
    schema: "letv.curated/v1",
    name: "Le优选演示",
    channels: [
      {
        id: "home",
        title: "首页",
        subjects: [
          {
            id: "queue-collections",
            title: "排队-合集",
            type: "collections",
            widgets: [
              {
                id: "queue-widget",
                widgetType: "collections",
                collections: [
                  {
                    id: "queue-playlist",
                    title: "七首歌单",
                    kind: "music",
                    itemIds: songs.map((song) => song.id),
                  },
                ],
              },
            ],
          },
        ],
      },
    ],
    items: songs,
  };
  const url = `${CURATED_URL}?phone-queue=1`;
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url } }),
    },
    network: { [`GET ${url}`]: { body: document } },
    width: 360,
    height: 800,
  });
  await app.waitFor("七首歌单");
  await app.press("七首歌单");
  await app.waitFor("歌曲列表");
  await app.press("role:button[播放全部]");
  await app.waitFor("1 / 7");
  await app.press("role:button[播放列表]");
  await app.waitFor("7 首");

  const first = app.layout("role:button[队列歌曲 1]");
  const second = app.layout("role:button[队列歌曲 2]");
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  if (first && second) {
    expect(first.y).toBeGreaterThan(0);
    expect(second.y).toBeGreaterThan(first.y);
    expect(second.y).toBeLessThan(800);
  }
});
