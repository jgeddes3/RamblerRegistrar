// registration-plan-loader.js — reads what the registration widget's
// snapshot is built from, and builds it (registration-plan.js).
//
// What it reads, for the term being registered for:
//   - the saved schedule and its sections (the class numbers), or, with no
//     sections saved yet, that term's course codes from the multi-year plan;
//   - each course's fill history, for the risk beside it.
//
// A failed read is not an empty schedule, so the answer says which it was:
//   { state: 'failed' }            the schedule could not be read: change nothing
//   { state: 'ok', snapshot }      snapshot.classes is [] when nothing is planned
// A course whose fill history can't be read just has no risk shown; that
// does not fail the whole list.

import { buildRegistrationSnapshot } from './registration-plan';
import { normCode } from './plan-utils';

/**
 * api: { fetchSchedule, getSectionsByClassNumbers, fetchPlans,
 * fetchCourseDetail } from firestore-data. window: resolveWindow()'s result
 * or null. Never throws.
 */
export async function loadRegistrationPlan({ uid, termCode, window, api, now = new Date() } = {}) {
  if (!uid || !termCode || !api) return { state: 'failed' };
  try {
    let ids;
    try {
      const saved = await api.fetchSchedule(uid, termCode); // throws on read error
      ids = (saved && saved.section_ids) || [];
    } catch (e) {
      return { state: 'failed' };
    }

    let sections = [];
    let planCodes = [];
    if (ids.length > 0) {
      sections = (await api.getSectionsByClassNumbers(termCode, ids)) || []; // [] when the read fails
      // A schedule with ids has rows; none back means the read failed.
      if (sections.length === 0) return { state: 'failed' };
    } else {
      const plans = (await api.fetchPlans(uid)) || {}; // {} when the read fails
      planCodes = plans[termCode] || [];
    }

    const codes = [...new Set([
      ...sections.map((s) => normCode(`${s.subject || ''} ${s.catalog_number || ''}`)),
      ...planCodes.map(normCode),
    ].filter(Boolean))];
    const fillRows = {};
    await Promise.all(codes.map(async (code) => {
      try {
        const detail = await api.fetchCourseDetail(code); // null when missing or failed
        fillRows[code] = (detail && detail.fill_stats) || null;
      } catch (e) {
        fillRows[code] = null;
      }
    }));

    return {
      state: 'ok',
      snapshot: buildRegistrationSnapshot({ termCode, window, sections, planCodes, fillRows, now }),
    };
  } catch (e) {
    return { state: 'failed' };
  }
}
