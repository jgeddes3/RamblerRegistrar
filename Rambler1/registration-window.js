/**
 * registration-window.js
 *
 * When does a student's registration window open? Pure date logic, no React or
 * Firebase imports.
 *
 * Source: Loyola's Registration Access Schedule
 * (luc.edu/academics/schedules/fall/access_schedule.shtml, read 2026-12-17).
 * What it says, and what this module encodes:
 *  - Access order is by total EARNED credit hours (transfer credit included),
 *    not by class standing. The hour brackets line up with standing, though:
 *    90+ on Monday, 60+ Tuesday, 30+ Wednesday, under 30 Thursday.
 *  - Inside each day there is one slot an hour, highest hours first, and that
 *    day's Honors students go before all of them.
 *  - Spring registration adds Friday for students with 0 earned hours
 *    (appointments 9 a.m. to 2 p.m.).
 *  - The slot times are the same for Fall and Spring; only the dates move.
 *  - Loyola calls the schedule tentative. The student's real time is in LOCUS
 *    under Manage Classes > Enrollment Dates, which is why everything here is
 *    an estimate until the student enters their own.
 *
 * Every Date is device-local, the way a student reads a time off LOCUS.
 */

import { termLabelFor } from './plan-utils';

// Monday of undergraduate registration week, for the terms Loyola has posted.
const PUBLISHED_WEEK_START = {
  '1266': '2026-04-13', // Fall 2026
  '1272': '2026-11-09', // Spring 2027
};

// Undergraduate slots: day = days after the registration Monday, hour = local
// start hour. `honors` rows are that day's Honors slot; the rest are open to
// anyone with at least `minHours` earned. Order matters: first match wins.
const HONORS_SLOTS = [
  { minHours: 90, day: 0, hour: 11 },
  { minHours: 60, day: 1, hour: 9 },
  { minHours: 30, day: 2, hour: 9 },
  { minHours: 0, day: 3, hour: 9 },
];
const HOUR_SLOTS = [
  { minHours: 114, day: 0, hour: 12 },
  { minHours: 104, day: 0, hour: 13 },
  { minHours: 98, day: 0, hour: 14 },
  { minHours: 94, day: 0, hour: 15 },
  { minHours: 90, day: 0, hour: 16 },
  { minHours: 86, day: 1, hour: 10 },
  { minHours: 83, day: 1, hour: 11 },
  { minHours: 77, day: 1, hour: 12 },
  { minHours: 74, day: 1, hour: 13 },
  { minHours: 68, day: 1, hour: 14 },
  { minHours: 64, day: 1, hour: 15 },
  { minHours: 60, day: 1, hour: 16 },
  { minHours: 55, day: 2, hour: 10 },
  { minHours: 51, day: 2, hour: 11 },
  { minHours: 46, day: 2, hour: 12 },
  { minHours: 43, day: 2, hour: 13 },
  { minHours: 37, day: 2, hour: 14 },
  { minHours: 33, day: 2, hour: 15 },
  { minHours: 30, day: 2, hour: 16 },
  { minHours: 24, day: 3, hour: 10 },
  { minHours: 20, day: 3, hour: 11 },
  { minHours: 17, day: 3, hour: 12 },
  { minHours: 16, day: 3, hour: 13 },
  { minHours: 14, day: 3, hour: 14 },
  { minHours: 5, day: 3, hour: 15 },
  { minHours: 1, day: 3, hour: 16 },
];
// Last slot of the under-30 day; also where a 0-hour student lands in Fall
// registration, when Loyola posts no 0-hour slot.
const LAST_THURSDAY_SLOT = { day: 3, hour: 16 };
// Spring only: 0 earned hours. Appointments run 9 a.m. to 2 p.m.; the estimate
// takes the end of the range so it never promises an earlier time than LOCUS.
const SPRING_ZERO_HOUR_SLOT = { day: 4, hour: 14 };

// Student-athletes: the app's standing assumption (Profile says the same) is
// the Friday before registration week. Loyola's posted schedule does not list
// an athlete slot, so this stays an estimate until the student enters a time.
const ATHLETE_SLOT = { day: -3, hour: 9 };

// A class year with no hours on file: the last slot of that year's day, the
// slot everyone in the bracket has reached. Never earlier than the real one.
const CLASS_YEAR_HOURS = { senior: 90, junior: 60, sophomore: 30 };

