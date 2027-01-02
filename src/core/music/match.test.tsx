import { expect, test } from "nsh/test";
import type { MusicItem } from "tv-native";
import { isLikelyPreviewDuration, isOriginalMusicVersion, musicDurationMismatch, scoreMusicCandidate } from "./index";

function item(title: string, artist?: string, album?: string, duration?: number): MusicItem {
  return { id: title, title, artist, album, duration };
}

test("music matching prefers the same title and artist", () => {
  const target = { title: "晴天", artist: "周杰伦", album: "叶惠美", duration: 269 };
  const exact = scoreMusicCandidate(target, item("晴天", "周杰伦", "叶惠美", 270));
  const wrongArtist = scoreMusicCandidate(target, item("晴天", "翻唱歌手", undefined, 270));
  expect(exact).toBeGreaterThan(wrongArtist);
  expect(wrongArtist).toBeGreaterThan(0);
});

test("unrelated music titles are rejected", () => {
  const target = { title: "晴天", artist: "周杰伦" };
  expect(scoreMusicCandidate(target, item("夜曲", "周杰伦"))).toBe(0);
  expect(scoreMusicCandidate(target, item("晴天-周杰伦 live", "周杰伦"))).toBeGreaterThan(0);
});

test("duration outliers in either direction are rejected", () => {
  const target = { title: "晴天", artist: "周杰伦", duration: 269 };
  const close = scoreMusicCandidate(target, item("晴天", "周杰伦", undefined, 270));
  const far = scoreMusicCandidate(target, item("晴天", "周杰伦", undefined, 600));
  expect(close).toBeGreaterThan(0);
  expect(far).toBe(0);
  expect(scoreMusicCandidate(target, item("晴天", "周杰伦", undefined, 360))).toBe(0);
  expect(musicDurationMismatch(287, 400)).toBe(true);
  expect(musicDurationMismatch(287, 330)).toBe(false);
  expect(musicDurationMismatch(240, 60)).toBe(true);
});

test("short preview sources are rejected for a full-length target", () => {
  const target = { title: "我们的爱", artist: "F.I.R.飞儿乐团", duration: 240 };
  expect(musicDurationMismatch(240, 30)).toBe(true);
  expect(scoreMusicCandidate(target, item("我们的爱", "F.I.R.飞儿乐团", undefined, 30))).toBe(0);
  expect(scoreMusicCandidate(target, item("我们的爱", "F.I.R.飞儿乐团", undefined, 238))).toBeGreaterThan(0);
});

test("very short sources are rejected even without target duration metadata", () => {
  const target = { title: "我们的爱", artist: "F.I.R.飞儿乐团" };
  expect(scoreMusicCandidate(target, item("我们的爱", "F.I.R.飞儿乐团", undefined, 30))).toBe(0);
  expect(scoreMusicCandidate(target, item("我们的爱", "F.I.R.飞儿乐团", undefined, 240))).toBeGreaterThan(0);
});

test("accompaniment and instrumental versions are rejected for a normal song", () => {
  const target = { title: "我们的爱", artist: "F.I.R.飞儿乐团", duration: 240 };
  expect(scoreMusicCandidate(target, item("我们的爱 (伴奏)", "F.I.R.飞儿乐团", undefined, 240))).toBe(0);
  expect(scoreMusicCandidate(target, item("我们的爱（纯音乐）", "F.I.R.飞儿乐团", undefined, 240))).toBe(0);
  expect(isOriginalMusicVersion("我们的爱", "我们的爱 伴奏")).toBe(false);
  expect(scoreMusicCandidate(target, item("我们的爱", "F.I.R.飞儿乐团", undefined, 240))).toBeGreaterThan(0);
  const karaokeTarget = { title: "我们的爱 伴奏", artist: "F.I.R.飞儿乐团", duration: 240 };
  expect(scoreMusicCandidate(karaokeTarget, item("我们的爱（伴奏）", "F.I.R.飞儿乐团", undefined, 240))).toBeGreaterThan(0);
});

test("suspicious 30-second target metadata does not make preview clips win", () => {
  const target = { title: "我们的爱", artist: "F.I.R.飞儿乐团", duration: 30 };
  expect(scoreMusicCandidate(target, item("我们的爱", "F.I.R.飞儿乐团", undefined, 30))).toBe(0);
  expect(scoreMusicCandidate(target, item("我们的爱", "F.I.R.飞儿乐团", undefined, 240))).toBeGreaterThan(0);
  expect(isLikelyPreviewDuration(30, null)).toBe(true);
  expect(isLikelyPreviewDuration(30, 240)).toBe(true);
  expect(isLikelyPreviewDuration(240, 240)).toBe(false);
});
