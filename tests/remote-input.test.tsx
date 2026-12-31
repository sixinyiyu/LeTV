import { expect, open, test } from "nsh/test";

const PHONE_URL = "http://192.168.1.20:4567/i/token1";
const SUBMITTED = "https://tvbox.example.com/from-phone.json";

test("TV mode shows a QR code and fills the TVBox URL with the phone's text", async () => {
  let polls = 0;
  const stops: string[] = [];
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    width: 1920,
    height: 1080,
    storage: { "letv.tv-mode.v1": '"on"' },
    modules: {
      "tv-native": {
        "RemoteInput.start": () => ({ id: "s1", url: PHONE_URL, expiresIn: 180 }),
        "RemoteInput.poll": () => {
          polls += 1;
          if (polls > 1) return { status: "received", text: SUBMITTED, message: null };
          return { status: "waiting", text: null, message: null };
        },
        "RemoteInput.stop": (id: string) => {
          stops.push(id);
        },
      },
    },
  });
  await app.waitFor("LeTV");
  await app.press("role:button[设置] >> nth=0");
  await app.waitFor("设置");
  await app.press("影视源 >> nth=0");
  await app.waitFor("导入 TVBox 配置");
  await app.press("role:button[手机填写]");
  await app.waitFor("用手机填写");
  await app.waitFor("id:remote-input-qr");
  expect(app.texts("id:remote-input-url")).toEqual([PHONE_URL]);
  expect(app.shows("等待手机提交…")).toBe(true);

  await app.waitFor("导入 TVBox 配置");
  await app.waitUntil(() => !app.shows("用手机填写"));
  expect(app.value("id:sources-tvbox-url-input")).toBe(SUBMITTED);
  expect(app.shows("用手机填写")).toBe(false);
  expect(stops).toContain("s1");
});

test("expired QR code can be regenerated and closing stops the session", async () => {
  let starts = 0;
  const stops: string[] = [];
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    width: 1920,
    height: 1080,
    storage: { "letv.tv-mode.v1": '"on"' },
    modules: {
      "tv-native": {
        "RemoteInput.start": () => {
          starts += 1;
          return {
            id: `s${starts}`,
            url: `http://192.168.1.20:4567/i/token${starts}`,
            expiresIn: 180,
          };
        },
        "RemoteInput.poll": (id: string) =>
          id === "s1"
            ? { status: "expired", text: null, message: null }
            : { status: "waiting", text: null, message: null },
        "RemoteInput.stop": (id: string) => {
          stops.push(id);
        },
      },
    },
  });
  await app.waitFor("LeTV");
  await app.press("role:button[设置] >> nth=0");
  await app.waitFor("设置");
  await app.press("影视源 >> nth=0");
  await app.waitFor("导入 TVBox 配置");
  await app.press("role:button[手机填写]");
  await app.waitFor("二维码已过期。");
  expect(app.count("id:remote-input-qr")).toBe(0);
  expect(stops).toContain("s1");

  await app.press("role:button[重新生成]");
  await app.waitFor("id:remote-input-qr");
  expect(starts).toBe(2);
  expect(app.texts("id:remote-input-url")).toEqual(["http://192.168.1.20:4567/i/token2"]);

  await app.press("role:button[关闭]");
  await app.waitFor("导入 TVBox 配置");
  expect(stops).toContain("s2");
});

test("TV mode offers phone entry on live, music and plugin pages", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    width: 1920,
    height: 1080,
    storage: { "letv.tv-mode.v1": '"on"' },
  });
  await app.waitFor("LeTV");
  await app.press("role:button[设置] >> nth=0");
  await app.waitFor("设置");

  await app.press("直播源 >> nth=0");
  await app.waitFor("添加直播源");
  expect(app.count("role:button[手机填写]")).toBeGreaterThan(0);
  await app.press("返回");
  await app.waitFor("设置");

  await app.press("音乐源 >> nth=0");
  await app.waitFor("添加音乐源");
  expect(app.count("role:button[手机填写]")).toBeGreaterThan(0);
  await app.press("返回");
  await app.waitFor("设置");

  await app.press("能力插件 >> nth=0");
  await app.waitFor("插件仓库");
  expect(app.count("role:button[手机填写]")).toBeGreaterThan(0);
});

test("phone layout hides the phone-entry control", async () => {
  const app = await open("../App.tsx", {
    locale: "zh-CN",
    width: 390,
    height: 844,
  });
  await app.waitFor("首页");
  await app.press("role:tab[设置]");
  await app.waitFor("设置");
  await app.press("影视源");
  await app.waitFor("导入 TVBox 配置");
  expect(app.count("role:button[手机填写]")).toBe(0);
});
