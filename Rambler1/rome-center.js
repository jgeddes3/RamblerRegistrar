// rome-center.js: PURE facts about Loyola's John Felice Rome Center, for a
// student spending a term there (student-kind.js 'rome').
//
// Sources, read 2026-12-17:
//   address, term dates, four-day week: luc.edu/rome (academic calendar,
//     academic policies)
//   position: Wikipedia's "Loyola Rome" article (41.9296167, 12.4375639),
//     which sits inside the campus outline on OpenStreetMap
//   classes taught at sites around the city: LOCUS class notes, e.g. FNAR 342
//     "This is an on-site class (majority of meetings will take place off
//     campus)"
//
// Class times in LOCUS are Rome clock times. Everything here that makes a
// Date for a Rome class does it in Rome time, whatever the phone is set to,
// so a class planned from Chicago still lands at the right hour in Rome.

import { sectionAudience } from './section-place';

export const ROME_TIME_ZONE = 'Europe/Rome';

/** The campus as a row of the buildings table (commute-utils, the day map). */
export const ROME_CENTER = {
  id: 'jfrc',
  name: 'JFRC Main',
  label: 'John Felice Rome Center',
  address: 'Via Massimi 114-A, 00136 Rome, Italy',
  latitude: 41.9296167,
  longitude: 12.4375639,
  campus: 'ROME',
};
export const ROME_BUILDINGS = [ROME_CENTER];

// First and last day of Rome classes (the last day of final exams), by term
// code. A section's own LOCUS dates win when it has them; these fill in for
// sections saved without dates.
const ROME_CLASS_DATES = {
  1266: { start: [2026, 8, 31], end: [2026, 12, 10] }, // Fall 2026
  1272: { start: [2027, 1, 18], end: [2027, 4, 29] }, // Spring 2027
};

/** { start, end } Dates (local midnight) for a term's Rome classes, or null. */
export function romeClassDatesFor(termCode) {
  const known = ROME_CLASS_DATES[String(termCode)];
  if (!known) return null;
  const [sy, sm, sd] = known.start;
  const [ey, em, ed] = known.end;
  return { start: new Date(sy, sm - 1, sd), end: new Date(ey, em - 1, ed) };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** 'Jan 18 to Apr 29, 2027' for a term's Rome classes, or '' when not known. */
export function romeDatesText(termCode) {
  const dates = romeClassDatesFor(termCode);
  if (!dates) return '';
  const day = (d) => `${MONTHS[d.getMonth()]} ${d.getDate()}`;
  return `${day(dates.start)} to ${day(dates.end)}, ${dates.end.getFullYear()}`;
}

/** Where Loyola students apply, and the page these rules were read from. */
export const ROME_APPLY_URL = 'https://www.luc.edu/rome/admission/loyolastudents/';

/** The day the rules and deadlines below were read from Loyola's pages. */
export const ROME_READ_ON = 'December 17, 2026';

/** What a Loyola student needs to know before applying. */
export const ROME_RULES = [
  'You apply online, with a recommendation from your academic advisor.',
  'You need at least 12 Loyola credit hours, a 2.75 GPA, good standing and a valid passport.',
  'A Rome term is 4 to 6 classes (12 to 18 credits). Italian 101 is one of them unless you are exempt.',
  'Classes meet Monday to Thursday, with two or three required Fridays.',
  'You take Rome classes only that term: no Chicago or online Loyola sections.',
];

// Application deadlines Loyola has posted: [what it is for, year, month, day].
const ROME_DEADLINES = [
  ['Spring 2027', 2026, 10, 15],
  ['Fall 2027 and Summer 2027', 2027, 3, 27],
];

/**
 * The posted deadlines that have not passed: [{ label, date, text }], soonest
 * first. [] once every posted one is behind us (the screen then points at
 * Loyola's page).
 */
export function upcomingRomeDeadlines(now = new Date()) {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return ROME_DEADLINES
    .map(([label, y, m, d]) => ({ label, date: new Date(y, m - 1, d) }))
    .filter((x) => x.date >= today)
    .sort((a, b) => a.date - b.date)
    .map((x) => ({
      ...x,
      text: `${x.label}: apply by ${MONTHS[x.date.getMonth()]} ${x.date.getDate()}, ${x.date.getFullYear()}`,
    }));
}

/** True for a section taught at the Rome Center. */
export const isRomeSection = (section) => sectionAudience(section) === 'rome';

/**
 * True when the schedule is a term in Rome: it has sections and every one is
 * a Rome Center section. (Loyola does not allow Rome and Chicago sections in
 * the same term, so a real Rome schedule is all Rome.)
 */
export function isRomeSchedule(sections) {
  const list = (Array.isArray(sections) ? sections : []).filter(Boolean);
  return list.length > 0 && list.every(isRomeSection);
}

// Day of the month of the last Sunday of a month (monthIndex 0-11).
function lastSunday(year, monthIndex) {
  const last = new Date(Date.UTC(year, monthIndex + 1, 0));
  return last.getUTCDate() - last.getUTCDay();
}

/**
 * Minutes Rome is ahead of UTC on a calendar day: 120 in summer time (from
 * the last Sunday of March up to the last Sunday of October), else 60. Class
 * hours never fall in the small hours when the clocks move, so the day alone
 * decides.
 */
export function romeUtcOffsetMinutes(year, monthIndex, day) {
  const n = monthIndex * 100 + day;
  const from = 2 * 100 + lastSunday(year, 2);
  const to = 9 * 100 + lastSunday(year, 9);
  return n >= from && n < to ? 120 : 60;
}

/** The Date at which it is `minutes` past midnight in Rome on that day. */
export function romeInstant(year, monthIndex, day, minutes) {
  // Normalise an overflowing day (start date + days to the first meeting).
  const d = new Date(Date.UTC(year, monthIndex, day));
  const offset = romeUtcOffsetMinutes(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 0, minutes - offset, 0));
}

/**
 * Sections for the Rome map: every Rome section is placed at the Rome Center.
 * LOCUS gives a Rome room ("JFRC Main - Sala 2") only once rooms are
 * assigned; before that the room is "TBA" and the class would have no pin.
 * Other sections pass through unchanged.
 */
export function romeMapSections(sections) {
  return (Array.isArray(sections) ? sections : []).map((s) => {
    if (!s || !isRomeSection(s)) return s;
    return /jfrc/i.test(String(s.building || '')) ? s : { ...s, building: ROME_CENTER.name };
  });
}
