// firestore-data.js — Firestore-backed drop-in replacement for the backend
// api.js client. Every function keeps the OLD api.js signature and returns the
// OLD response shape (snake_case keys) so screens change minimally; camelCase
// Firestore docs are mapped to the legacy shapes internally.
//
// - Auth-token parameters remain in signatures but are IGNORED (Firestore
//   security rules enforce ownership via request.auth instead).
// - Every function try/catches and resolves to null / [] exactly like the old
//   apiFetch, so offline failures degrade silently instead of crashing.
//   (Exceptions that must tell "failed" from "none": fetchSchedule throws,
//   getCourseSections returns null.)
// - library hours / events / study rooms / health stay on the old api.js —
//   they are intentionally NOT implemented here.
// - Only single-field equality queries are used on sections (no composite
//   indexes exist); all sorting is done client-side.

import {
  collection,
  deleteField,
  doc,
  query,
  serverTimestamp,
  where,
} from 'firebase/firestore';
// Reads and writes go through the guards: writes time out instead of hanging,
// and an empty from-cache (offline) collection read rejects instead of
// passing for "nothing there".
import { addDoc, deleteDoc, getDoc, getDocs, setDoc, updateDoc } from './firestore-guards';
import { auth, db } from './firebaseConfig';
import * as progressLib from './progress';
import { calculateWalkTime } from './walk-route';
import { setTermLoader } from './term';
import { isRomeSection } from './rome-center';

// =============================================================================
// SHARED HELPERS / MAPPERS
// =============================================================================

// SQL ids were integers; Firestore doc ids are strings. Keep numeric-looking
// ids numeric (ProgressScreen compares `p.id === parseInt(view)`).
const normalizeId = (v) => {
  if (v === null || v === undefined) return v;
  const s = String(v);
  return /^-?\d+$/.test(s) ? parseInt(s, 10) : s;
};

// Must match the backend's instructor slug exactly.
const instructorSlug = (s) =>
  String(s || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 120) || 'unknown';

const logError = (fn, error) => {
  const msg = error.message || String(error);
  // Permission-denied during an auth transition (sign-out revokes the token
  // while reads for the old uid are in flight) is expected noise, not a bug —
  // every caller already handles the null/[] result. Log quietly.
  if (/insufficient permissions|permission-denied/i.test(msg)) {
    console.log(`Firestore ${fn} skipped (auth transition):`, msg);
    return;
  }
  console.error(`Firestore fetch failed for ${fn}:`, msg);
};

// programs/{id} -> legacy program row
function mapProgram(docId, d) {
  return {
    id: normalizeId(docId),
    name: d.name ?? '',
    type: d.type ?? '',
    degree: d.degree ?? null,
    school: d.school ?? null,
    min_credits: d.minCredits ?? null,
    description: d.description ?? null,
  };
}

// courses/{code}.fillStats (per-term registration fill history written by the
// backend Admin SDK) -> legacy snake_case fill_stats; null when absent.
function mapFillStats(fs) {
  if (!fs || typeof fs !== 'object') return null;
  return {
    term_code: fs.termCode ?? null,
    class: fs.class ?? null,
    days_to_90: fs.daysTo90 ?? null,
    date_at_90: fs.dateAt90 ?? null,
    final_pct: fs.finalPct ?? null,
    cap_changed: !!fs.capChanged,
  };
}

// courses/{code} -> legacy course row (synthetic stable id = course code;
// screens use `id` for selection identity, so it must always be present)
function mapCourse(docId, d) {
  const code = d.code || docId;
  return {
    id: code,
    code,
    name: d.name ?? '',
    credits: d.credits ?? 3,
    department: d.department ?? '',
    subject_area: d.subjectArea ?? '',
    learning_style: d.learningStyle ?? '',
    work_style: d.workStyle ?? '',
    teaching_style: d.teachingStyle ?? '',
    assessment_type: d.assessmentType ?? '',
    description: d.description ?? null,
    semester: d.semester ?? null,
    fill_stats: mapFillStats(d.fillStats),
  };
}

// terms/{t}/sections/{classNumber} -> legacy section row.
// NOTE the legacy key is `instructor` (NOT instructor_name), and the meeting
// time fields stay "H:MMAM/PM" strings — screens parseInt() + .includes('PM').
function mapSection(docId, d) {
  const enr = d.enrollment || {};
  const classNumber = d.classNumber ?? docId;
  return {
    id: classNumber,
    term_code: d.termCode ?? '',
    subject: d.subject ?? '',
    catalog_number: d.catalogNumber ?? '',
    section_number: d.sectionNumber ?? '',
    class_number: classNumber,
    title: d.title ?? '',
    instructor: d.instructorName ?? '',
    meeting_days: d.meetingDays ?? '',
    meeting_time_start: d.meetingTimeStart ?? '',
    meeting_time_end: d.meetingTimeEnd ?? '',
    room: d.room ?? '',
    building: d.building ?? '',
    enrollment_cap: Number(enr.cap) || 0,
    enrollment_total: Number(enr.total) || 0,
    waitlist_cap: Number(enr.waitlistCap) || 0,
    waitlist_total: Number(enr.waitlistTotal) || 0,
    // When the numbers above were read from LOCUS (ISO); null on docs synced
    // before the backend started recording it. See seat-age.js.
    enrollment_read_at: typeof enr.readAt === 'string' ? enr.readAt : null,
    instruction_mode: d.instructionMode ?? '',
    component: d.component ?? '',
    status: d.status ?? '',
    start_date: d.startDate ?? '',
    end_date: d.endDate ?? '',
    // Where it meets and who may enroll, as LOCUS states them (section-place.js).
    // Absent on docs synced before the backend recorded them.
    campus: d.campus ?? '', // LOCUS campus code: LSC, WTC, ROME, ONLN, LUMC, OFF
    location: d.location ?? '', // e.g. "Rome Center Campus", a high school's name
    requirements: d.requirements ?? '', // "Restricted to Rome Center students"
    notes: d.notes ?? '', // LOCUS class notes
    // 30-point enrollment time series written by firestore-sync
    // ([{date,total,cap,waitlist?}]) — waitlist absent on older points.
    recent_history: Array.isArray(d.recentHistory) ? d.recentHistory : [],
  };
}

// firestore-sync.js keeps sections that vanished from LOCUS and marks them
// status:'removed' instead of deleting. The legacy backend hard-deleted those
// rows, so screens never saw them — filter them out here too.
function isRemovedSection(row) {
  return String(row.status).toLowerCase() === 'removed';
}

// buildings/{name} -> legacy building row
function mapBuilding(docId, d) {
  return {
    id: docId,
    name: d.name || docId,
    address: d.address ?? '',
    latitude: d.latitude,
    longitude: d.longitude,
    campus: d.campus ?? '',
  };
}

const bySectionNumber = (a, b) =>
  String(a.section_number).localeCompare(String(b.section_number));
const bySubjectCatalog = (a, b) =>
  String(a.subject).localeCompare(String(b.subject)) ||
  String(a.catalog_number).localeCompare(String(b.catalog_number)) ||
  String(a.section_number).localeCompare(String(b.section_number));

const sectionsCol = (termCode) => collection(db, 'terms', String(termCode), 'sections');

