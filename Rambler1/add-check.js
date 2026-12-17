// add-check.js — PURE: what a student should be told before a section goes
// on their schedule from Search or the course pop-up.
//
// Two things were added in silence there: a class that meets at the same
// time as one already on the schedule, and a section that is full, closed or
// wait-listed in LOCUS (so the student may not be able to register for it).
// The Schedule tab's own Add a Class window already asked about the first.
// Neither stops the add: the student may want it anyway. They are asked.

import { sectionsToBlocks, findConflicts } from './schedule-utils';

const text = (v) => (v == null ? '' : String(v).trim());
const codeOf = (s) => `${text(s && s.subject)} ${text(s && s.catalog_number)}`.trim();

/**
 * Whether LOCUS has room in a section, from its seat counts when it has them
 * and its status when it does not (the Search row's rule).
 * -> 'open' | 'full' | 'closed' | 'waitlist'
 */
export function seatState(section) {
  if (!section) return 'open';
  const status = text(section.status).toLowerCase();
  const cap = Number(section.enrollment_cap) || 0;
  if (cap > 0 && (Number(section.enrollment_total) || 0) >= cap) return 'full';
  if (status.includes('closed')) return 'closed';
  if (status.includes('wait')) return 'waitlist';
  return 'open';
}

/**
 * The classes already on the schedule that `section` meets at the same time
 * as: course codes, each once, in schedule order. [] when it has no meeting
 * time, or nothing overlaps. A section already on the schedule does not
 * conflict with itself.
 */
export function conflictsWith(section, scheduleSections) {
  if (!section) return [];
  const id = text(section.class_number);
  const others = (Array.isArray(scheduleSections) ? scheduleSections : [])
    .filter((s) => s && text(s.class_number) !== id);
  if (others.length === 0) return [];
  const blocks = sectionsToBlocks([...others, section]);
  const out = [];
  for (const { a, b } of findConflicts(blocks)) {
    const aIsNew = text(a.section.class_number) === id;
    const bIsNew = text(b.section.class_number) === id;
    if (aIsNew === bIsNew) continue; // two classes already there: not this add's business
    const other = codeOf(aIsNew ? b.section : a.section);
    if (other && !out.includes(other)) out.push(other);
  }
  return out;
}

const SEAT_SENTENCE = {
  full: 'is full in LOCUS, so you may not be able to register for it',
  closed: 'is closed in LOCUS, so you may not be able to register for it',
  waitlist: 'is on the wait list in LOCUS, so you may not get a seat',
};
const SEAT_TITLE = {
  full: 'This section is full',
  closed: 'This section is closed',
  waitlist: 'This section has a wait list',
};

/**
 * What to ask before adding, or null when there is nothing to ask.
 * -> { title, message, confirm: 'Add anyway' } | null
 * label: how to name the section ("COMP 170 Sec 001"); built from the
 * section when not given.
 */
export function addWarning(section, scheduleSections, label) {
  if (!section) return null;
  const name = text(label) || `${codeOf(section)} Sec ${text(section.section_number)}`.trim();
  const seat = seatState(section);
  const overlaps = conflictsWith(section, scheduleSections);
  if (seat === 'open' && overlaps.length === 0) return null;

  const sentences = [];
  if (overlaps.length > 0) {
    sentences.push(`${name} meets at the same time as ${overlaps.join(' and ')} on your schedule.`);
  }
  if (seat !== 'open') {
    sentences.push(`${overlaps.length > 0 ? 'It also' : name} ${SEAT_SENTENCE[seat]}.`);
  }
  const title = overlaps.length > 0 && seat !== 'open'
    ? 'Check before adding'
    : overlaps.length > 0 ? 'Time conflict' : SEAT_TITLE[seat];
  return { title, message: sentences.join(' '), confirm: 'Add anyway' };
}

/**
 * Which scheduling preferences a student has actually set. "Recommended for
 * you" means "matches what you told us": with nothing told, nothing is
 * recommended (it used to land on every open section).
 */
export function hasSchedulingPrefs(prefs) {
  const p = prefs && typeof prefs === 'object' ? prefs : {};
  return !!(p.timePreference || p.weekShape || (p.campus && p.campus !== 'either'));
}
