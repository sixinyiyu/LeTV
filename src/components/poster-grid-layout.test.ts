import { expect, test } from "nsh/test";
import { posterGridMetrics } from "./poster-grid-layout";

const desktop = { w: 126, h: 162 };
const phone = { w: 112, h: 155 };
const tv = { w: 156, h: 216 };

test("desktop grids add columns instead of stretching cards beyond the poster base size", () => {
  const wide = posterGridMetrics(1016, 4, "desktop", desktop);
  expect(wide.columns).toBe(7);
  expect(Math.round(wide.cardWidth ?? 0)).toBe(135);

  const ultrawide = posterGridMetrics(1656, 4, "desktop", desktop);
  expect(ultrawide.columns).toBe(12);
  expect(Math.round(ultrawide.cardWidth ?? 0)).toBe(127);
});

test("a short desktop subject keeps its items in a compact centered row", () => {
  const metrics = posterGridMetrics(1016, 4, "desktop", desktop, 12, 4);
  expect(metrics.columns).toBe(4);
  expect(Math.round(metrics.cardWidth ?? 0)).toBe(151);
});

test("TV grids also keep cards near the TV poster size", () => {
  const metrics = posterGridMetrics(1400, 4, "tv", tv);
  expect(metrics.columns).toBe(8);
  expect(Math.round(metrics.cardWidth ?? 0)).toBe(165);
});

test("phone grids shrink to fit without overflowing", () => {
  const metrics = posterGridMetrics(358, 4, "phone", phone);
  expect(metrics.columns).toBe(3);
  expect((metrics.cardWidth ?? 0) * 3 + 2 * 12).toBeLessThanOrEqual(359);
});

test("grid falls back to the declared fixed columns before layout is measured", () => {
  expect(posterGridMetrics(0, 4, "desktop", desktop)).toEqual({ columns: 4, cardWidth: null });
});