// ---- module-memory caches (catalog data is immutable within a session) ----
let _coursesPromise = null; // -> { list: [rows], byCode: Map }
async function loadCourses() {
  if (!_coursesPromise) {
    _coursesPromise = (async () => {
      const snap = await getDocs(collection(db, 'courses'));
      const list = snap.docs.map((d) => mapCourse(d.id, d.data()));
      list.sort((a, b) => String(a.code).localeCompare(String(b.code))); // ORDER BY code
      const byCode = new Map(list.map((c) => [c.code, c]));
      return { list, byCode };
    })().catch((e) => {
      _coursesPromise = null; // allow retry after a failure
      throw e;
    });
  }
  return _coursesPromise;
}

let _instructorsPromise = null; // -> [{ id: slug, name }]
async function loadInstructors() {
  if (!_instructorsPromise) {
    _instructorsPromise = (async () => {
      const snap = await getDocs(collection(db, 'instructors'));
      return snap.docs.map((d) => ({ id: d.id, name: d.data().name || d.id }));
    })().catch((e) => {
      _instructorsPromise = null;
      throw e;
    });
  }
  return _instructorsPromise;
}

let _buildingsPromise = null; // -> [building rows]
async function loadBuildings() {
  if (!_buildingsPromise) {
    _buildingsPromise = (async () => {
      const snap = await getDocs(collection(db, 'buildings'));
      const list = snap.docs.map((d) => mapBuilding(d.id, d.data()));
      list.sort((a, b) => String(a.name).localeCompare(String(b.name))); // ORDER BY name
      return list;
    })().catch((e) => {
      _buildingsPromise = null;
      throw e;
    });
  }
  return _buildingsPromise;
}

// Backend building lookup was `name LIKE %q%` and took the first match.
async function findBuilding(name) {
  if (!name) return null;
  const buildings = await loadBuildings();
  const q = String(name).toLowerCase();
  return buildings.find((b) => String(b.name).toLowerCase().includes(q)) || null;
}

// =============================================================================
// WALK TIME — the math lives in walk-route.js (pure module, shared with the
// campus map's route builder); imported at the top of this file.
// =============================================================================

// =============================================================================
// CATALOG
// =============================================================================

// Get programs, optionally filtered by type ('major' or 'minor')
export const fetchPrograms = async (type) => {
  try {
    const colRef = collection(db, 'programs');
    const snap = type
      ? await getDocs(query(colRef, where('type', '==', type)))
      : await getDocs(colRef);
    const rows = snap.docs.map((d) => mapProgram(d.id, d.data()));
    rows.sort((a, b) => String(a.name).localeCompare(String(b.name))); // ORDER BY name
    return rows;
  } catch (error) {
    logError('fetchPrograms', error);
    return null;
  }
};

// Get a single program with its required courses ({ ...program, courses })
export const fetchProgramDetail = async (programId) => {
  try {
    if (programId === null || programId === undefined || programId === '') return null;
    const snap = await getDoc(doc(db, 'programs', String(programId)));
    if (!snap.exists()) return null; // old apiFetch returned null on 404
    const program = mapProgram(snap.id, snap.data());
    const courses = await progressLib.getProgramCourses(programId);
    return { ...program, courses };
  } catch (error) {
    logError('fetchProgramDetail', error);
    return null;
  }
};

// api.js exposed the same endpoint under both names
export const fetchProgramById = fetchProgramDetail;

// Get all courses
export const fetchCourses = async () => {
  try {
    const { list } = await loadCourses();
    return [...list];
  } catch (error) {
    logError('fetchCourses', error);
    return null;
  }
};

// Search courses by name or code (backend: LIKE %q% on name OR code)
export const searchCourses = async (q) => {
  try {
    if (!q) return [];
    const { list } = await loadCourses();
    const needle = String(q).toLowerCase();
    return list.filter(
      (c) =>
        String(c.name).toLowerCase().includes(needle) ||
        String(c.code).toLowerCase().includes(needle)
    );
  } catch (error) {
    logError('searchCourses', error);
    return null;
  }
};

// Get a single course by code
export const fetchCourseDetail = async (code) => {
  try {
    if (!code) return null;
    if (_coursesPromise) {
      const { byCode } = await loadCourses();
      if (byCode.has(code)) return byCode.get(code);
    }
    const snap = await getDoc(doc(db, 'courses', code));
    return snap.exists() ? mapCourse(snap.id, snap.data()) : null;
  } catch (error) {
    logError('fetchCourseDetail', error);
    return null;
  }
};

// Courses that filled fastest in the last registration cycle (F-QW1
// fastest-filling screen). fillStats is written per term by
// backend/fill-stats.js; 'day1-2' and 'first-week' are the vetted classes.
// Sorted by days-to-90%-full ascending. ~200 docs — fine as a one-shot read.
// null when the read fails: a page that shows the list must be able to say
// "could not load" instead of "there is no fill history" (Fills Fast).
export const fetchFastestFillingOrNull = async (limitN = 100) => {
  try {
    const snap = await getDocs(query(
      collection(db, 'courses'),
      where('fillStats.class', 'in', ['day1-2', 'first-week'])
    ));
    const rows = snap.docs.map((d) => mapCourse(d.id, d.data()));
    rows.sort((a, b) =>
      ((a.fill_stats && a.fill_stats.days_to_90) ?? 999) -
      ((b.fill_stats && b.fill_stats.days_to_90) ?? 999) ||
      String(a.code).localeCompare(String(b.code))
    );
    return rows.slice(0, limitN);
  } catch (error) {
    logError('fetchFastestFilling', error);
    return null;
  }
};

// The same list for callers that only decorate with it: [] on failure.
export const fetchFastestFilling = async (limitN = 100) =>
  (await fetchFastestFillingOrNull(limitN)) || [];

// Get prerequisites for a course -> [{ prerequisite_code }]
export const fetchPrerequisites = async (code) => {
  try {
    if (!code) return [];
    const snap = await getDoc(doc(db, 'courses', code));
    if (!snap.exists()) return [];
    const prereqs = snap.data().prerequisites;
    return Array.isArray(prereqs)
      ? prereqs.map((p) => ({ prerequisite_code: p }))
      : [];
  } catch (error) {
    logError('fetchPrerequisites', error);
    return null;
  }
};

// =============================================================================
// TERMS & LIVE SECTIONS
// =============================================================================

// Get published terms -> [{ code, name, last_scraped }] sorted code DESC.
// [] means "unknown" (nothing published yet, or the read failed / came back
// empty while offline) — callers must not treat it as "no terms exist".
export const getTerms = async () => {
  try {
    const snap = await getDocs(collection(db, 'terms'));
    const rows = snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        code: d.id,
        name: data.name || d.id,
        last_scraped: data.lastScraped ?? null,
      };
    });
    rows.sort((a, b) => String(b.code).localeCompare(String(a.code))); // ORDER BY code DESC
    return rows;
  } catch (error) {
    logError('getTerms', error);
    return [];
  }
};

// Let term.js correct its calendar guess against the terms that really have
// sections (see resolveRegistrationTerm).
setTermLoader(async () => (await getTerms()).map((t) => t.code));

