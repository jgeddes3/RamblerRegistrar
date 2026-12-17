/**
 * backup-plan.js
 *
 * Backups for a class that may be full by the time a student can register.
 * Pure: no React or Firebase imports.
 *
 * Two kinds, in the order a student should try them:
 *  1. sectionBackups — other open sections of the SAME course that fit around
 *     the rest of their schedule. Same requirement, same course, no trade-off.
 *  2. requirementAlternatives + rankAlternatives — other courses that meet the
 *     same remaining requirement, best first: least likely to be full, then
 *     ones with an open section that fits.
 */

import { sectionsToBlocks, findConflicts } from './schedule-utils';
import { normCode } from './plan-utils';

const codeOf = (section) => normCode(`${section.subject || ''} ${section.catalog_number || ''}`);
const idOf = (section) => String(section.class_number);

/** Seats left in a section, or null when LOCUS gave no capacity. */
export function seatsOpen(section) {
  const cap = Number(section && section.enrollment_cap) || 0;
  if (cap <= 0) return null;
  return cap - (Number(section.enrollment_total) || 0);
}

/** Open for enrollment: LOCUS says Open and, when counts exist, a seat is left. */
export function isOpenSection(section) {
  if (!section || String(section.status || '') !== 'Open') return false;
  const left = seatsOpen(section);
  return left === null || left > 0;
}

/** Does this section meet at a time that is free in the given schedule? */
export function fitsSchedule(section, scheduleSections) {
  const others = (scheduleSections || []).filter((s) => idOf(s) !== idOf(section));
  const conflicts = findConflicts(sectionsToBlocks([...others, section]));
  return !conflicts.some(
    ({ a, b }) => idOf(a.section) === idOf(section) || idOf(b.section) === idOf(section)
  );
}

/**
 * Other open sections of the same course that fit the rest of the schedule.
 * Sections of this course already on the schedule are left out, and do not
 * count as conflicts (the backup would replace them). Most seats first.
 *
 * @param {object} p
 * @param {string} p.courseCode
 * @param {Array<object>} p.sections this course's sections for the term
 * @param {Array<object>} [p.scheduleSections] everything on the schedule
 * @returns {Array<{ section: object, seatsOpen: number|null }>}
 */
export function sectionBackups({ courseCode, sections, scheduleSections = [] } = {}) {
  const code = normCode(courseCode);
  const schedule = Array.isArray(scheduleSections) ? scheduleSections : [];
  const rest = schedule.filter((s) => codeOf(s) !== code);
  const alreadyOn = new Set(schedule.filter((s) => codeOf(s) === code).map(idOf));

  return (Array.isArray(sections) ? sections : [])
    .filter((s) => !alreadyOn.has(idOf(s)) && isOpenSection(s) && fitsSchedule(s, rest))
    .map((section) => ({ section, seatsOpen: seatsOpen(section) }))
    .sort(
      (a, b) =>
        (b.seatsOpen ?? -1) - (a.seatsOpen ?? -1) ||
        String(a.section.section_number).localeCompare(String(b.section.section_number))
    );
}

function remainingRows(progress) {
  return progress && Array.isArray(progress.remaining) ? progress.remaining : [];
}

/**
 * Other courses that meet the same remaining requirement as `courseCode`.
 *
 *  - A "choose N of these" group in a program: the group's other options.
 *  - An incomplete core area: the area's other course options.
 *  - A plainly required course has no substitute. Its program is returned in
 *    `requiredBy` so the screen can say so instead of showing an empty list.
 *
 * @returns {{ alternatives: Array<{ code: string, name: string, reasons: string[] }>,
 *             requiredBy: string[] }}
 */
export function requirementAlternatives({
  courseCode,
  degreeProgress,
  additionalDegreeProgress = [],
  coreProgress,
} = {}) {
  const target = normCode(courseCode);
  const byCode = new Map(); // code -> { code, name, reasons }
  const requiredBy = [];
  if (!target) return { alternatives: [], requiredBy };

  const add = (code, name, reason) => {
    const norm = normCode(code);
    if (!norm || norm === target) return;
    let entry = byCode.get(norm);
    if (!entry) {
      entry = { code: norm, name: name || '', reasons: [] };
      byCode.set(norm, entry);
    }
    if (!entry.name && name) entry.name = name;
    if (!entry.reasons.includes(reason)) entry.reasons.push(reason);
  };

  const programs = [degreeProgress, ...(Array.isArray(additionalDegreeProgress) ? additionalDegreeProgress : [])];
  for (const progress of programs) {
    if (!progress) continue;
    const programName = (progress.program && progress.program.name) || 'your program';
    const rows = remainingRows(progress);
    const mine = rows.find((r) => r && !r.is_placeholder && normCode(r.code) === target);
    if (!mine) continue;
    if (mine.choice_group == null) {
      if (!requiredBy.includes(programName)) requiredBy.push(programName);
      continue;
    }
    for (const row of rows) {
      if (!row || row.is_placeholder || row.choice_group !== mine.choice_group) continue;
      add(row.code, row.name, programName);
    }
  }

  const areas = coreProgress && Array.isArray(coreProgress.areas) ? coreProgress.areas : [];
  for (const area of areas) {
    if (!area || area.status !== 'incomplete') continue;
    const options = Array.isArray(area.courseOptions) ? area.courseOptions : [];
    if (!options.some((o) => o && normCode(o.course_code) === target)) continue;
    const reason = area.name ? `Core: ${area.name}` : 'Core requirement';
    for (const opt of options) {
      if (opt) add(opt.course_code, opt.course_name || opt.name, reason);
    }
  }

  return { alternatives: [...byCode.values()], requiredBy };
}

const RISK_ORDER = { open: 0, tight: 2, full: 3 }; // no history sits between open and tight
const riskRank = (risk) => (risk && risk.level in RISK_ORDER ? RISK_ORDER[risk.level] : 1);
// An open section that fits beats "not checked", which beats "nothing fits".
const fitRank = (n) => (n == null ? 1 : n > 0 ? 0 : 2);

/**
 * Best backup first: least likely to be full by the student's window, then
 * courses with an open section that fits their schedule, then by code.
 *
 * @param {Array<{ code: string, risk?: object|null, openFitCount?: number|null }>} candidates
 */
export function rankAlternatives(candidates) {
  return [...(Array.isArray(candidates) ? candidates : [])].sort(
    (a, b) =>
      riskRank(a.risk) - riskRank(b.risk) ||
      fitRank(a.openFitCount) - fitRank(b.openFitCount) ||
      String(a.code).localeCompare(String(b.code))
  );
}