const pad2 = (n) => String(n).padStart(2, '0');
const toYmd = (date) => `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
const fromYmd = (ymd) => {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(y, m - 1, d);
};
const isDate = (d) => d instanceof Date && !Number.isNaN(d.getTime());

// '1276' -> { season: 'Fall', year: 2027 }; null unless a Fall/Spring code.
function parseTerm(termCode) {
  const m = /^1(\d\d)([26])$/.exec(String(termCode ?? ''));
  if (!m) return null;
  return { season: m[2] === '6' ? 'Fall' : 'Spring', year: 2000 + Number(m[1]) };
}

function secondMonday(year, monthIndex) {
  const first = new Date(year, monthIndex, 1);
  const toMonday = (8 - first.getDay()) % 7; // days from the 1st to the first Monday
  return new Date(year, monthIndex, 1 + toMonday + 7);
}

/**
 * Monday of undergraduate registration week for a term.
 * Fall registers in April of the same year; Spring registers the November
 * before. Unposted terms use "second Monday of the month", which matches both
 * weeks Loyola has posted.
 *
 * @returns {{ date: string, published: boolean }|null} date is 'YYYY-MM-DD'
 */
export function registrationWeekStart(termCode, { ignorePublished = false } = {}) {
  const term = parseTerm(termCode);
  if (!term) return null;
  const published = PUBLISHED_WEEK_START[String(termCode)];
  if (published && !ignorePublished) return { date: published, published: true };
  const monday = term.season === 'Fall'
    ? secondMonday(term.year, 3)
    : secondMonday(term.year - 1, 10);
  return { date: toYmd(monday), published: false };
}

const codeFor = (season, year) => `1${pad2(year % 100)}${season === 'Fall' ? '6' : '2'}`;

/**
 * The next term whose registration week has not finished: the term a student
 * should be getting ready to register for. Switches the Saturday after the week.
 */
export function upcomingRegistrationTerm(now = new Date()) {
  const year = now.getFullYear();
  const candidates = [
    codeFor('Spring', year), // registered last November
    codeFor('Fall', year), // April of this year
    codeFor('Spring', year + 1), // November of this year
    codeFor('Fall', year + 1), // April of next year
  ];
  for (const code of candidates) {
    const monday = fromYmd(registrationWeekStart(code).date);
    const weekEnd = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + 5); // Saturday 00:00
    if (now < weekEnd) return code;
  }
  return candidates[candidates.length - 1];
}

function slotFor({ season, classYear, earnedHours, isHonors, isAthlete }) {
  if (isAthlete === true) return { ...ATHLETE_SLOT, basis: 'athlete' };
  const year = typeof classYear === 'string' ? classYear.trim().toLowerCase() : '';
  const hasHours = Number.isFinite(earnedHours) && earnedHours >= 0;

  // Hours to place the student by: real ones when known, otherwise the floor
  // of their class year's bracket.
  let hours;
  if (hasHours) hours = earnedHours;
  else if (year in CLASS_YEAR_HOURS) hours = CLASS_YEAR_HOURS[year];
  else if (year === 'freshman') hours = season === 'Spring' ? 0 : 1;
  else return null;

  const basis = hasHours ? 'earnedHours' : 'classYear';
  if (isHonors === true) {
    const s = HONORS_SLOTS.find((h) => hours >= h.minHours);
    return { day: s.day, hour: s.hour, basis };
  }
  const s = HOUR_SLOTS.find((h) => hours >= h.minHours);
  if (s) return { day: s.day, hour: s.hour, basis };
  return { ...(season === 'Spring' ? SPRING_ZERO_HOUR_SLOT : LAST_THURSDAY_SLOT), basis };
}

/**
 * Estimate when a student's window opens for a term.
 *
 * @param {object} p
 * @param {string} p.termCode
 * @param {string|null} [p.classYear] 'Freshman'|'Sophomore'|'Junior'|'Senior'
 * @param {number|null} [p.earnedHours] completed credit hours, when known
 * @param {boolean} [p.isHonors]
 * @param {boolean} [p.isAthlete]
 * @returns {{ opensAt: Date, basis: 'earnedHours'|'classYear'|'athlete',
 *             weekPublished: boolean }|null}
 */
export function guessWindow({ termCode, classYear, earnedHours, isHonors, isAthlete } = {}) {
  const term = parseTerm(termCode);
  const week = registrationWeekStart(termCode);
  if (!term || !week) return null;
  const slot = slotFor({ season: term.season, classYear, earnedHours, isHonors, isAthlete });
  if (!slot) return null;
  const monday = fromYmd(week.date);
  const opensAt = new Date(
    monday.getFullYear(), monday.getMonth(), monday.getDate() + slot.day, slot.hour, 0
  );
  return { opensAt, basis: slot.basis, weekPublished: week.published };
}

/**
 * The window the app should plan against: the student's own time when they
 * entered one for this term, otherwise the estimate.
 *
 * @param {object} p
 * @param {string} p.termCode
 * @param {{ termCode: string, opensAt: string }|null} [p.saved]
 * @param {Date} [p.now]
 * @returns {{ termCode: string, opensAt: Date, source: 'yours'|'estimate',
 *             basis: string|null, weekPublished: boolean, hasOpened: boolean }|null}
 */
export function resolveWindow({
  termCode, saved, classYear, earnedHours, isHonors, isAthlete, now = new Date(),
} = {}) {
  const week = registrationWeekStart(termCode);
  if (!week) return null;
  const code = String(termCode);

  if (saved && String(saved.termCode) === code) {
    const opensAt = new Date(saved.opensAt);
    if (isDate(opensAt)) {
      return {
        termCode: code, opensAt, source: 'yours', basis: null,
        weekPublished: week.published, hasOpened: now >= opensAt,
      };
    }
  }

  const guess = guessWindow({ termCode, classYear, earnedHours, isHonors, isAthlete });
  if (!guess) return null;
  return {
    termCode: code, opensAt: guess.opensAt, source: 'estimate', basis: guess.basis,
    weekPublished: guess.weekPublished, hasOpened: now >= guess.opensAt,
  };
}

/**
 * A window as { day, hour } from its term's registration Monday (hour may be
 * fractional). This is what lets one term's window be compared with another
 * term's fill history. Negative days are allowed: priority groups register
 * before the published week.
 */
export function windowSlot(opensAt, termCode) {
  const week = registrationWeekStart(termCode);
  if (!week || !isDate(opensAt)) return null;
  const monday = fromYmd(week.date);
  const dayStart = new Date(opensAt.getFullYear(), opensAt.getMonth(), opensAt.getDate());
  const day = Math.round((dayStart - monday) / 86400000);
  const hour = opensAt.getHours() + opensAt.getMinutes() / 60;
  return { day, hour };
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'Tue, Apr 13 at 4:00 PM'. Hand-built so it reads the same on every device locale. */
export function formatWindow(opensAt) {
  if (!isDate(opensAt)) return '';
  const h24 = opensAt.getHours();
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  const time = `${h12}:${pad2(opensAt.getMinutes())} ${h24 < 12 ? 'AM' : 'PM'}`;
  return `${WEEKDAYS[opensAt.getDay()]}, ${MONTHS[opensAt.getMonth()]} ${opensAt.getDate()} at ${time}`;
}

/** 'Fall 2027' for a term code (re-exported so callers need one import). */
export const registrationTermLabel = (termCode) => termLabelFor(String(termCode));

/**
 * The days a student can pick in "My registration opens": the Friday before
 * registration week (priority groups) and the week's five days.
 * @returns {Array<{ date: Date, label: string }>} label like 'Mon, Apr 12'
 */
export function windowDayOptions(termCode) {
  const week = registrationWeekStart(termCode);
  if (!week) return [];
  const monday = fromYmd(week.date);
  return [-3, 0, 1, 2, 3, 4].map((offset) => {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + offset);
    return { date, label: `${WEEKDAYS[date.getDay()]}, ${MONTHS[date.getMonth()]} ${date.getDate()}` };
  });
}

/** Half-hour start times from 8:00 AM to 5:00 PM: [{ hour, minute, label }]. */
export const WINDOW_TIME_OPTIONS = (() => {
  const out = [];
  for (let h = 8; h <= 17; h++) {
    for (const m of [0, 30]) {
      if (h === 17 && m === 30) break;
      const h12 = h % 12 === 0 ? 12 : h % 12;
      out.push({ hour: h, minute: m, label: `${h12}:${pad2(m)} ${h < 12 ? 'AM' : 'PM'}` });
    }
  }
  return out;
})();

/**
 * Plain-language lines explaining where a window came from, for Profile.
 * @returns {string[]} one or two sentences; empty when there is no window.
 */
export function windowNotes(window) {
  if (!window) return [];
  const term = termLabelFor(String(window.termCode));
  if (window.source === 'yours') return [`The time you entered for ${term} registration.`];
  const lines = [];
  if (window.basis === 'athlete') {
    lines.push('An estimate: student-athletes usually register the Friday before registration week.');
  } else if (window.basis === 'earnedHours') {
    lines.push("An estimate from your earned hours and Loyola's posted schedule.");
  } else {
    lines.push('An estimate from your class year: the last slot of the day your class registers.');
  }
  if (!window.weekPublished) {
    lines.push(`Loyola has not posted ${term} dates yet, so the week is assumed from past years.`);
  }
  return lines;
}
