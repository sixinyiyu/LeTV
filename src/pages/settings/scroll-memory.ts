// In-memory scroll positions for settings sections. Settings swaps subpages without a router page, so
// each page unmounts; remembering where it was lets returning from a submenu land at the same offset.
// The values live only for this app run (not persisted across restarts).
const offsets = new Map<string, number>();

/** The offset a settings page should start at when mounted again. */
export function initialScrollOffset(key: string): number {
  return offsets.get(key) ?? 0;
}

/** Records a page's latest vertical offset while the user scrolls it. */
export function rememberScrollOffset(key: string, y: number): void {
  if (Number.isFinite(y) && y >= 0) offsets.set(key, y);
}

/** Clears remembered positions when the settings page itself closes. */
export function resetScrollMemory(): void {
  offsets.clear();
}
