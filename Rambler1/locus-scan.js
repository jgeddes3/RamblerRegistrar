// locus-scan.js — PURE: what a photo of a LOCUS page says.
//
// The phone reads the text off a photo or screenshot (scan-device.js); this
// turns that text into things the app can check:
//
//   scanCandidates(text)   class numbers and course codes that MIGHT be in it
//   matchScan(...)         the ones that are real sections this term
//   readAppointment(text)  the day and time registration opens
//
// Read text is unreliable: a room number looks like a class number, "ROOM
// 234" looks like a course. So nothing here is believed on its own. A class
// counts only when the section exists this term AND the text names it twice
// over: its class number with its course code, or its course code with its
// section number. The student still confirms the list before anything is
// added (screens/ImportScreen.js).

const text0 = (v) => (typeof v === 'string' ? v : '');

// Capital words that sit in front of a number on a LOCUS page and are not
// subjects.
const NOT_SUBJECTS = new Set([
  'ROOM', 'RM', 'HALL', 'UNIT', 'UNITS', 'SEC', 'SECT', 'LEC', 'LAB', 'DIS', 'SEM', 'IND', 'FLD',
  'AM', 'PM', 'FLOOR', 'STE', 'SUITE', 'BLDG', 'CLASS', 'NBR', 'TERM', 'PAGE', 'ID', 'OF', 'TO',
  'FALL', 'SPRING', 'SUMMER', 'WINTER', 'LSC', 'WTC', 'HSC', 'CUNEO', 'DAMEN', 'LUC',
]);

// "COMP 170", "COMP170", "COMP-170", "ISSCM 241", "THTR 100C"; then, when the
// page gives it, the section: "COMP 170-001", "COMP 170 - 001".
const COURSE_RE = /\b([A-Z]{2,5})[ \t]?-?[ \t]?(\d{3}[A-Z]?)\b(?:[ \t]*-[ \t]*(\d{2,3}[A-Z]?)\b)?/g;

/**
 * -> { classNumbers: ['3119', ...], courses: [{ code: 'COMP 170', sections: ['001'] }] }
 * classNumbers: every 4 or 5 digit number that is not plainly something else
 * (a year, part of a date or a time, a room), at most 40, in reading order.
 * courses: every course-code-shaped pair, with any section numbers written
 * straight after it.
 */
export function scanCandidates(text) {
  const src = text0(text);

  const courses = new Map();
  for (const m of src.matchAll(COURSE_RE)) {
    const subject = m[1];
    if (NOT_SUBJECTS.has(subject)) continue;
    const code = `${subject} ${m[2]}`;
    if (!courses.has(code)) courses.set(code, new Set());
    if (m[3]) courses.get(code).add(m[3].padStart(3, '0'));
  }

  const classNumbers = [];
  const seen = new Set();
  for (const m of src.matchAll(/\d+/g)) {
    const n = m[0];
    if (n.length < 4 || n.length > 5) continue;
    const before = src.slice(Math.max(0, m.index - 6), m.index);
    const after = src.slice(m.index + n.length, m.index + n.length + 1);
    if (/[/:.\d-]$/.test(before) || /[/:.]/.test(after)) continue; // a date, a time, a decimal, a phone number
    if (/(?:room|rm|suite|ste)\.?\s*$/i.test(before)) continue;
    if (n.length === 4 && /^(19|20)\d\d$/.test(n)) continue; // a year
    if (seen.has(n)) continue;
    seen.add(n);
    classNumbers.push(n);
    if (classNumbers.length >= 40) break;
  }

  return {
    classNumbers,
    courses: [...courses].map(([code, sections]) => ({ code, sections: [...sections] })),
  };
}

const codeOf = (section) => `${section.subject || ''} ${section.catalog_number || ''}`.trim();

/**
 * candidates: scanCandidates output.
 * byClassNumber: the term's sections whose class number is one of
 *   candidates.classNumbers (rows in firestore-data's mapSection shape).
 * byCourse: { 'COMP 170': [the term's sections of that course] } for the
 *   course codes in candidates.
 * -> {
 *   matches: [{ section, why: 'class-number' | 'section-number' }],
 *   unsure:  [{ code, count }]   courses the page names, offered this term,
 *                                but which section could not be told
 * }
 * In reading order of the course codes; a section appears once.
 */