// Get all sections for a specific course in a term. [] = the course has no
// sections this term; null = the read failed (callers that cache must not
// keep it).
export const getCourseSections = async (termCode, courseCode) => {
  try {
    const [subject, catalogNumber] = String(courseCode || '').split(' ');
    if (!subject || !catalogNumber) return [];
    const snap = await getDocs(
      query(
        sectionsCol(termCode),
        where('courseCode', '==', `${subject.toUpperCase()} ${catalogNumber}`)
      )
    );
    const rows = snap.docs
      .map((d) => mapSection(d.id, d.data()))
      .filter((r) => !isRemovedSection(r));
    rows.sort(bySectionNumber); // ORDER BY section_number
    return rows;
  } catch (error) {
    logError('getCourseSections', error);
    return null;
  }
};

// The Rome Center's sections for a term. Two small reads: sections LOCUS
// marks with the Rome campus, and (for docs saved before the campus was
// recorded) the two-digit section numbers only Rome uses. [] = none; null =
// a read failed.
const ROME_OLD_SECTION_NUMBERS = ['01', '02', '03', '04', '05', '06', '07', '08', '09'];
export const fetchRomeSections = async (termCode) => {
  try {
    if (!termCode) return [];
    const snaps = await Promise.all([
      getDocs(query(sectionsCol(termCode), where('campus', '==', 'ROME'))),
      getDocs(query(sectionsCol(termCode), where('sectionNumber', 'in', ROME_OLD_SECTION_NUMBERS))),
    ]);
    const byId = new Map();
    for (const snap of snaps) {
      for (const d of snap.docs) {
        const row = mapSection(d.id, d.data());
        if (isRemovedSection(row) || !isRomeSection(row)) continue;
        byId.set(String(row.class_number), row);
      }
    }
    return [...byId.values()].sort(bySubjectCatalog);
  } catch (error) {
    logError('fetchRomeSections', error);
    return null;
  }
};

// Sections this term for several courses at once, grouped by course code:
// { 'COMP 271': [rows], ... } with an entry (possibly empty) for every code
// asked for. Used to check a list of backup courses in one or two reads
// instead of one query per course ('in' takes at most 30 values, so the codes
// go in chunks). null = a read failed.
export const getSectionsForCourses = async (termCode, courseCodes) => {
  try {
    const codes = [...new Set(
      (Array.isArray(courseCodes) ? courseCodes : [])
        .map((c) => String(c || '').trim().replace(/\s+/g, ' ').toUpperCase())
        .filter((c) => c.split(' ').length === 2)
    )];
    const out = Object.fromEntries(codes.map((c) => [c, []]));
    if (!termCode || codes.length === 0) return out;
    const chunks = [];
    for (let i = 0; i < codes.length; i += 30) chunks.push(codes.slice(i, i + 30));
    const snaps = await Promise.all(
      chunks.map((chunk) => getDocs(query(sectionsCol(termCode), where('courseCode', 'in', chunk))))
    );
    for (const snap of snaps) {
      for (const d of snap.docs) {
        const row = mapSection(d.id, d.data());
        if (isRemovedSection(row)) continue;
        const code = `${row.subject} ${row.catalog_number}`.toUpperCase();
        if (out[code]) out[code].push(row);
      }
    }
    for (const rows of Object.values(out)) rows.sort(bySectionNumber);
    return out;
  } catch (error) {
    logError('getSectionsForCourses', error);
    return null;
  }
};

// Get all sections for a department in a term
export const getDepartmentSections = async (termCode, subject) => {
  try {
    if (!subject) return [];
    const snap = await getDocs(
      query(sectionsCol(termCode), where('subject', '==', String(subject).toUpperCase()))
    );
    const rows = snap.docs
      .map((d) => mapSection(d.id, d.data()))
      .filter((r) => !isRemovedSection(r));
    rows.sort(bySubjectCatalog); // ORDER BY catalog_number, section_number
    return rows;
  } catch (error) {
    logError('getDepartmentSections', error);
    return [];
  }
};

// Get instructors who teach a specific course -> [{ instructor }]
export const getCourseInstructors = async (termCode, courseCode) => {
  try {
    const sections = (await getCourseSections(termCode, courseCode)) || [];
    const names = [...new Set(sections.map((s) => s.instructor).filter(Boolean))];
    names.sort((a, b) => a.localeCompare(b)); // ORDER BY instructor
    return names.map((instructor) => ({ instructor }));
  } catch (error) {
    logError('getCourseInstructors', error);
    return [];
  }
};

// Search for sections by instructor name. Backend did LIKE %name% over
// sections.instructor; here: substring-match the cached instructors list
// locally, then equality-query sections by instructorId.
const MAX_INSTRUCTOR_MATCHES = 15;
export const searchByInstructor = async (termCode, name) => {
  try {
    if (!name) return [];
    const instructors = await loadInstructors();
    const needle = String(name).toLowerCase();
    const matches = instructors
      .filter((i) => String(i.name).toLowerCase().includes(needle))
      .slice(0, MAX_INSTRUCTOR_MATCHES);
    if (matches.length === 0) return [];

    const snaps = await Promise.all(
      matches.map((i) =>
        getDocs(query(sectionsCol(termCode), where('instructorId', '==', i.id)))
      )
    );
    const seen = new Set();
    const rows = [];
    for (const snap of snaps) {
      for (const d of snap.docs) {
        const row = mapSection(d.id, d.data());
        if (isRemovedSection(row)) continue;
        const key = String(row.class_number);
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push(row);
      }
    }
    rows.sort(bySubjectCatalog); // ORDER BY subject, catalog_number
    return rows;
  } catch (error) {
    logError('searchByInstructor', error);
    return [];
  }
};

// Get enrollment stats for a course
export const getCourseEnrollment = async (termCode, courseCode) => {
  try {
    const sections = (await getCourseSections(termCode, courseCode)) || [];
    return sections.map((s) => ({
      section_number: s.section_number,
      enrollment_cap: s.enrollment_cap,
      enrollment_total: s.enrollment_total,
      waitlist_cap: s.waitlist_cap,
      waitlist_total: s.waitlist_total,
      status: s.status,
      instructor: s.instructor,
    }));
  } catch (error) {
    logError('getCourseEnrollment', error);
    return [];
  }
};

// Get specific sections by class number via direct doc gets (section doc id
// IS the class number string — no queries, no composite indexes). Missing and
// removed sections drop out; input order is preserved for the survivors.
export const getSectionsByClassNumbers = async (termCode, classNumbers) => {
  try {
    if (!termCode || !Array.isArray(classNumbers) || classNumbers.length === 0) return [];
    const ids = [...new Set(classNumbers.map((n) => String(n)).filter(Boolean))];
    const snaps = await Promise.all(ids.map((id) => getDoc(doc(sectionsCol(termCode), id))));
    return snaps
      .filter((snap) => snap.exists())
      .map((snap) => mapSection(snap.id, snap.data()))
      .filter((row) => !isRemovedSection(row));
  } catch (error) {
    logError('getSectionsByClassNumbers', error);
    return [];
  }
};

// =============================================================================
// BUILDINGS & WALK TIME
// =============================================================================

export const fetchBuildings = async () => {
  try {
    const buildings = await loadBuildings();
    return [...buildings];
  } catch (error) {
    logError('fetchBuildings', error);
    return [];
  }
};

