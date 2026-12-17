// term.js — the ONE place the app decides which Loyola term it is working in.
//
// Loyola term codes: '1' + two-digit year + semester digit (2 = Spring,
// 6 = Fall). Fall 2026 -> '1266', Spring 2027 -> '1272'.
//
// Two different questions, two different answers:
//   registration term — the term students are registering FOR (Schedule,
//     Search, course sections, seat watches). Starts as the calendar guess and
//     is then corrected against the terms the scraper has actually published,
//     so the app never asks for a term that has no sections yet.
//   in-session term — the term happening NOW (Home's "today" card).
//
// backend/terms.js carries the same calendar rule for the scraper. Keep the
// two in step.

import { useEffect, useSyncExternalStore } from 'react';
import { termCodeFor, termLabelFor } from './plan-utils';

const termOf = (season, year) => {
  const code = termCodeFor(season, year);
  return { code, label: termLabelFor(code) };
};

export function registrationTermFor(now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  if (month >= 10) return termOf('Spring', year + 1); // Oct-Dec: next Spring
  if (month >= 3) return termOf('Fall', year); // Mar-Sep: this Fall
  return termOf('Spring', year); // Jan-Feb: this Spring
}

export function inSessionTermFor(now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  if (month >= 8) return termOf('Fall', year);
  if (month <= 5) return termOf('Spring', year);
  return null; // June/July: summer break
}

// Roughly when a term's classes run: { start, end } Dates, or null for a code
// that isn't a Fall or Spring term. The app has no academic calendar, so
// these are the same for every year: late August to Dec 20, and the second
// week of January to May 15. Both err on the long side. Used to stop
// leave-by reminders and the widget running past the term. (What goes in a
// calendar needs the real days: classDatesFor below.)
export function termDatesFor(term) {
  const code = String((term && term.code) || '');
  if (!/^1\d{2}[26]$/.test(code)) return null;
  const year = 2000 + parseInt(code.slice(1, 3), 10);
  return code[3] === '2'
    ? { start: new Date(year, 0, 10), end: new Date(year, 4, 15) }
    : { start: new Date(year, 7, 21), end: new Date(year, 11, 20) };
}

// The first and last day of a term's regular session, as LOCUS dates its
// sections: [year, month (1-12), day] pairs. Read from the scraped sections
// (the dates most of a term's sections carry), so a term is added here once
// it has been scraped.
const KNOWN_CLASS_DATES = {
  1266: [[2026, 8, 24], [2026, 12, 12]], // Fall 2026
  1272: [[2027, 1, 19], [2027, 5, 8]], // Spring 2027
};

// The days a term's classes actually run: { start, end } Dates, or null for a
// code that isn't a Fall or Spring term. The real days for a term in
// KNOWN_CLASS_DATES; for any other, termDatesFor's rough guess. For what is
// written into a calendar (calendar-plan.js, the calendar-file export), where
// a class showing up a week early is wrong. A section with its own dates (an
// eight-week session) uses those instead: schedule-utils.js sectionDateRange.
export function classDatesFor(term) {
  const code = String((term && term.code) || '');
  const known = KNOWN_CLASS_DATES[code];
  if (!known) return termDatesFor(term);
  const [[sy, sm, sd], [ey, em, ed]] = known;
  return { start: new Date(sy, sm - 1, sd), end: new Date(ey, em - 1, ed) };
}

// Which term to use given the terms that actually have sections. Prefers the
// calendar term; otherwise the newest earlier Fall/Spring term; otherwise the
// earliest later one. With nothing usable, stays on the preferred term.
export function pickAvailableTerm(preferredCode, availableCodes) {
  const preferred = String(preferredCode);
  const usable = (Array.isArray(availableCodes) ? availableCodes : [])
    .map(String)
    .filter((c) => /^1\d\d[26]$/.test(c))
    .sort();
  if (usable.length === 0 || usable.includes(preferred)) return preferred;
  const earlier = usable.filter((c) => c < preferred);
  return earlier.length ? earlier[earlier.length - 1] : usable[0];
}

// Terms the Schedule tab lets the user open: the one in session (the classes
// they are taking now) and the one they are registering for, oldest first.
// One entry when those are the same term, or when nothing is in session.
export function scheduleTermOptions(registrationTerm, now = new Date()) {
  const inSession = inSessionTermFor(now);
  if (!inSession || inSession.code === registrationTerm.code) return [registrationTerm];
  return [inSession, registrationTerm].sort((a, b) => a.code.localeCompare(b.code));
}

// ---- shared registration-term state ----------------------------------------
let _term = registrationTermFor();
let _resolved = false;
let _inflight = null;
let _loader = null;
const _listeners = new Set();

export function getRegistrationTerm() {
  return _term;
}

export function subscribeTerm(listener) {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
}

// firestore-data.js registers how to list the published term codes. Kept as an
// injection so this module stays free of firebase.
export function setTermLoader(loader) {
  _loader = loader;
}

// Correct the calendar guess against the published terms. Safe to call often:
// one request at a time, none once an answer is in. An empty list or a failed
// read means "unknown" (offline), so the guess stays and the next call retries.
export function resolveRegistrationTerm(loader = _loader, now = new Date()) {
  if (_resolved || !loader) return Promise.resolve(_term);
  if (_inflight) return _inflight;
  _inflight = (async () => {
    try {
      const codes = await loader();
      if (Array.isArray(codes) && codes.length > 0) {
        const code = pickAvailableTerm(registrationTermFor(now).code, codes);
        _resolved = true;
        if (code !== _term.code) {
          _term = { code, label: termLabelFor(code) };
          _listeners.forEach((l) => l());
        }
      }
    } catch (e) {
      // unknown — keep the calendar term, retry on the next call
    } finally {
      _inflight = null;
    }
    return _term;
  })();
  return _inflight;
}

// Hook: the registration term, re-rendering if it gets corrected.
export function useRegistrationTerm() {
  useEffect(() => {
    resolveRegistrationTerm();
  }, []);
  return useSyncExternalStore(subscribeTerm, getRegistrationTerm, getRegistrationTerm);
}

export function __resetTermForTests(now = new Date()) {
  _term = registrationTermFor(now);
  _resolved = false;
  _inflight = null;
  _loader = null;
  _listeners.clear();
}
