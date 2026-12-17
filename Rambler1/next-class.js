// next-class.js — PURE: which of a day's classes is the one to point at.
//
// The day map marks one class as "Next" (or "Now") so that someone arriving
// from the widget sees at a glance which pin they are heading for.

/**
 * dayBlocks: one day's blocks (schedule-utils.sectionsToBlocks), any order.
 * isToday: whether that day is today. nowMin: minutes after midnight now.
 * -> { block, state: 'now' | 'next' } or null.
 * Today: the class in progress, else the next to start; null once the last
 * one has ended. Any other day: its first class.
 */
export function classToPointAt(dayBlocks, { isToday, nowMin } = {}) {
  const sorted = [...(dayBlocks || [])].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
  if (!sorted.length) return null;
  if (!isToday) return { block: sorted[0], state: 'next' };
  const current = sorted.find((b) => b.startMin <= nowMin && nowMin < b.endMin);
  if (current) return { block: current, state: 'now' };
  const upcoming = sorted.find((b) => b.startMin > nowMin);
  return upcoming ? { block: upcoming, state: 'next' } : null;
}
