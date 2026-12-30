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
  await app.waitFor("正在播放");
  expect(app.shows("Dancing Queen")).toBe(true);
  expect(app.shows("ABBA")).toBe(true);
  expect(app.shows("Arrival")).toBe(true);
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
