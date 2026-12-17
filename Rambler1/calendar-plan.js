// calendar-plan.js — PURE: the events a schedule puts in the phone's calendar.
//
// calendar-sync.js makes the phone's calendar equal to this plan, so the plan
// is the whole description of what a student sees in Apple Calendar or Google
// Calendar.
//
// One event per class DAY, repeating weekly: a Tuesday/Thursday class is a
// Tuesday event and a Thursday event. Android's calendar can only be told
// "every week", not "every Tuesday and Thursday", so one event per day is the
// form that works on both phones.
//
// Each event starts on the first of its days on or after the day the
// section's classes begin and repeats until the day they end: the section's
// own LOCUS dates when it has them, else the term's (term.js classDatesFor).
// A section with no meeting time (TBA, online with no set time) has no events.
//
// Times are the phone's local time, like the rest of the app: a class at
// 10:00 is at 10:00 on a phone set to Chicago time. A Rome Center class is
// the exception: its event is written in Rome time (timeZone 'Europe/Rome'),
// so a schedule synced in Chicago before the flight is still at the right
// hour in Rome, and it runs on the Rome Center's dates.

import { parseMeetingPatterns, sectionDateRange } from './schedule-utils';
import { classDatesFor } from './term';
import { whereLine } from './section-place';
import { isRomeSection, romeClassDatesFor, romeInstant, ROME_TIME_ZONE } from './rome-center';

const JS_DOW = { Su: 0, Mo: 1, Tu: 2, We: 3, Th: 4, Fr: 5, Sa: 6 };

const text = (v) => (typeof v === 'string' ? v.trim() : v == null ? '' : String(v).trim());

// Everything that shows in the calendar, as one string: an event whose
// fingerprint is unchanged is left alone, so a sync rewrites only what moved.
const fingerprintOf = (e) =>
  [e.title, e.location, e.notes, e.start.getTime(), e.end.getTime(), e.until.getTime(), e.timeZone || ''].join('|');

/**
 * sections: the schedule's section rows (firestore-data mapSection shape).
 * term: { code, label }.
 * -> [{ key, title, location, notes, start, end, until, fingerprint, timeZone? }]
 *    key         stable per term + class number + meeting + day
 *    start/end   the first meeting (Dates)
 *    until       the last day it repeats on, end of day (Date)
 *    timeZone    'Europe/Rome' on a Rome Center class, else absent (the
 *                phone's own zone)
 */
export function planCalendarEvents(sections, term) {
  const code = text(term && term.code);
  if (!code) return [];
  const termDates = classDatesFor(term);
  const label = text(term && term.label);
  const events = [];

  for (const section of Array.isArray(sections) ? sections : []) {
    if (!section || typeof section !== 'object') continue;
    const rome = isRomeSection(section);
    const range = sectionDateRange(section, (rome && romeClassDatesFor(code)) || termDates);
    if (!range) continue;
    const classNumber = text(section.class_number);
    if (!classNumber) continue;

    const courseCode = `${text(section.subject)} ${text(section.catalog_number)}`.trim();
    const title = [courseCode, text(section.title)].filter(Boolean).join(' ') || 'Class';
    const location = rome ? whereLine(section) : text(section.room) || text(section.building);
    const notes = [
      text(section.section_number) ? `Section ${text(section.section_number)}` : '',
      `Class number ${classNumber}`,
      text(section.instructor),
      label ? `From your ${label} schedule in Rambler Registrar.` : 'From your schedule in Rambler Registrar.',
    ].filter(Boolean).join('\n');

    parseMeetingPatterns(section).forEach((pattern, pi) => {
      for (const day of pattern.days) {
        const delta = (JS_DOW[day] - range.start.getDay() + 7) % 7;
        const y = range.start.getFullYear();
        const m = range.start.getMonth();
        const d = range.start.getDate() + delta;
        const start = rome
          ? romeInstant(y, m, d, pattern.startMin)
          : new Date(y, m, d, Math.floor(pattern.startMin / 60), pattern.startMin % 60, 0);
        const end = rome
          ? romeInstant(y, m, d, pattern.endMin)
          : new Date(y, m, d, Math.floor(pattern.endMin / 60), pattern.endMin % 60, 0);
        const until = rome
          ? romeInstant(range.end.getFullYear(), range.end.getMonth(), range.end.getDate(), 24 * 60 - 1)
          : new Date(range.end.getFullYear(), range.end.getMonth(), range.end.getDate(), 23, 59, 59);
        if (start > until) continue; // that day never comes round inside the dates
        const event = { key: `${code}:${classNumber}:${pi}:${day}`, title, location, notes, start, end, until };
        if (rome) event.timeZone = ROME_TIME_ZONE;
        event.fingerprint = fingerprintOf(event);
        events.push(event);
      }
    });
  }
  return events;
}

/**
 * What a sync has to do: `have` is what the phone holds from the last sync,
 * { [key]: { id, fingerprint } }; `plan` is planCalendarEvents output.
 * -> { remove: [{ key, id }], add: [event], keep: [key] }
 * A changed event is removed and added again (both lists carry its key).
 */
export function diffCalendar(have, plan) {
  const held = have && typeof have === 'object' ? have : {};
  const wanted = new Map((plan || []).map((e) => [e.key, e]));
  const remove = [];
  const add = [];
  const keep = [];
  for (const [key, entry] of Object.entries(held)) {
    const want = wanted.get(key);
    if (want && entry && entry.id && entry.fingerprint === want.fingerprint) keep.push(key);
    else if (entry && entry.id) remove.push({ key, id: entry.id });
  }
  const kept = new Set(keep);
  for (const [key, event] of wanted) if (!kept.has(key)) add.push(event);
  return { remove, add, keep };
}
