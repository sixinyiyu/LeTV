// Responsive metrics for a media-section poster grid.
// - Phone/tablet: never overflow the available width; shrink the declared columns when needed.
// - Desktop/TV: stretch the row to fill the available width and add columns when each card would
//   otherwise grow far beyond the form factor's base poster size.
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
const DESKTOP_MAX_CARD_SCALE = 1.5;
const DESKTOP_MAX_STRETCH_SCALE = 2.25;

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
  const maxCard = poster.w * DESKTOP_MAX_CARD_SCALE;
  const fit = Math.max(1, Math.floor((available + gap) / (maxCard + gap)));
  let next = Math.max(wanted, fit);
  // A short subject (for example exactly four items in a five-column window) keeps the requested
  // columns and stretches, instead of leaving an obvious empty trailing slot, as long as the cards
  // stay within a sensible maximum size.
  if (itemCount >= wanted && itemCount < next) {
    const candidate = (available - gap * (itemCount - 1)) / itemCount;
    if (candidate <= poster.w * DESKTOP_MAX_STRETCH_SCALE) next = itemCount;
  }
  return { columns: next, cardWidth: Math.max(1, (available - gap * (next - 1)) / next) };
}