export const fetchWalkTime = async (fromBuilding, toBuilding) => {
  try {
    const [a, b] = await Promise.all([findBuilding(fromBuilding), findBuilding(toBuilding)]);
    if (!a || !b) return null;
    return calculateWalkTime(a, b);
  } catch (error) {
    logError('fetchWalkTime', error);
    return null;
  }
};

export const fetchWalkTimeFromHome = async (uid, buildingName) => {
  try {
    const home = await fetchUserPrimaryLocation(uid);
    if (!home || home.error) return null;
    const building = await findBuilding(buildingName);
    if (!building) return null;
    return calculateWalkTime(
      { name: home.label, latitude: home.latitude, longitude: home.longitude },
      building
    );
  } catch (error) {
    logError('fetchWalkTimeFromHome', error);
    return null;
  }
};

// =============================================================================
// USER PROFILE
// =============================================================================

const resolveUid = (uid) => uid || (auth.currentUser ? auth.currentUser.uid : null);

export const fetchUserProfile = async (uid) => {
  try {
    const userId = resolveUid(uid);
    if (!userId) return null;
    const snap = await getDoc(doc(db, 'users', userId));
    if (!snap.exists()) return { error: 'No profile found' }; // legacy server shape
    const d = snap.data();
    const minorsIds = Array.isArray(d.selectedMinors) ? d.selectedMinors : [];

    const profile = {
      user_id: userId,
      selected_program_id: d.selectedProgramId ?? null,
      selected_program2_id: d.selectedProgram2Id ?? null,
      selected_minors: minorsIds,
      selected_minors_parsed: minorsIds,
      graduation_year: d.graduationYear ?? '',
      class_year: d.classYear ?? '',
      is_honors: d.isHonors === true,
      is_athlete: d.isAthlete === true,
      selected_focus_id: d.selectedFocusId ?? null,
      privacy_policy_version: d.privacyPolicyVersion ?? null,
      privacy_policy_accepted_at: d.privacyPolicyAcceptedAt ?? null,
      terms_version: d.termsVersion ?? null,
      terms_accepted_at: d.termsAcceptedAt ?? null,
      data_sale_opt_out: d.dataSaleOptOut === true,
    };

    // Hydrate full program objects like the backend did (skip 'undecided' —
    // there is no such program doc; AppContext handles the sentinel itself)
    const [program, program2, minors] = await Promise.all([
      profile.selected_program_id && profile.selected_program_id !== 'undecided'
        ? progressLib.getProgramById(profile.selected_program_id)
        : Promise.resolve(null),
      profile.selected_program2_id
        ? progressLib.getProgramById(profile.selected_program2_id)
        : Promise.resolve(null),
      Promise.all(minorsIds.map((id) => progressLib.getProgramById(id))),
    ]);
    if (program) profile.program = program;
    if (program2) profile.program2 = program2;
    profile.minors = minors.filter(Boolean);
    return profile;
  } catch (error) {
    logError('fetchUserProfile', error);
    return null;
  }
};

// Save user profile. Sends ONLY fields the firestore.rules profile validator
// allows; graduationYear/classYear are coerced to strings (rules: optStr).
// options.isNew: the account was created a moment ago (sign-up), so there is
// no profile yet. The existence read is skipped, which also means the write
// is handed to Firestore before this function first yields: reads that start
// after the call see it, acknowledged or not.
export const saveUserProfile = async (uid, profileData, _authToken, options) => {
  try {
    const userId = resolveUid(uid);
    if (!userId) return null;
    const data = profileData || {};
    const payload = {
      updatedAt: serverTimestamp(),
    };
    // Program selections are include-when-provided: a partial save (e.g. the
    // push-token-only write from push.js) must NOT null the user's programs or
    // empty their minors under merge:true. Full-profile callers (AccountSetup,
    // ProfileScreen) always pass all three keys, so their writes are unchanged.
    if ('selectedProgramId' in data) {
      payload.selectedProgramId = data.selectedProgramId ?? null; // idRefOk allows null
    }
    if ('selectedProgram2Id' in data) {
      payload.selectedProgram2Id = data.selectedProgram2Id ?? null;
    }
    if ('selectedMinors' in data) {
      payload.selectedMinors = Array.isArray(data.selectedMinors) ? data.selectedMinors.slice(0, 20) : [];
    }
    // graduationYear/classYear are optional strings in the rules. Include them
    // ONLY when the caller provided the key — otherwise merge:true must leave
    // the stored value alone (callers that omit classYear must not wipe it).
    if (data.graduationYear !== undefined) {
      payload.graduationYear = String(data.graduationYear ?? '').slice(0, 10);
    }
    if (data.classYear !== undefined) {
      payload.classYear = String(data.classYear ?? '').slice(0, 12);
    }
    // Priority flags: rules type-check these as booleans. Include ONLY when the
    // caller passed a real boolean — `false` must be written (toggle OFF), but
    // undefined must be omitted so merge:true leaves the stored value alone.
    if (typeof data.isHonors === 'boolean') payload.isHonors = data.isHonors;
    if (typeof data.isAthlete === 'boolean') payload.isAthlete = data.isAthlete;
    // expoPushToken: optional string (rules: optStr <=300). Include ONLY when
    // provided as a non-empty string so merge:true leaves stored tokens alone.
    if (typeof data.expoPushToken === 'string' && data.expoPushToken) {
      payload.expoPushToken = data.expoPushToken.slice(0, 300);
    } else if (data.expoPushToken === null) {
      // An explicit null takes the phone off the account: seat alerts are
      // paused (seat-alerts-pause.js). The rules want a string when the key is
      // present, so it is removed, not written as null.
      payload.expoPushToken = deleteField();
    }
    // selectedFocusId: optional string (rules: optStr <=120 — a string when
    // present, so clearing must REMOVE the key via deleteField(), not write
    // null). Include when the key is present; undefined leaves the stored
    // value alone under merge:true.
    if ('selectedFocusId' in data) {
      payload.selectedFocusId = data.selectedFocusId == null
        ? deleteField()
        : String(data.selectedFocusId).slice(0, 120);
    }
    // privacyPolicyVersion: optional string (rules: optStr <=20). Include ONLY
    // when provided as a non-empty string, and stamp the acceptance moment
    // server-side — consent records must not trust the device clock.
    if (typeof data.privacyPolicyVersion === 'string' && data.privacyPolicyVersion) {
      payload.privacyPolicyVersion = data.privacyPolicyVersion.slice(0, 20);
      payload.privacyPolicyAcceptedAt = serverTimestamp();
    }
    // termsVersion: the Terms of Service acceptance stamp — identical
    // semantics to privacyPolicyVersion above.
    if (typeof data.termsVersion === 'string' && data.termsVersion) {
      payload.termsVersion = data.termsVersion.slice(0, 20);
      payload.termsAcceptedAt = serverTimestamp();
    }
    // dataSaleOptOut: the "Do not sell or share my personal information"
    // switch. `false` must be written explicitly (turning the opt-out OFF is
    // itself a recorded choice), so include on any real boolean, and stamp
    // when the choice was made server-side. Enforced at the export side by
    // backend/export-sale-data.js — the only sanctioned export path.
    if (typeof data.dataSaleOptOut === 'boolean') {
      payload.dataSaleOptOut = data.dataSaleOptOut;
      payload.dataSaleOptOutUpdatedAt = serverTimestamp();
    }
    const ref = doc(db, 'users', userId);
    // The existence check only decides whether to stamp createdAt. It is a
    // server read (RN has no persistent Firestore cache), so on a flaky
    // network it can fail while the WRITE would still succeed — and it used
    // to take the whole save down with it (lost focus/minor/flag saves).
    // createdAt is optional in the rules and merge:true never disturbs a
    // stored one, so on read failure just skip the stamp and save anyway.
    if (options && options.isNew) {
      payload.createdAt = serverTimestamp();
    } else {
      try {
        const existing = await getDoc(ref);
        if (!existing.exists()) {
          payload.createdAt = serverTimestamp();
        }
      } catch (e) {
        // Unknown existence — omit createdAt, proceed with the write.
      }
    }
    await setDoc(ref, payload, { merge: true });
    return { success: true };
  } catch (error) {
    logError('saveUserProfile', error);
    return null;
  }
};

