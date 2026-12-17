// scan-import.js — from the text of a LOCUS page to things the student can
// confirm: the classes on it, and the time registration opens.
//
// locus-scan.js says what the text MIGHT hold; this checks it against the
// real sections (firestore-data) and adds what the student confirms. The
// photo and the reading of it are in scan-device.js; the page is
// screens/ImportScreen.js.
//
// Nothing here throws.

import { scanCandidates, matchScan, readAppointment, readTermName } from './locus-scan';
import { termCodeFor, termLabelFor } from './plan-utils';
import { upcomingRegistrationTerm } from './registration-window';

const termOfName = (name) => {
  if (!name) return null;
  const code = termCodeFor(name.season, name.year);
  return { code, label: termLabelFor(code) };
};

// The sections behind one term's candidates. null = a read failed.
async function lookUp(term, candidates, api) {
  const byClassNumber = candidates.classNumbers.length
    ? await api.getSectionsByClassNumbers(term.code, candidates.classNumbers)
    : [];
  const byCourse = {};
  for (const { code } of candidates.courses.slice(0, 12)) {
    const rows = await api.getCourseSections(term.code, code);
    if (rows === null) return null; // a failed read, not "no sections"
    byCourse[code] = rows || [];
  }
  return { byClassNumber: byClassNumber || [], byCourse };
}

/**
 * text: what the phone read off the photo (or what the student pasted).
 * terms: the terms the student has a schedule in, oldest first
 *   (term.js scheduleTermOptions).
 * api: { getSectionsByClassNumbers, getCourseSections } from firestore-data.
 * ->
 *   { state: 'failed' }      the sections could not be looked up
 *   { state: 'nothing' }     no class and no appointment could be read
 *   { state: 'found',
 *     classes: { term, matches: [{ section, why }], unsure: [{ code, count }] } | null,
 *     appointment: { opensAt: Date, termCode, termLabel } | null }
 * Which term the classes are in: the one the page names, when the student has
 * a schedule in it; else whichever term more of them match (the later term on
 * a tie: that is the one being registered for).
 */
export async function interpretScan({ text, terms, api, now = new Date() } = {}) {
  try {
    const candidates = scanCandidates(text);
    const named = termOfName(readTermName(text));

    const read = readAppointment(text, now);
    let appointment = null;
    if (read) {
      const termCode = read.term ? termCodeFor(read.term.season, read.term.year) : upcomingRegistrationTerm(now);
      appointment = { opensAt: read.opensAt, termCode, termLabel: termLabelFor(termCode) };
    }

    let classes = null;
    if (candidates.courses.length > 0) {
      const offered = Array.isArray(terms) ? terms : [];
      const inNamed = named && offered.find((t) => t.code === named.code);
      const lookIn = inNamed ? [inNamed] : offered;
      let failed = false;
      for (const term of lookIn) {
        const found = await lookUp(term, candidates, api);
        if (!found) {
          failed = true;
          continue;
        }
        const result = { term, ...matchScan(candidates, found) };
        const better = !classes
          || result.matches.length > classes.matches.length
          || (result.matches.length === classes.matches.length && result.unsure.length >= classes.unsure.length);
        if (better) classes = result;
      }
      if (!classes && failed) return { state: 'failed' };
      if (classes && classes.matches.length === 0 && classes.unsure.length === 0) {
        if (failed) return { state: 'failed' };
        classes = null;
      }
    }

    if (!classes && !appointment) return { state: 'nothing' };
    return { state: 'found', classes, appointment };
  } catch (e) {
    return { state: 'failed' };
  }
}

/**
 * Add the confirmed sections to the schedule, one at a time.
 * -> { added: [section], already: [section], failed: [section], full: boolean }
 * full: the schedule reached its limit part-way; the rest are in `failed`.
 */
export async function addScannedSections({ uid, termCode, sections, api } = {}) {
  const out = { added: [], already: [], failed: [], full: false };
  for (const section of Array.isArray(sections) ? sections : []) {
    let res = null;
    try {
      res = out.full ? null : await api.addSectionToSchedule(uid, termCode, section.class_number);
    } catch (e) {
      res = null;
    }
    if (res && res.added) out.added.push(section);
    else if (res && res.already) out.already.push(section);
    else {
      if (res && res.full) out.full = true;
      out.failed.push(section);
    }
  }
  return out;
}

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/** What adding did, in a sentence or two for the page. */
export function addedSummary({ added, already, failed, full }, termLabel) {
  const parts = [];
  if (added.length) parts.push(`${count(added.length, 'class', 'classes')} added to your ${termLabel} schedule.`);
  if (already.length) {
    parts.push(`${count(already.length, 'was', 'were')} already on it.`);
  }
  if (failed.length) {
    parts.push(full
      ? `${count(failed.length, 'class', 'classes')} did not fit: a schedule holds 40 sections.`
      : `${count(failed.length, 'class', 'classes')} could not be added. Check your connection and try again.`);
  }
  return parts.join(' ') || 'Nothing was added.';
}
