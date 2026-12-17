// in-session-schedule.js — the account's schedule for the term happening now,
// with the buildings its rooms are in. One read for everything on the phone
// that is built from it: the leave-by reminders (leave-by-reminders.js) and
// the widget's snapshot (widget-snapshot.js).
//
// A failed read is not an empty schedule, so the answer says which it was:
//   { state: 'summer' }                          no term is in session
//   { state: 'failed' }                          a read failed: change nothing
//   { state: 'ok', term, dates, sections, buildings }
// sections is [] for no schedule. dates is { start, end }, roughly when the
// term's classes run (term.js termDatesFor), or null for a term it can't date.
//
// In a test build a tester can ask for a chosen term to be treated as in
// session (test-tools.js); the term and its dates then come from there.
// In the store app that never applies.

import { inSessionTermFor, termDatesFor } from './term';
import { pretendTerm } from './test-tools';

/**
 * api: { fetchSchedule, getSectionsByClassNumbers, fetchBuildings } from
 * firestore-data. Never throws.
 */
export async function loadInSessionSchedule({ uid, api, now = new Date() } = {}) {
  const pretend = pretendTerm(now);
  const term = pretend ? { code: pretend.code, label: pretend.label } : inSessionTermFor(now);
  if (!term) return { state: 'summer' };
  const dates = pretend ? pretend.dates : termDatesFor(term);
  if (!uid || !api) return { state: 'failed' };
  try {
    let ids;
    try {
      const sched = await api.fetchSchedule(uid, term.code); // throws on read error
      ids = (sched && sched.section_ids) || [];
    } catch (e) {
      return { state: 'failed' };
    }
    if (ids.length === 0) return { state: 'ok', term, dates, sections: [], buildings: [] };
    // Both resolve [] when the read fails, and a schedule with ids has rows.
    const [sections, buildings] = await Promise.all([
      api.getSectionsByClassNumbers(term.code, ids),
      api.fetchBuildings(),
    ]);
    if (!sections || sections.length === 0 || !buildings || buildings.length === 0) {
      return { state: 'failed' };
    }
    return { state: 'ok', term, dates, sections, buildings };
  } catch (e) {
    return { state: 'failed' };
  }
}

// Wraps a loader so several users in one sync share a single read.
export function once(load) {
  let result = null;
  return () => {
    if (!result) result = load();
    return result;
  };
}