// =============================================================================
// USER COURSES
// =============================================================================

export const fetchUserCourses = async (uid) => {
  try {
    const userId = resolveUid(uid);
    if (!userId) return [];
    return await progressLib.getUserCourses(userId);
  } catch (error) {
    logError('fetchUserCourses', error);
    return [];
  }
};

export const addUserCourse = async (uid, courseCode, grade, semester, _authToken) => {
  try {
    const userId = resolveUid(uid);
    if (!userId || !courseCode) return null;
    // Rules reject nulls and unknown keys — send only string fields present.
    const payload = { courseCode, status: 'completed' }; // backend always set 'completed'
    if (grade != null && grade !== '') payload.grade = String(grade);
    if (semester != null && semester !== '') payload.semester = String(semester);
    await setDoc(doc(db, 'users', userId, 'courses', courseCode), payload);
    return { success: true };
  } catch (error) {
    logError('addUserCourse', error);
    return null;
  }
};

export const removeUserCourse = async (uid, courseCode, _authToken) => {
  try {
    const userId = resolveUid(uid);
    if (!userId || !courseCode) return null;
    await deleteDoc(doc(db, 'users', userId, 'courses', courseCode));
    return { success: true };
  } catch (error) {
    logError('removeUserCourse', error);
    return null;
  }
};

// =============================================================================
// USER SCHEDULES (v1: ONE schedule per term — doc id IS the termCode)
// =============================================================================

// users/{uid}/schedules/{termCode} -> legacy schedule shape, or null when the
// user has no saved schedule for that term. THROWS on read errors so callers
// can distinguish "no schedule" from "couldn't read" — returning null on error
// let a later save silently overwrite an existing schedule.
export const fetchSchedule = async (uid, termCode) => {
  try {
    const userId = resolveUid(uid);
    if (!userId || !termCode) return null;
    const snap = await getDoc(doc(db, 'users', userId, 'schedules', String(termCode)));
    if (!snap.exists()) return null;
    const d = snap.data();
    return {
      name: d.name ?? '',
      term_code: d.termCode ?? String(termCode),
      section_ids: Array.isArray(d.sectionIds) ? d.sectionIds.map((s) => String(s)) : [],
    };
  } catch (error) {
    logError('fetchSchedule', error);
    throw error;
  }
};

// Save the term's schedule. Sends ONLY fields the firestore.rules schedule
// validator allows (name/termCode/sectionIds/createdAt/updatedAt). Rules
// reject null values — `name` is OMITTED when falsy, never sent as null;
// createdAt is only written on create (mirrors saveUserProfile).
// Schedule writes run one at a time. add/remove read the schedule and write
// it back; two of them at once (a "+" on a lecture then its lab, an Undo
// racing an add) would each write their own copy and one change would be
// lost. Every schedule write below waits for the one before it.
let scheduleChain = Promise.resolve();
const inScheduleQueue = (fn) => {
  const run = scheduleChain.then(fn, fn);
  scheduleChain = run.then(() => {}, () => {});
  run.then(scheduleChanged, () => {});
  return run;
};

// Told after every schedule write settles (whichever term, and whether or not
// it changed anything), so what is derived from a schedule can be rebuilt:
// the leave-by reminders set on the phone and the widget's snapshot
// (components/DeviceScheduleGate.js).
const scheduleListeners = new Set();
export const subscribeScheduleChanges = (listener) => {
  scheduleListeners.add(listener);
  return () => scheduleListeners.delete(listener);
};
function scheduleChanged() {
  scheduleListeners.forEach((listener) => {
    try { listener(); } catch (e) { /* a listener must not break a save */ }
  });
}

export const saveSchedule = (uid, termCode, sectionIds, name) =>
  inScheduleQueue(() => writeSchedule(uid, termCode, sectionIds, name));

// The write itself, for callers already inside the queue.
const writeSchedule = async (uid, termCode, sectionIds, name) => {
  try {
    const userId = resolveUid(uid);
    if (!userId || !termCode || !Array.isArray(sectionIds)) return null;
    // firestore.rules cap: sectionIds list <= 40. Fail loudly instead of
    // silently truncating — callers must enforce the cap with a user message.
    if (sectionIds.length > 40) return null;
    const payload = {
      termCode: String(termCode).slice(0, 12),
      sectionIds: sectionIds.slice(0, 40).map((s) => String(s)), // rules backstop: list <= 40
      updatedAt: serverTimestamp(),
    };
    if (name) payload.name = String(name).slice(0, 80);
    const ref = doc(db, 'users', userId, 'schedules', String(termCode));
    const existing = await getDoc(ref);
    if (!existing.exists()) {
      payload.createdAt = serverTimestamp();
    }
    await setDoc(ref, payload, { merge: true });
    return { success: true };
  } catch (error) {
    logError('saveSchedule', error);
    return null;
  }
};

export const deleteSchedule = async (uid, termCode) => {
  try {
    const userId = resolveUid(uid);
    if (!userId || !termCode) return null;
    await deleteDoc(doc(db, 'users', userId, 'schedules', String(termCode)));
    scheduleChanged();
    return { success: true };
  } catch (error) {
    logError('deleteSchedule', error);
    return null;
  }
};

// Add one section to the term's saved schedule (used by CourseDetailModal's
// quick-add, F-P3). Returns { added } | { already } | { full } | null (error).
export const addSectionToSchedule = (uid, termCode, classNumber) => inScheduleQueue(async () => {
  try {
    const userId = resolveUid(uid);
    if (!userId || !termCode || classNumber == null) return null;
    const current = (await fetchSchedule(userId, termCode)) || { section_ids: [] };
    const ids = current.section_ids.map(String);
    const num = String(classNumber);
    if (ids.includes(num)) return { already: true };
    if (ids.length >= 40) return { full: true };
    const res = await writeSchedule(userId, termCode, [...ids, num], current.name);
    return res ? { added: true } : null;
  } catch (error) {
    logError('addSectionToSchedule', error);
    return null;
  }
});