export function matchScan(candidates, { byClassNumber = [], byCourse = {} } = {}) {
  const courses = (candidates && candidates.courses) || [];
  const named = new Map(courses.map((c) => [c.code, c]));
  const matches = [];
  const taken = new Set();
  const matchedCodes = new Set();
  const add = (section, why) => {
    const id = String(section.class_number);
    if (taken.has(id)) return;
    taken.add(id);
    matchedCodes.add(codeOf(section));
    matches.push({ section, why });
  };

  // A class number the term has, on a page that also names its course.
  const numbered = new Map();
  for (const section of byClassNumber || []) {
    if (!section || !named.has(codeOf(section))) continue;
    if (!numbered.has(codeOf(section))) numbered.set(codeOf(section), []);
    numbered.get(codeOf(section)).push(section);
  }

  for (const { code, sections } of courses) {
    for (const section of numbered.get(code) || []) add(section, 'class-number');
    // A course code with its section number written after it.
    for (const wanted of sections) {
      const hit = (byCourse[code] || []).find(
        (s) => String(s.section_number || '').padStart(3, '0') === wanted
      );
      if (hit) add(hit, 'section-number');
    }
  }

  const unsure = courses
    .filter((c) => !matchedCodes.has(c.code) && (byCourse[c.code] || []).length > 0)
    .map((c) => ({ code: c.code, count: byCourse[c.code].length }));

  return { matches, unsure };
}

// ---- the registration appointment -------------------------------------------
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const TIME = String.raw`(\d{1,2})[:.](\d{2})\s*([AP])\.?M\.?`;
const NUMERIC_RE = new RegExp(String.raw`\b(\d{1,2})/(\d{1,2})/(\d{4})[,\s]+(?:at\s+)?${TIME}`, 'gi');
const NAMED_RE = new RegExp(
  String.raw`\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})[,\s]+(?:at\s+)?${TIME}`,
  'gi'
);

function dateTime(year, month, day, hour, minute, half) {
  const [y, mo, d, h, mi] = [year, month, day, hour, minute].map(Number);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h < 1 || h > 12 || mi > 59) return null;
  const h24 = (h % 12) + (half.toUpperCase() === 'P' ? 12 : 0);
  const date = new Date(y, mo - 1, d, h24, mi, 0);
  return date.getMonth() === mo - 1 && date.getDate() === d ? date : null;
}

/**
 * The enrollment appointment on a LOCUS "Enrollment Dates" page.
 * -> { opensAt: Date, term: { season: 'Spring' | 'Fall', year } | null } | null
 * Only on text that talks about an appointment or enrollment dates: a class
 * schedule is full of dates and times too. The appointment row gives when it
 * begins and when it ends; the first date-and-time in reading order is the
 * beginning. With several rows, the first one still ahead of `now` wins.
 */
export function readAppointment(text, now = new Date()) {
  const src = text0(text);
  if (!/appointment|appt|enrollment\s+dates?/i.test(src)) return null;

  const found = [];
  for (const m of src.matchAll(NUMERIC_RE)) {
    const date = dateTime(m[3], m[1], m[2], m[4], m[5], m[6]);
    if (date) found.push({ at: m.index, date });
  }
  for (const m of src.matchAll(NAMED_RE)) {
    const date = dateTime(m[3], MONTHS.indexOf(m[1].toLowerCase()) + 1, m[2], m[4], m[5], m[6]);
    if (date) found.push({ at: m.index, date });
  }
  if (found.length === 0) return null;
  found.sort((a, b) => a.at - b.at);

  // Rows are (begins, ends) pairs in reading order: the beginnings are the
  // 1st, 3rd, 5th date-and-time.
  const begins = found.filter((_, i) => i % 2 === 0).map((f) => f.date);
  const ahead = begins.find((d) => d.getTime() > now.getTime());
  const opensAt = ahead || begins[0];

  return { opensAt, term: readTermName(src) };
}

/** The term a page names ("Spring 2027", "2027 Spring"), or null. */
export function readTermName(text) {
  const src = text0(text);
  const a = /\b(spring|fall)\s+(20\d{2})\b/i.exec(src);
  const b = a ? null : /\b(20\d{2})\s+(spring|fall)\b/i.exec(src);
  if (!a && !b) return null;
  const season = a ? a[1] : b[2];
  const year = Number(a ? a[2] : b[1]);
  return { season: season[0].toUpperCase() + season.slice(1).toLowerCase(), year };
}
