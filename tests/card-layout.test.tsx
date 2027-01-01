import { expect, open, test } from "nsh/test";

const CURATED_URL = "https://plugins.example.com/curated/card-layout.json";

const DOCUMENT = {
  schema: "letv.curated/v1",
  name: "卡片布局演示",
  channels: [
    {
      id: "home",
      title: "首页",
      subjects: [
        {
          id: "movie-subject",
          title: "影视专题",
          type: "grid",
          columns: 3,
          widgets: [
            {
              id: "movie-widget",
              widgetType: "movie",
              itemIds: ["movie-short", "movie-long", "movie-no-meta"],
            },
          ],
        },
        {
          id: "music-subject",
          title: "音乐专题",
          type: "grid",
          columns: 3,
          widgets: [
            {
              id: "music-widget",
              widgetType: "music",
              itemIds: ["music-short", "music-long", "music-no-meta"],
            },
          ],
        },
      ],
    },
  ],
  items: [
    { id: "movie-short", kind: "movie", title: "短名", year: 2024, rating: 8.1 },
    {
      id: "movie-long",
      kind: "movie",
      title: "这是一个非常非常长的电影名称需要换行显示",
      year: 2024,
      rating: 8.2,
    },
    { id: "movie-no-meta", kind: "movie", title: "无信息影片" },
    { id: "music-short", kind: "music", title: "短歌", artist: "歌手", album: "专辑", url: "https://music.example.com/short.mp3" },
    {
      id: "music-long",
      kind: "music",
      title: "这是一首名称非常非常长的歌曲需要换行显示",
      artist: "歌手",
      album: "专辑",
      url: "https://music.example.com/long.mp3",
    },
    { id: "music-no-meta", kind: "music", title: "无信息歌曲", url: "https://music.example.com/no-meta.mp3" },
  ],
};

test("poster and song cards reserve fixed label rows even with long titles or missing metadata", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    width: 360,
    height: 900,
    storage: {
      "letv.plugin-home-catalog.v1": '"curated"',
      "letv.plugin-configs.v1": JSON.stringify({ curated: { url: CURATED_URL } }),
    },
    network: { [`GET ${CURATED_URL}`]: { body: DOCUMENT } },
  });
  await app.waitFor("影视专题");
  await app.waitFor("音乐专题");
  expect(app.shows("8.1")).toBe(false);
  expect(app.shows("专辑")).toBe(false);
  expect(app.shows("歌手")).toBe(true);

  const movieShort = app.layout("role:button[短名]");
  const movieLong = app.layout("role:button[这是一个非常非常长的电影名称需要换行显示]");
  const movieNoMeta = app.layout("role:button[无信息影片]");
  expect(movieShort).not.toBeNull();
  expect(movieLong).not.toBeNull();
  expect(movieNoMeta).not.toBeNull();
  if (movieShort && movieLong && movieNoMeta) {
    expect(movieLong.y).toBe(movieShort.y);
    expect(movieNoMeta.y).toBe(movieShort.y);
    expect(movieLong.height).toBe(movieShort.height);
    expect(movieNoMeta.height).toBe(movieShort.height);
  }

  const musicShort = app.layout("role:button[短歌]");
  const musicLong = app.layout("role:button[这是一首名称非常非常长的歌曲需要换行显示]");
  const musicNoMeta = app.layout("role:button[无信息歌曲]");
  expect(musicShort).not.toBeNull();
  expect(musicLong).not.toBeNull();
  expect(musicNoMeta).not.toBeNull();
  if (musicShort && musicLong && musicNoMeta) {
    expect(musicLong.y).toBe(musicShort.y);
    expect(musicNoMeta.y).toBe(musicShort.y);
    expect(musicLong.height).toBe(musicShort.height);
    expect(musicNoMeta.height).toBe(musicShort.height);
  }
});