// The inverse, for a toast's Undo: { removed } | { absent } | null (failed).
export const removeSectionFromSchedule = (uid, termCode, classNumber) => inScheduleQueue(async () => {
  try {
    const userId = resolveUid(uid);
    if (!userId || !termCode || classNumber == null) return null;
    const current = (await fetchSchedule(userId, termCode)) || { section_ids: [] };
    const ids = current.section_ids.map(String);
    const num = String(classNumber);
    if (!ids.includes(num)) return { absent: true };
    const res = await writeSchedule(userId, termCode, ids.filter((id) => id !== num), current.name);
    return res ? { removed: true } : null;
  } catch (error) {
    logError('removeSectionFromSchedule', error);
    return null;
  }
});

// Empty the term's saved schedule ("Clear schedule"). The schedule doc and
// its name stay; seat watches are separate and untouched.
// { cleared: [the ids it held] } | null (failed).
export const clearSchedule = (uid, termCode) => inScheduleQueue(async () => {
  try {
    const userId = resolveUid(uid);
    if (!userId || !termCode) return null;
    const current = await fetchSchedule(userId, termCode);
    const ids = current ? current.section_ids.map(String) : [];
    if (!ids.length) return { cleared: [] };
    const res = await writeSchedule(userId, termCode, [], current.name);
    return res ? { cleared: ids } : null;
  } catch (error) {
    logError('clearSchedule', error);
    return null;
  }
});

// Put sections back, for the Undo of a clear: merged into whatever is saved
// now, so a class added since the clear is kept.
// { restored } | { full } | null (failed).
export const restoreSectionsToSchedule = (uid, termCode, classNumbers) => inScheduleQueue(async () => {
  try {
    const userId = resolveUid(uid);
    if (!userId || !termCode || !Array.isArray(classNumbers)) return null;
    const current = (await fetchSchedule(userId, termCode)) || { section_ids: [] };
    const ids = current.section_ids.map(String);
    const merged = [...ids, ...classNumbers.map(String).filter((n) => !ids.includes(n))];
    if (merged.length > 40) return { full: true };
    const res = await writeSchedule(userId, termCode, merged, current.name);
    return res ? { restored: true } : null;
  } catch (error) {
    logError('restoreSectionsToSchedule', error);
    return null;
  }
});

// =============================================================================
// WHAT-IF EXPLORER (lean program-requirement reads)
// =============================================================================

// Requirement rows WITHOUT the per-course doc joins — the what-if explorer
// sweeps 200+ programs and only needs codes + requirement structure for
// requirement-progress math (matching is by code; credits default to 3).
// getProgramCourses' full join would fire thousands of doc reads here.
// Session-cached: requirements only change on an admin ETL.
const _programReqCache = new Map();
export const fetchProgramRequirementRowsLean = async (programId) => {
  const key = String(programId);
  if (_programReqCache.has(key)) return _programReqCache.get(key);
  try {
    const snap = await getDocs(collection(db, 'programs', key, 'requiredCourses'));
    const rows = snap.docs.map((d) => {
      const data = d.data();
      if (data.requirementType === 'subject_elective') {
        return {
          requirement_type: 'subject_elective',
          subject: data.subject || '',
          min_level: data.minLevel ?? null,
          count: data.count ?? 1,
        };
      }
      return {
        code: data.courseCode || d.id,
        credits: 3,
        requirement_type: data.requirementType || 'required',
        choice_group: data.choiceGroup ?? null,
        choose_count: data.chooseCount ?? null,
      };
    });
    _programReqCache.set(key, rows);
    return rows;
  } catch (error) {
    logError('fetchProgramRequirementRowsLean', error);
    return [];
  }
};

// =============================================================================
// FEEDBACK (write-only mailbox; rules: create-only, uid must match caller)
// =============================================================================

// type: 'bug' | 'data' | 'idea'; context: free-form origin tag (e.g. course
// code or screen name). Anonymous users may submit too — auth.currentUser is
// the source of truth for uid, matching the rules check.
export const submitFeedback = async ({ type, message, context } = {}) => {
  try {
    const uid = auth.currentUser?.uid;
    const msg = String(message || '').trim();
    if (!uid || msg.length < 3) return null;
    await addDoc(collection(db, 'feedback'), {
      uid,
      type: String(type || 'bug').slice(0, 20),
      message: msg.slice(0, 2000),
      context: String(context || '').slice(0, 200),
      createdAt: serverTimestamp(),
    });
    return { success: true };
  } catch (error) {
    logError('submitFeedback', error);
    return null;
  }
};

// What a retried signup save must not overwrite (PendingSaveBanner): the
// field names already on users/{uid}, and whether a quiz is saved.
// null when the read failed, so the caller retries instead of guessing.
export const fetchSignupSaveState = async (uid) => {
  try {
    const userId = resolveUid(uid);
    if (!userId) return null;
    const [profile, quiz] = await Promise.all([
      getDoc(doc(db, 'users', userId)),
      getDoc(doc(db, 'users', userId, 'private', 'quiz')),
    ]);
    // A cached copy may predate edits made since: no answer beats a stale one.
    if (profile.metadata?.fromCache || quiz.metadata?.fromCache) return null;
    return {
      profileKeys: profile.exists() ? Object.keys(profile.data() || {}) : [],
      hasQuiz: quiz.exists(),
    };
  } catch (error) {
    logError('fetchSignupSaveState', error);
    return null;
  }
};

// =============================================================================
// ACCOUNT DELETION (Profile > Delete account)
// =============================================================================

// Every collection under users/{uid} in firestore.rules. A collection added
// there must be added here, or deleting an account leaves it behind.
export const USER_SUBCOLLECTIONS = ['courses', 'locations', 'private', 'watches', 'schedules', 'plans'];

// Deletes everything the account owns: the docs under users/{uid}, its
// feedback reports, then the profile doc itself, last. Unlike the rest of
// this file it THROWS on any failure: a deletion must never report success
// with data left. Safe to run again after a partial failure.
// (A collection read that comes back empty from the offline cache rejects in
// firestore-guards, so being offline can't pass for "nothing to delete".)
export const deleteAllUserData = async (uid) => {
  const userId = resolveUid(uid);
  if (!userId) throw new Error('deleteAllUserData: not signed in');
  const snaps = await Promise.all([
    ...USER_SUBCOLLECTIONS.map((sub) => getDocs(collection(db, 'users', userId, sub))),
    getDocs(query(collection(db, 'feedback'), where('uid', '==', userId))),
  ]);
  // A list served from the offline cache may hold only some of the docs, so
  // it can't stand for "everything": refuse it rather than miss the rest.
  if (snaps.some((snap) => snap.metadata && snap.metadata.fromCache)) {
    throw new Error('deleteAllUserData: offline (cached list)');
  }
  const refs = [];
  USER_SUBCOLLECTIONS.forEach((sub, i) => {
    for (const d of snaps[i].docs) refs.push(doc(db, 'users', userId, sub, d.id));
  });
  for (const d of snaps[snaps.length - 1].docs) refs.push(doc(db, 'feedback', d.id));

  const results = await Promise.allSettled(refs.map((ref) => deleteDoc(ref)));
  const failed = results.filter((r) => r.status === 'rejected');
  if (failed.length) {
    logError('deleteAllUserData', failed[0].reason);
    throw new Error(`deleteAllUserData: ${failed.length} of ${refs.length} deletes failed`);
  }
  await deleteDoc(doc(db, 'users', userId));
};

