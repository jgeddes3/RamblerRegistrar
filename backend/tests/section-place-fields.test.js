// Where a section meets and who may take it. Run: npm test (from backend/)
//
// LOCUS lists Rome Center sections, dual-credit sections taught at partner
// high schools and adult-program sections under "Undergraduate". The scraper
// used to read the campus from a cell LOCUS had renamed (so it was always
// blank), saved every section as "In Person", and dropped the letter from a
// Rome section number (A03 became 03). The app could not tell any of them
// from an ordinary Chicago section.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

// Point db.js at a throwaway file BEFORE it is required; never touch locus.db.
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rambler-place-test-'));
process.env.LOCUS_DB_PATH = path.join(tmpDir, 'test.db');

const db = require('../db');
const { parseClassName, parseDetailFields } = require('../scraper-puppeteer');
const { sectionDoc } = require('../firestore-sync');

const TERM = '9998';
const section = (overrides) => ({
  subject: 'FNAR', catalog_number: '342', section_number: 'A03', class_number: '5002',
  title: 'Art in Rome', instructor: 'P. Alei', ...overrides,
});
const row = (classNumber) => db.getAllSections(TERM).find((s) => String(s.class_number) === classNumber);

before(async () => { await db.initDb(); });
after(() => { db.close(); fs.rmSync(tmpDir, { recursive: true, force: true }); });

test('parseClassName keeps the letter on a Rome section number', () => {
  assert.deepEqual(parseClassName('A03-LEC\nRegular'), { section_number: 'A03', component: 'LEC' });
  assert.deepEqual(parseClassName('001-LEC\nRegular'), { section_number: '001', component: 'LEC' });
  assert.deepEqual(parseClassName('01E-INT\nRegular'), { section_number: '01E', component: 'INT' });
  assert.deepEqual(parseClassName('700N-LEC'), { section_number: '700N', component: 'LEC' });
  assert.deepEqual(parseClassName('1WE-SEM'), { section_number: '1WE', component: 'SEM' });
  assert.deepEqual(parseClassName(''), { section_number: '', component: '' });
  assert.deepEqual(parseClassName(null), { section_number: '', component: '' });
});

test('parseDetailFields reads campus, location, mode, requirements and notes', () => {
  assert.deepEqual(
    parseDetailFields({
      campus: 'ROME', location: 'Rome Center Campus', mode: 'In person',
      requirements: 'Restricted to Rome Center students',
      notes: 'This class is restricted to Rome Center students.\n  This is an on-site class.',
    }),
    {
      campus: 'ROME', location: 'Rome Center Campus', instruction_mode: 'In person',
      requirements: 'Restricted to Rome Center students',
      notes: 'This class is restricted to Rome Center students. This is an on-site class.',
    },
  );
});

test('on a detail page, no requirements and no notes come back empty, not missing', () => {
  const out = parseDetailFields({ campus: 'LSC', location: 'Lake Shore Campus', mode: 'In person', requirements: null, notes: null });
  assert.equal(out.requirements, '');
  assert.equal(out.notes, '');
});

test('an absent campus, location or mode is left out so the old value is kept', () => {
  const out = parseDetailFields({ campus: null, location: '  ', mode: undefined, requirements: 'X', notes: null });
  assert.equal('campus' in out, false);
  assert.equal('location' in out, false);
  assert.equal('instruction_mode' in out, false);
});

test('a detail read saves where the section meets and who may take it', () => {
  db.insertSection(TERM, section({
    campus: 'ROME', location: 'Rome Center Campus', instruction_mode: 'In person',
    requirements: 'Restricted to Rome Center students', notes: 'On-site class.',
    enrollment_cap: 15, enrollment_total: 15,
  }));
  const r = row('5002');
  assert.equal(r.section_number, 'A03');
  assert.equal(r.campus, 'ROME');
  assert.equal(r.location, 'Rome Center Campus');
  assert.equal(r.instruction_mode, 'In person');
  assert.equal(r.requirements, 'Restricted to Rome Center students');
  assert.equal(r.notes, 'On-site class.');
});

test('a run whose detail read failed keeps the last location, mode, requirements and notes', () => {
  // The results list still gives the campus; the detail fields are absent.
  db.insertSection(TERM, section({ campus: 'ROME', instructor: 'A. Horn' }));
  const r = row('5002');
  assert.equal(r.instructor, 'A. Horn', 'list fields still update');
  assert.equal(r.campus, 'ROME');
  assert.equal(r.location, 'Rome Center Campus');
  assert.equal(r.instruction_mode, 'In person');
  assert.equal(r.requirements, 'Restricted to Rome Center students');
  assert.equal(r.notes, 'On-site class.');
  assert.equal(r.enrollment_cap, 15, 'enrollment is kept too');
});

test('a restriction or note LOCUS removed is cleared by the next good read', () => {
  db.insertSection(TERM, section({
    campus: 'ROME', location: 'Rome Center Campus', instruction_mode: 'In person',
    requirements: '', notes: '', enrollment_cap: 15, enrollment_total: 14,
  }));
  const r = row('5002');
  assert.equal(r.requirements, '');
  assert.equal(r.notes, '');
  assert.equal(r.location, 'Rome Center Campus');
});

test('an online section from the list alone is saved as Online; others wait for the detail page', () => {
  db.insertSection(TERM, section({ class_number: '4958', section_number: '700N', campus: 'ONLN', instruction_mode: 'Online' }));
  db.insertSection(TERM, section({ class_number: '1058', section_number: '101', campus: 'LSC' }));
  assert.equal(row('4958').instruction_mode, 'Online');
  assert.equal(row('1058').instruction_mode, '');
  assert.equal(row('1058').campus, 'LSC');
});

test('the Firestore document carries the new fields and the section dates', () => {
  const { payload, clearFields } = sectionDoc({
    term_code: '1272', subject: 'FNAR', catalog_number: '342', section_number: 'A03', class_number: '5002',
    title: 'Art in Rome', status: 'Wait List', campus: 'ROME', location: 'Rome Center Campus',
    instruction_mode: 'In person', requirements: 'Restricted to Rome Center students', notes: 'On-site class.',
    start_date: '01/18/2027', end_date: '04/29/2027', meeting_days: 'We',
    meeting_time_start: '9:00AM', meeting_time_end: '12:00PM', room: 'TBA', building: 'TBA', instructor: 'P. Alei',
  });
  assert.equal(payload.sectionNumber, 'A03');
  assert.equal(payload.campus, 'ROME');
  assert.equal(payload.location, 'Rome Center Campus');
  assert.equal(payload.requirements, 'Restricted to Rome Center students');
  assert.equal(payload.notes, 'On-site class.');
  assert.equal(payload.instructionMode, 'In person');
  assert.equal(payload.startDate, '01/18/2027');
  assert.equal(payload.endDate, '04/29/2027');
  assert.deepEqual(clearFields, []);
});

test('a section with no requirements, notes or dates lists them for clearing', () => {
  const { payload, clearFields } = sectionDoc({
    term_code: '1272', subject: 'COMP', catalog_number: '170', section_number: '001', class_number: '3119',
    title: 'Intro', status: 'Open', campus: 'LSC', location: 'Lake Shore Campus', instruction_mode: 'In person',
    requirements: '', notes: '', start_date: '', end_date: '', meeting_days: 'TuTh',
    meeting_time_start: '1:00PM', meeting_time_end: '2:15PM', room: 'Cuneo 101', building: 'Cuneo', instructor: 'A. L.',
  });
  assert.deepEqual([...clearFields].sort(), ['endDate', 'notes', 'requirements', 'startDate']);
  assert.equal('requirements' in payload, false);
});
