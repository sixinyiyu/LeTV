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