// =============================================================================
// MULTI-YEAR PLANS (users/{uid}/plans/{termCode}) — F-P1
// =============================================================================
// firestore.rules validPlan: hasOnly ['termCode','courseCodes','createdAt',
// 'updatedAt'], courseCodes list <= 15. Course codes only — no sections; the
// schedule builder owns section-level choices for the registration term.

export const PLAN_TERM_CAP = 15;

// All plan docs -> { [termCode]: [courseCodes] }. THROWS on read errors: the
// add/remove helpers below rewrite a whole term from this, so "couldn't read"
// must never look like "no plans".
const readPlans = async (userId) => {
  const snap = await getDocs(collection(db, 'users', userId, 'plans'));
  const out = {};
  for (const d of snap.docs) {
    const data = d.data();
    out[data.termCode || d.id] = Array.isArray(data.courseCodes)
      ? data.courseCodes.map(String)
      : [];
  }
  return out;
};

// null when the read fails: the Planning page must be able to say "could not
// load your plan" instead of showing every semester as empty.
export const fetchPlansOrNull = async (uid) => {
  try {
    const userId = resolveUid(uid);
    if (!userId) return {};
    return await readPlans(userId);
  } catch (error) {
    logError('fetchPlans', error);
    return null;
  }
};

// Display read for callers that only decorate with the plan: {} on failure.
export const fetchPlans = async (uid) => (await fetchPlansOrNull(uid)) || {};

export const savePlan = async (uid, termCode, courseCodes) => {
  try {
    const userId = resolveUid(uid);
    if (!userId || !termCode || !Array.isArray(courseCodes)) return null;
    if (courseCodes.length > PLAN_TERM_CAP) return null; // rules cap — caller messages
    const ref = doc(db, 'users', userId, 'plans', String(termCode));
    const payload = {
      termCode: String(termCode).slice(0, 12),
      courseCodes: courseCodes.slice(0, PLAN_TERM_CAP).map((c) => String(c).slice(0, 20)),
      updatedAt: serverTimestamp(),
    };
    const existing = await getDoc(ref);
    if (!existing.exists()) payload.createdAt = serverTimestamp();
    await setDoc(ref, payload, { merge: true });
    return { success: true };
  } catch (error) {
    logError('savePlan', error);
    return null;
  }
};

// Returns { added } | { already } | { full } | null.
export const addCourseToPlan = async (uid, termCode, courseCode) => {
  try {
    const userId = resolveUid(uid);
    if (!userId || !termCode || !courseCode) return null;
    const plans = await readPlans(userId); // throws -> null below, nothing written
    const codes = plans[String(termCode)] || [];
    const norm = String(courseCode).trim().replace(/\s+/g, ' ').toUpperCase();
    if (codes.some((c) => c.toUpperCase() === norm)) return { already: true };
    if (codes.length >= PLAN_TERM_CAP) return { full: true };
    const res = await savePlan(userId, termCode, [...codes, norm]);
    return res ? { added: true } : null;
  } catch (error) {
    logError('addCourseToPlan', error);
    return null;
  }
};

export const removeCourseFromPlan = async (uid, termCode, courseCode) => {
  try {
    const userId = resolveUid(uid);
    if (!userId || !termCode || !courseCode) return null;
    const plans = await readPlans(userId); // throws -> null below, nothing written
    const codes = plans[String(termCode)] || [];
    const norm = String(courseCode).trim().replace(/\s+/g, ' ').toUpperCase();
    const next = codes.filter((c) => c.toUpperCase() !== norm);
    if (next.length === codes.length) return { success: true }; // nothing to remove
    const res = await savePlan(userId, termCode, next);
    return res ? { success: true } : null;
  } catch (error) {
    logError('removeCourseFromPlan', error);
    return null;
  }
};

// =============================================================================
// SEAT WATCHES (users/{uid}/watches/{classNumber})
// =============================================================================
// firestore.rules validWatch is keys().hasOnly(['termCode','classNumber',
// 'createdAt']) — NEVER send any other key, and NEVER null (optStr rejects it).
// Backend poller state lives in the separate admin-only watchPoller collection,
// so these docs stay exactly this shape and client re-writes always validate.

// All of the user's seat watches -> [{ class_number, term_code }], optionally
// narrowed to one term. Legacy docs without a termCode are kept (better a
// stale bell than a silently invisible watch).
export const fetchWatches = async (uid, termCode) => {
  try {
    const userId = resolveUid(uid);
    if (!userId) return [];
    const snap = await getDocs(collection(db, 'users', userId, 'watches'));
    const rows = snap.docs.map((d) => {
      const data = d.data() || {};
      return {
        class_number: String(data.classNumber ?? d.id),
        term_code: data.termCode != null ? String(data.termCode) : '',
      };
    });
    return termCode
      ? rows.filter((r) => !r.term_code || r.term_code === String(termCode))
      : rows;
  } catch (error) {
    logError('fetchWatches', error);
    return [];
  }
};

// Watch a section for open seats. Doc id IS the class number (same convention
// as terms/{t}/sections). Payload is EXACTLY the validator's allowlist.
// Told after every change to the watch list, so what the phone shows from it
// (the Android seat-watch widget, the Quick Settings tile's count) can follow.
const watchListeners = new Set();
export const subscribeWatchChanges = (listener) => {
  watchListeners.add(listener);
  return () => watchListeners.delete(listener);
};
function watchesChanged() {
  watchListeners.forEach((listener) => {
    try { listener(); } catch (e) { /* a listener must not break a save */ }
  });
}

export const addWatch = async (uid, termCode, classNumber) => {
  try {
    const userId = resolveUid(uid);
    const classNum = String(classNumber ?? '').slice(0, 12);
    if (!userId || !classNum || !termCode) return null;
    await setDoc(doc(db, 'users', userId, 'watches', classNum), {
      termCode: String(termCode).slice(0, 12),
      classNumber: classNum,
      createdAt: serverTimestamp(),
    });
    watchesChanged();
    return { success: true };
  } catch (error) {
    logError('addWatch', error);
    return null;
  }
};

export const removeWatch = async (uid, classNumber) => {
  try {
    const userId = resolveUid(uid);
    const classNum = String(classNumber ?? '');
    if (!userId || !classNum) return null;
    await deleteDoc(doc(db, 'users', userId, 'watches', classNum));
    watchesChanged();
    return { success: true };
  } catch (error) {
    logError('removeWatch', error);
    return null;
  }
};

// =============================================================================
// USER LOCATIONS (home, dorm, custom)
// =============================================================================

const mapLocation = (uid, docId, d) => ({
  user_id: uid,
  label: d.label || docId,
  address: d.address ?? '',
  latitude: d.latitude,
  longitude: d.longitude,
  is_primary: d.isPrimary ? 1 : 0,
});

export const fetchUserLocations = async (uid) => {
  try {
    const userId = resolveUid(uid);
    if (!userId) return [];
    const snap = await getDocs(collection(db, 'users', userId, 'locations'));
    const rows = snap.docs.map((d) => mapLocation(userId, d.id, d.data()));
    // ORDER BY is_primary DESC, label
    rows.sort(
      (a, b) => b.is_primary - a.is_primary || String(a.label).localeCompare(String(b.label))
    );
    return rows;
  } catch (error) {
    logError('fetchUserLocations', error);
    return [];
  }
};

