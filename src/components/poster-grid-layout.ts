// Responsive metrics for a media-section poster grid.
// - Phone/tablet: never overflow the available width; shrink the declared columns when needed.
// - Desktop/TV: keep cards near the form factor's base poster size. Wide windows gain columns
//   instead of stretching a few cards into oversized artwork; short rows are centered by the view.
// A zero width means the grid has not been measured yet, so the caller keeps the fixed fallback.
export type PosterGridForm = "phone" | "tablet" | "desktop" | "tv";

export interface PosterGridSize {
  w: number;
  h: number;
}

export interface PosterGridMetrics {
  columns: number;
  /** Card width in points; `null` keeps the form factor's fixed poster width. */
  cardWidth: number | null;
}

export const POSTER_GRID_GAP = 12;

const PHONE_TABLET_TARGET_SCALE = 0.9;
const DESKTOP_MAX_CARD_SCALE = 1.2;

export function posterGridMetrics(
  width: number,
  columns: number,
  form: PosterGridForm,
  poster: PosterGridSize,
  gap = POSTER_GRID_GAP,
  itemCount = Number.POSITIVE_INFINITY,
): PosterGridMetrics {
  const wanted = Math.max(1, Math.floor(columns));
  if (width <= 0) return { columns: wanted, cardWidth: null };
  const available = Math.max(1, width);
  if (form === "phone" || form === "tablet") {
    const target = poster.w * PHONE_TABLET_TARGET_SCALE;
    const fit = Math.max(1, Math.floor((available + gap) / (target + gap)));
    const next = Math.min(wanted, fit);
    return { columns: next, cardWidth: Math.max(1, (available - gap * (next - 1)) / next) };
  }
  const base = poster.w;
  const fit = Math.max(1, Math.floor((available + gap) / (base + gap)));
  let next = Math.max(wanted, fit);
  // A short row keeps only as many columns as it has items; the view centers it so the empty
  // space is balanced instead of forcing those few cards to stretch across the whole row.
  if (itemCount > 0 && Number.isFinite(itemCount)) next = Math.min(next, Math.max(1, Math.floor(itemCount)));
  const computed = (available - gap * (next - 1)) / next;
  return { columns: next, cardWidth: Math.max(1, Math.min(computed, base * DESKTOP_MAX_CARD_SCALE)) };
}
