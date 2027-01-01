import { expect, open, test } from "nsh/test";

const CONFIG_URL = "https://tvbox.example.com/m.json";
const LIVE_URL = "https://tvbox.example.com/tvlive.m3u";
const SITE_API = "https://vod.example.com/api.php/provide/vod/";
const siteApiNetwork = {
  [`GET ${SITE_API}?ac=list`]: { body: { code: 1, class: [], list: [] } },
  [`GET ${SITE_API}?ac=videolist&pg=1`]: {
    body: { code: 1, page: 1, pagecount: 1, list: [{ vod_id: "1", vod_name: "示例影片" }] },
  },
};

test("TVBox import keeps lives in the topic and loads the playlist lazily", async () => {
  const calls: string[] = [];
  const network = {
    ...siteApiNetwork,
    [`GET ${CONFIG_URL}`]: () => {
      calls.push("config");
      return {
        body: {
          sites: [{ name: "示例站", type: 1, api: "https://vod.example.com/api.php/provide/vod/" }],
          lives: [{ name: "演示直播", type: 0, url: "./tvlive.m3u" }],
        },
      };
    },
    [`GET ${LIVE_URL}`]: () => {
      calls.push("live");
      return {
        headers: { "content-type": "text/plain; charset=utf-8" },
        body: '#EXTM3U\n#EXTINF:-1 tvg-logo="" group-title="央视",CCTV-1\nhttp://stream.example.com/cctv1.m3u8\n',
      };
    },
  };

  const app = await open("../App.tsx", { locale: "zh-CN", network, width: 1200, height: 1800 });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.press("影视源");
  await app.waitFor("导入 TVBox 配置");
  await app.type("text:TVBox 配置地址", CONFIG_URL);
  await app.press("导入");

  // Import opens the TVBox topic; live playlist must not have been fetched yet.
  await app.waitFor("演示直播");
  expect(calls.filter((item) => item === "config").length).toBe(1);
  expect(calls.filter((item) => item === "live").length).toBe(0);
  const topics = JSON.parse(app.storage()["letv.tvbox-topics.v1"] ?? "[]");
  expect(topics.length).toBe(1);
  expect(topics[0].hasLive).toBe(true);
  expect(topics[0].lives.length).toBe(1);
  expect(topics[0].lives[0].url).toBe(LIVE_URL);
  expect(app.storage()["letv.live-sources.v1"]).toBeUndefined();

  await app.press("演示直播");
  await app.waitFor("CCTV-1");
  expect(calls.filter((item) => item === "live").length).toBe(1);
  // A channel without a logo falls back to the first two characters of its name.
  expect(app.texts().includes("CC")).toBe(true);

  await app.waitUntil(() => {
    const native = app.nativeProps("id:live-player-native");
    const media = (native?.props as { media?: { url?: string } } | undefined)?.media;
    return media?.url === "http://stream.example.com/cctv1.m3u8";
  });
  const liveUrl = () =>
    (app.nativeProps("id:live-player-native")?.props as { media?: { url?: string } } | undefined)?.media?.url;
  const beforeFullscreen = liveUrl();
  await app.press("role:button[全屏]");
  await app.waitFor("退出全屏");
  expect(app.shows("全屏")).toBe(false);
  expect(liveUrl()).toBe(beforeFullscreen);
  await app.press("role:button[退出全屏]");
  await app.waitFor("全屏");
  expect(app.shows("CCTV-1")).toBe(true);
});

test("live page on a phone offers fullscreen and logo fallback", async () => {
  const network = {
    [`GET ${LIVE_URL}`]: {
      headers: { "content-type": "text/plain; charset=utf-8" },
      body: '#EXTM3U\n#EXTINF:-1 group-title="央视",CCTV-1\nhttp://stream.example.com/cctv1.m3u8\n',
    },
  };
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    network,
    width: 390,
    height: 844,
    storage: {
      "letv.live-sources.v1": JSON.stringify([
        { id: "live-demo", pluginId: "live_m3u", name: "演示直播", config: { url: LIVE_URL }, addedAt: 1 },
      ]),
    },
  });
  await app.waitFor("首页");
  await app.press("role:tab[直播]");
  await app.waitFor("CCTV-1");
  expect(app.shows("CC")).toBe(true);
  expect(app.shows("全屏")).toBe(true);
  expect(app.layout("id:bottom-tab-track")).not.toBeNull();
  await app.press("role:button[全屏]");
  await app.waitFor("退出全屏");
  expect(app.layout("id:bottom-tab-track")).toBeNull();
  const livePaused = () =>
    (app.nativeProps("id:live-player-native")?.props as { paused?: boolean } | undefined)?.paused;
  await app.press("role:button[暂停]");
  await app.waitUntil(() => livePaused() === true);
  await app.press("role:button[继续播放]");
  await app.waitUntil(() => livePaused() === false);
  await app.press("role:button[退出全屏]");
  await app.waitFor("全屏");
  expect(app.layout("id:bottom-tab-track")).not.toBeNull();
});

