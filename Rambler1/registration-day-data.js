// registration-day-data.js — the classes registration day is about, read from
// the account: the sections on the schedule for the term being registered
// for, plus the sections the student is watching for a seat, each with its
// seats and how likely its course is to be full by their window.
//
// Platform-neutral (the API is passed in, as in-session-schedule.js), so the
// Android notification and anything iOS draws read the same list.
//
// A failed read is not an empty schedule:
//   { state: 'failed' }                       change nothing
//   { state: 'ok', classes, seatsAsOf }       classes is [] for no schedule

import { windowFillRisk, fillStatsFromRow } from './planning-insights';

const codeOf = (s) => `${s.subject || ''} ${s.catalog_number || ''}`.trim().toUpperCase();

/**
 * api: { fetchSchedule, getSectionsByClassNumbers, fetchWatches,
 *        fetchCourseDetail } from firestore-data.
 * window: resolveWindow()'s result (registration-window.js).
 * Never throws.
 */
export async function loadRegistrationDayClasses({ uid, window, api, now = new Date() } = {}) {
  if (!uid || !window || !api) return { state: 'failed' };
  const termCode = String(window.termCode);
  try {
    let scheduleIds;
    try {
      const sched = await api.fetchSchedule(uid, termCode); // throws on read error
      scheduleIds = (sched && sched.section_ids) || [];
    } catch (e) {
      return { state: 'failed' };
    }
    const watches = (await api.fetchWatches(uid, termCode)) || []; // [] when the read fails
    const watchedIds = watches.map((w) => String(w.class_number));
    const ids = [...new Set([...scheduleIds.map(String), ...watchedIds])];
    if (ids.length === 0) return { state: 'ok', classes: [], seatsAsOf: now };

    const sections = await api.getSectionsByClassNumbers(termCode, ids); // [] when the read fails
    if (!sections || sections.length === 0) return { state: 'failed' };

    // Fill history per course, once each. The window comparison stops
    // answering after the window opens; the order to register in still
    // matters then, so it is asked as if it had not opened yet.
    const before = { ...window, hasOpened: false };
    const codes = [...new Set(sections.map(codeOf).filter(Boolean))];
    const details = await Promise.all(
      codes.map((code) => api.fetchCourseDetail(code).then((d) => [code, d], () => [code, null]))
    );
    const riskByCode = new Map(
      details.map(([code, d]) => [code, d ? windowFillRisk(fillStatsFromRow(d.fill_stats), before) : null])
    );

    const watched = new Set(watchedIds);
    const classes = sections.map((s) => ({
      code: codeOf(s),
      sectionNumber: s.section_number || '',
      classNumber: String(s.class_number),
      watched: watched.has(String(s.class_number)),
      risk: riskByCode.get(codeOf(s)) || null,
      enrollmentCap: s.enrollment_cap,
      enrollmentTotal: s.enrollment_total,
      status: s.status || '',
    }));
    return { state: 'ok', classes, seatsAsOf: now };
  } catch (e) {
    return { state: 'failed' };
  }
}
