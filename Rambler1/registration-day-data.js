// registration-day-data.js — what registration day shows, read from the
// account. The list of classes and its order come from the shared
// registration plan (registration-plan-loader.js), so this agrees with the
// iOS registration widget. Added here: how many seats each section has left,
// and the sections on the watch list that are not on the schedule.
//
// A failed read is not an empty schedule:
//   { state: 'failed' }                                change nothing
//   { state: 'ok', classes, watching, seatsAsOf }      classes is [] when nothing is planned
// seatsAsOf is null when the seat counts could not be read: the list still
// stands, just without them.

import { loadRegistrationPlan } from './registration-plan-loader';
import { normCode } from './plan-utils';

const seatsOf = (row) => (row
  ? { enrollmentCap: row.enrollment_cap, enrollmentTotal: row.enrollment_total, status: row.status || '' }
  : {});

/**
 * api: { fetchSchedule, getSectionsByClassNumbers, fetchPlans,
 *        fetchCourseDetail, fetchWatches } from firestore-data.
 * window: resolveWindow()'s result (registration-window.js).
 * Never throws.
 */
export async function loadRegistrationDay({ uid, window, api, now = new Date() } = {}) {
  if (!uid || !window || !api) return { state: 'failed' };
  const termCode = String(window.termCode);
  try {
    const plan = await loadRegistrationPlan({ uid, termCode, window, api, now });
    if (plan.state !== 'ok') return { state: 'failed' };
    const planned = plan.snapshot.classes;

    const watches = (await api.fetchWatches(uid, termCode)) || []; // [] when the read fails
    const plannedNumbers = planned.map((c) => c.classNumber).filter(Boolean);
    const watchedOnly = watches.map((w) => String(w.class_number)).filter((n) => !plannedNumbers.includes(n));
    const numbers = [...new Set([...plannedNumbers, ...watchedOnly])];

    // [] when the read fails: then the list goes out without seat counts.
    const rows = numbers.length ? (await api.getSectionsByClassNumbers(termCode, numbers)) || [] : [];
    const byNumber = new Map(rows.map((r) => [String(r.class_number), r]));

    const classes = planned.map((c) => ({ ...c, ...seatsOf(byNumber.get(c.classNumber)) }));
    const watching = watchedOnly
      .map((n) => byNumber.get(n))
      .filter(Boolean)
      .map((r) => ({
        code: normCode(`${r.subject || ''} ${r.catalog_number || ''}`),
        section: r.section_number || '',
        classNumber: String(r.class_number),
        risk: null,
        ...seatsOf(r),
      }));
    return { state: 'ok', classes, watching, seatsAsOf: rows.length > 0 ? now : null };
  } catch (e) {
    return { state: 'failed' };
  }
}