test("TVBox topic without lives hides the live channel", async () => {
  const configUrl = "https://tvbox.example.com/sites-only.json";
  const network = {
    ...siteApiNetwork,
    [`GET ${configUrl}`]: {
      body: {
        sites: [{ name: "只有点播站", type: 1, api: SITE_API }],
      },
    },
  };
  const app = await open("../App.tsx", { locale: "zh-CN", network, width: 1200, height: 900 });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.press("影视源");
  await app.waitFor("导入 TVBox 配置");
  await app.type("text:TVBox 配置地址", configUrl);
  await app.press("导入");
  await app.waitFor("只有点播站");
  expect(app.shows("点播站点")).toBe(true);
  expect(app.shows("直播")).toBe(false);
});

test("phone live page lays out sources in two columns and puts compact player controls beside the group", async () => {
  const playlist =
    '#EXTM3U\n#EXTINF:-1 group-title="周星驰电影",很长的直播频道名称示例\nhttp://stream.example.com/movie.m3u8\n';
  const sources = [
    { id: "live-one", pluginId: "live_m3u", name: "直播源（M3U / IPTV）", config: { url: "https://live.example.com/one.m3u" }, addedAt: 1 },
    { id: "live-two", pluginId: "live_m3u", name: "直播源（央视频道）", config: { url: "https://live.example.com/two.m3u" }, addedAt: 2 },
    { id: "live-three", pluginId: "live_m3u", name: "直播源（卫视频道）", config: { url: "https://live.example.com/three.m3u" }, addedAt: 3 },
  ];
  const network = Object.fromEntries(
    sources.map((source) => [
      `GET ${source.config.url}`,
      { headers: { "content-type": "text/plain; charset=utf-8" }, body: playlist },
    ]),
  );
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    network,
    width: 360,
    height: 800,
    storage: { "letv.live-sources.v1": JSON.stringify(sources) },
  });
  await app.waitFor("首页");
  await app.press("role:tab[直播]");
  await app.waitFor("很长的直播频道名称示例");

  const first = app.layout("role:button[M3U / IPTV]");
  const second = app.layout("role:button[央视频道]");
  const third = app.layout("role:button[卫视频道]");
  expect(first).not.toBeNull();
  expect(second).not.toBeNull();
  expect(third).not.toBeNull();
  if (first && second && third) {
    expect(second.y).toBe(first.y);
    expect(third.y).toBeGreaterThan(first.y);
    expect(third.x).toBe(first.x);
    expect(first.width).toBeGreaterThan(140);
    expect(first.width).toBeLessThanOrEqual(170);
    expect(second.width).toBe(first.width);
    expect(second.x + second.width).toBeLessThanOrEqual(360 - 16 + 1);
  }
  expect(app.shows("直播源（M3U / IPTV）")).toBe(false);

  const name = app.layout("id:live-current-name");
  const group = app.layout("id:live-current-group");
  const pause = app.layout("role:button[暂停]");
  const prev = app.layout("role:button[上一个频道]");
  const next = app.layout("role:button[下一个频道]");
  const fullscreen = app.layout("role:button[全屏]");
  expect(name).not.toBeNull();
  expect(group).not.toBeNull();
  expect(pause).not.toBeNull();
  expect(prev).not.toBeNull();
  expect(next).not.toBeNull();
  expect(fullscreen).not.toBeNull();
  if (name && group && pause && prev && next && fullscreen) {
    expect(name.height).toBeLessThanOrEqual(26);
    expect(group.height).toBeLessThanOrEqual(22);
    expect(group.y).toBeGreaterThan(name.y + name.height - 1);
    expect(pause.y).toBe(prev.y);
    expect(next.y).toBe(prev.y);
    expect(fullscreen.y).toBe(prev.y);
    expect(group.x + group.width).toBeLessThanOrEqual(pause.x + 1);
    expect(fullscreen.y).toBeLessThan(group.y + group.height + 20);
    expect(fullscreen.y + fullscreen.height).toBeGreaterThan(group.y);
  }
});
