// Retention rules for user-facing recent data (watch history and recent music plays).
// Entries older than this are no longer shown and are cleaned from local storage.

/** How long recently played records stay valid (three months, approximated as 90 days). */
export const RECENT_RETENTION_DAYS = 90;

export const RECENT_RETENTION_MS = RECENT_RETENTION_DAYS * 24 * 60 * 60 * 1000;

/** Oldest timestamp still kept at `now` (inclusive). */
export function recentRetentionCutoff(now = Date.now()): number {
  return now - RECENT_RETENTION_MS;
}

/** Whether a recorded timestamp is still within the retention window. */
export function isWithinRecentRetention(timestamp: number, now = Date.now()): boolean {
  return Number.isFinite(timestamp) && timestamp > 0 && timestamp >= recentRetentionCutoff(now);
}
