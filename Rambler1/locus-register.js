// locus-register.js — PURE: what a student takes to LOCUS to register.
//
// LOCUS enrols by CLASS NUMBER (a 4 or 5 digit number per section), not by
// course code, and the app is the only place the student has those numbers
// next to the schedule they built. This is the list the Schedule tab shows
// under "Register in LOCUS" (components/RegisterInLocus.js).
//
// The order is the order to enter them in: the classes most likely to be
// full by the student's registration window first. It comes from
// registration-plan.js, the same function the registration widget and the
// registration-morning notification use, so every place agrees.

import { orderForRegistration } from './registration-plan';
import { normCode } from './plan-utils';

const text = (v) => (v == null ? '' : String(v).trim());

/**
 * sections: the schedule's section rows (firestore-data mapSection shape).
 * riskOf: (courseCode) -> 'full' | 'tight' | 'open' | null, or omitted when
 *   nothing is known (then the schedule's own order is kept).
 * -> [{ classNumber, code, section, title, risk }]
 * A lecture and its lab are two entries: two class numbers to enter. A
 * section with no class number is left out; one listed twice appears once.
 */
export function registerList(sections, riskOf) {
  const seen = new Set();
  const rows = [];
  for (const s of Array.isArray(sections) ? sections : []) {
    if (!s || typeof s !== 'object') continue;
    const classNumber = text(s.class_number);
    if (!classNumber || seen.has(classNumber)) continue;
    seen.add(classNumber);
    const code = normCode(`${text(s.subject)} ${text(s.catalog_number)}`);
    let risk = null;
    try {
      risk = typeof riskOf === 'function' ? riskOf(code) || null : null;
    } catch (e) {
      risk = null;
    }
    rows.push({ classNumber, code, section: text(s.section_number), title: text(s.title), risk });
  }
  return orderForRegistration(rows);
}

/** The numbers alone, in order, as the student would read them out: '3119, 4021'. */
export const classNumbersText = (list) => (list || []).map((r) => r.classNumber).join(', ');

/**
 * The whole list as text, one class a line, for pasting into a note or a
 * message: 'COMP 170 section 001: class number 3119'.
 */
export function registerListText(list, termLabel) {
  const lines = (list || []).map(
    (r) => `${r.code}${r.section ? ` section ${r.section}` : ''}: class number ${r.classNumber}`
  );
  if (lines.length === 0) return '';
  return [`Class numbers for ${termLabel || 'my schedule'}`, ...lines].join('\n');
}