export const fetchUserPrimaryLocation = async (uid) => {
  try {
    const userId = resolveUid(uid);
    if (!userId) return null;
    const snap = await getDocs(
      query(collection(db, 'users', userId, 'locations'), where('isPrimary', '==', true))
    );
    if (snap.empty) return { error: 'No primary location set' }; // legacy server shape
    const d = snap.docs[0];
    return mapLocation(userId, d.id, d.data());
  } catch (error) {
    logError('fetchUserPrimaryLocation', error);
    return null;
  }
};

export const setUserLocation = async (uid, label, address, latitude, longitude, isPrimary, _authToken) => {
  try {
    const userId = resolveUid(uid);
    const lat = Number(latitude);
    const lon = Number(longitude);
    if (!userId || !label || !Number.isFinite(lat) || !Number.isFinite(lon)) return null;

    // If setting as primary, unset any existing primary first (like backend)
    if (isPrimary) {
      const primaries = await getDocs(
        query(collection(db, 'users', userId, 'locations'), where('isPrimary', '==', true))
      );
      await Promise.all(
        primaries.docs
          .filter((d) => d.id !== label)
          .map((d) => updateDoc(d.ref, { isPrimary: false }))
      );
    }

    await setDoc(doc(db, 'users', userId, 'locations', label), {
      label: String(label).slice(0, 60),
      address: String(address ?? '').slice(0, 300),
      latitude: lat,
      longitude: lon,
      isPrimary: !!isPrimary,
    });
    return { success: true };
  } catch (error) {
    logError('setUserLocation', error);
    return null;
  }
};

export const setUserDorm = async (uid, dormName, _authToken) => {
  try {
    const dorm = await findBuilding(dormName);
    if (!dorm) return { error: 'Dorm not found' }; // legacy server shape
    const result = await setUserLocation(uid, 'My Dorm', dorm.address, dorm.latitude, dorm.longitude, true);
    if (!result) return null;
    return { success: true, dorm };
  } catch (error) {
    logError('setUserDorm', error);
    return null;
  }
};

// =============================================================================
// RIASEC QUIZ
// =============================================================================

export const saveQuizResults = async (uid, quizData, _authToken) => {
  try {
    const userId = resolveUid(uid);
    if (!userId) return null;
    const data = quizData || {};
    if (!data.scores || typeof data.scores !== 'object') return null; // server 400'd
    const payload = {
      scores: data.scores,
      profileName: String(data.profileName ?? '').slice(0, 60),
      answers: data.answers && typeof data.answers === 'object' && !Array.isArray(data.answers)
        ? data.answers
        : {},
      schedulingPrefs:
        data.schedulingPrefs && typeof data.schedulingPrefs === 'object' ? data.schedulingPrefs : {},
      createdAt: serverTimestamp(),
    };
    if (typeof data.code === 'string') payload.code = data.code.slice(0, 12);
    await setDoc(doc(db, 'users', userId, 'private', 'quiz'), payload);
    return { success: true };
  } catch (error) {
    logError('saveQuizResults', error);
    return null;
  }
};

export const fetchQuizResults = async (uid) => {
  try {
    const userId = resolveUid(uid);
    if (!userId) return null;
    const snap = await getDoc(doc(db, 'users', userId, 'private', 'quiz'));
    if (!snap.exists()) return { error: 'No quiz results found' }; // legacy server shape
    const d = snap.data();
    return {
      user_id: userId,
      scores: d.scores || {},
      code: d.code ?? null,
      profile_name: d.profileName ?? '',
      answers: d.answers || {},
      scheduling_prefs: d.schedulingPrefs || {},
      created_at: d.createdAt ?? null,
    };
  } catch (error) {
    logError('fetchQuizResults', error);
    return null;
  }
};

// Base recommendations for a RIASEC code
export const fetchQuizRecommendations = async (code) => {
  try {
    return await progressLib.getRecommendationsForCode(String(code || '').toUpperCase());
  } catch (error) {
    logError('fetchQuizRecommendations', error);
    return [];
  }
};

// Single focus-area doc by id — restores the saved selection at boot (B10).
// Same legacy shape as getFocusAreasForProgram rows; null when missing.
export const fetchFocusAreaById = async (focusId) => {
  try {
    if (focusId == null || focusId === '') return null;
    const snap = await getDoc(doc(db, 'focusAreas', String(focusId)));
    if (!snap.exists()) return null;
    const data = snap.data();
    const riasecMap = data.riasec && typeof data.riasec === 'object' ? data.riasec : {};
    return {
      id: snap.id,
      program_id: data.programId ?? null,
      name: data.name ?? '',
      description: data.description ?? null,
      riasec: Object.entries(riasecMap).map(([dimension, weight]) => ({ dimension, weight })),
      courses: Array.isArray(data.courses) ? data.courses : [],
    };
  } catch (error) {
    logError('fetchFocusAreaById', error);
    return null;
  }
};

// Ranked focus areas for a program. Server behavior: no uid, or no quiz
// results -> unranked list (no fitScore key); else ranked by RIASEC fit.
export const fetchQuizFocusAreas = async (programId, uid) => {
  try {
    if (!uid) return await progressLib.getFocusAreasForProgram(programId);
    const quiz = await fetchQuizResults(uid);
    if (!quiz || quiz.error || !quiz.scores) {
      return await progressLib.getFocusAreasForProgram(programId);
    }
    return await progressLib.getRankedFocusAreas(programId, quiz.scores);
  } catch (error) {
    logError('fetchQuizFocusAreas', error);
    return [];
  }
};

// Enriched recommendations with feasibility data (replicates the server-side
// sort: feasible first, then original rank)
export const fetchEnrichedRecommendations = async (code, uid, gradYear) => {
  try {
    const enriched = await progressLib.getEnrichedRecommendations(
      String(code || '').toUpperCase(),
      resolveUid(uid),
      gradYear || ''
    );
    enriched.sort((a, b) => {
      if (a.feasible !== b.feasible) return a.feasible ? -1 : 1;
      return (a.rank || 99) - (b.rank || 99);
    });
    return enriched;
  } catch (error) {
    logError('fetchEnrichedRecommendations', error);
    return [];
  }
};

// =============================================================================
// DEGREE / CORE PROGRESS
// =============================================================================

export const fetchDegreeProgress = async (uid, programId) => {
  try {
    const userId = resolveUid(uid);
    if (!userId) return null;
    return await progressLib.getDegreeProgress(userId, programId);
  } catch (error) {
    logError('fetchDegreeProgress', error);
    return null;
  }
};

export const fetchUserCoreProgress = async (uid, school) => {
  try {
    const userId = resolveUid(uid);
    if (!userId) return null;
    return await progressLib.getUserCoreProgress(userId, school || null);
  } catch (error) {
    logError('fetchUserCoreProgress', error);
    return null;
  }
};

export const fetchCoreAreas = async (school) => {
  try {
    return school
      ? await progressLib.getCoreAreasForSchool(school)
      : await progressLib.getCoreAreas();
  } catch (error) {
    logError('fetchCoreAreas', error);
    return null;
  }
};
