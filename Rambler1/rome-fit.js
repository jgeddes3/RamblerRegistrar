// rome-fit.js: PURE. How a term at the Rome Center fits what a student still
// has to take (screens/RomeScreen.js, "Should I apply to Rome?").
//
// A Rome term replaces a Chicago term: the student takes Rome classes only,
// at least four of them. So the question for graduation is how many of the
// requirements they still have can be met by a class the Rome Center offers.
//
// "Still has to take" is exactly what Progress shows: the remaining rows of
// each program (progress.js getDegreeProgress) and the core areas not yet
// satisfied (getUserCoreProgress). Nothing here decides what counts as done.

import { isRomeSection } from './rome-center';

const text = (v) => (v == null ? '' : String(v)).trim();
const norm = (code) => text(code).replace(/\s+/g, ' ').toUpperCase();

/** A Rome term is at least this many classes (12 credits, a visa rule). */
export const ROME_MIN_CLASSES = 4;

/**
 * The distinct courses the Rome Center offers, from a term's section rows:
 * [{ code, title }] sorted by code. Sections that are not Rome's are ignored.
 */
export function romeCourses(sections) {
  const byCode = new Map();
  for (const s of Array.isArray(sections) ? sections : []) {
    if (!s || !isRomeSection(s)) continue;
    const code = norm(`${text(s.subject)} ${text(s.catalog_number)}`);
    if (code.split(' ').length !== 2) continue;
    if (!byCode.has(code)) byCode.set(code, { code, title: text(s.title) });
  }
  return [...byCode.values()].sort((a, b) => a.code.localeCompare(b.code));
}

/**
 * programs: [{ name, progress }] with progress from fetchDegreeProgress (or
 *           null when it could not be read).
 * core:     fetchUserCoreProgress's result, or null.
 * courses:  romeCourses() output for one term.
 * -> {
 *   matches: [{ key, need, from, courses: [{ code, title }] }]
 *            one row per remaining requirement that a Rome course can meet:
 *            need is the requirement in words, from is where it comes from
 *   count:   matches.length
 *   unknown: [names of programs whose requirements are not loaded or read]
 *   known:   true when at least one program or the core could be checked
 * }
 */
export function romeFit({ programs, core, courses } = {}) {
  const offered = new Map((Array.isArray(courses) ? courses : []).map((c) => [norm(c.code), c]));
  const matches = [];
  const unknown = [];
  let known = false;

  for (const p of Array.isArray(programs) ? programs : []) {
    if (!p) continue;
    const name = text(p.name) || 'Your program';
    const progress = p.progress;
    if (!progress || progress.requirementsUnknown) {
      unknown.push(name);
      continue;
    }
    known = true;
    const groups = new Map();
    for (const row of Array.isArray(progress.remaining) ? progress.remaining : []) {
      if (!row || row.is_placeholder || !row.code) continue; // "any PHIL course": not checked
      const hit = offered.get(norm(row.code));
      if (row.choice_group != null) {
        const key = `${name}:choice:${row.choice_group}`;
        if (!groups.has(key)) {
          groups.set(key, { key, need: text(row.choice_note).replace(/:\s*$/, '') || 'A choice of courses', from: name, courses: [] });
        }
        if (hit) groups.get(key).courses.push(hit);
      } else if (hit) {
        matches.push({ key: `${name}:${hit.code}`, need: hit.code, from: name, courses: [hit] });
      }
    }
    for (const g of groups.values()) if (g.courses.length) matches.push(g);
  }

  if (core && Array.isArray(core.areas)) {
    known = true;
    for (const area of core.areas) {
      if (!area || area.status !== 'incomplete') continue;
      const hits = (Array.isArray(area.courseOptions) ? area.courseOptions : [])
        .map((opt) => offered.get(norm(opt && opt.course_code)))
        .filter(Boolean);
      if (hits.length) {
        matches.push({ key: `core:${area.id != null ? area.id : area.name}`, need: text(area.name) || 'A core area', from: 'Core', courses: hits });
      }
    }
  }

  return { matches, count: matches.length, unknown, known };
}

/**
 * What the count means for graduation, in words. termLabel: 'Spring 2027'.
 * -> { headline, detail }
 */
export function fitVerdict(count, termLabel) {
  const term = termLabel || 'that term';
  if (count >= ROME_MIN_CLASSES) {
    return {
      headline: `${count} of your remaining requirements have a Rome class in ${term}`,
      detail: `A Rome term is ${ROME_MIN_CLASSES} to 6 classes, so you could fill one with classes you need. It would move you toward graduation as a term in Chicago would.`,
    };
  }
  if (count > 0) {
    const others = ROME_MIN_CLASSES - count;
    return {
      headline: count === 1
        ? `1 of your remaining requirements has a Rome class in ${term}`
        : `${count} of your remaining requirements have a Rome class in ${term}`,
      detail: `A Rome term is at least ${ROME_MIN_CLASSES} classes, so ${others === 1 ? '1 of them' : `${others} of them`} would be ${others === 1 ? 'an elective' : 'electives'}. The requirements Rome does not cover would wait for your Chicago terms.`,
    };
  }
  return {
    headline: `None of your remaining requirements has a Rome class in ${term}`,
    detail: 'A term there would be all electives, so your requirements would wait for your Chicago terms.',
  };
}
