/**
 * Helpers for turning schedules into FullCalendar events (CAL-08).
 */

interface Interval {
  _id: string;
  startTime: string;
  endTime: string;
  status?: string;
}

/**
 * Ids of events that overlap another active event. Sweep line over events sorted by
 * start: O(n log n) instead of comparing every pair. Cancelled / completed events
 * don't block time, matching the server's conflict rule (CAL-23).
 */
export const findConflictIds = (events: Interval[]): Set<string> => {
  const ids = new Set<string>();
  const active = events
    .filter((e) => e.status !== 'cancelled' && e.status !== 'completed')
    .map((e) => ({ id: e._id, start: new Date(e.startTime).getTime(), end: new Date(e.endTime).getTime() }))
    .filter((e) => !isNaN(e.start) && !isNaN(e.end))
    .sort((a, b) => a.start - b.start);

  // The event reaching furthest so far among those already passed
  let reach: { id: string; end: number } | null = null;
  for (const e of active) {
    if (reach && e.start < reach.end) {
      ids.add(e.id);
      ids.add(reach.id);
    }
    if (!reach || e.end > reach.end) reach = { id: e.id, end: e.end };
  }
  return ids;
};

/** Expands #rgb / #rrggbb / #rrggbbaa to #rrggbb; anything else falls back to the default blue. */
export const normalizeHex = (color: string | undefined, fallback = '#1890ff'): string => {
  const c = (color || '').trim();
  if (/^#[0-9a-f]{6}$/i.test(c)) return c;
  if (/^#[0-9a-f]{8}$/i.test(c)) return c.slice(0, 7);
  if (/^#[0-9a-f]{3}$/i.test(c)) return `#${c[1]}${c[1]}${c[2]}${c[2]}${c[3]}${c[3]}`;
  return fallback;
};

/** Colour with alpha, safe for any stored colour format (the old `${color}22` broke on #rgb). */
export const withAlpha = (color: string | undefined, alpha: number): string => {
  const hex = normalizeHex(color);
  const a = Math.round(Math.min(1, Math.max(0, alpha)) * 255)
    .toString(16)
    .padStart(2, '0');
  return `${hex}${a}`;
};
