// The subject list decides which classes the app can show at all: a subject
// left out has no sections, and the app then says the course "may not be
// offered". Until 2026-12 the list held EDUC, which LOCUS does not have, and
// missed 35 subjects it does (the core writing course among them).
// Fakes only: no Chrome, no LOCUS, throwaway db path.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

process.env.LOCUS_DB_PATH = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rambler-subjects-')), 'test.db');
const { SUBJECTS } = require('../scraper-puppeteer');

test('every subject is a LOCUS subject code: 2 to 5 capital letters', () => {
  for (const subject of SUBJECTS) {
    assert.match(subject, /^[A-Z]{2,5}$/, `"${subject}" is not a subject code`);
  }
});

test('no subject is listed twice (a repeat is scraped twice)', () => {
  const repeats = SUBJECTS.filter((s, i) => SUBJECTS.indexOf(s) !== i);
  assert.deepEqual(repeats, []);
});

test('EDUC is gone: LOCUS has no such subject, Education is TLSC, CIEP and ELPS', () => {
  assert.ok(!SUBJECTS.includes('EDUC'));
  for (const subject of ['TLSC', 'CIEP', 'ELPS']) assert.ok(SUBJECTS.includes(subject), subject);
});

test('the university core and first-year subjects are covered', () => {
  for (const subject of ['UCWR', 'UCLR', 'UNIV', 'HONR']) assert.ok(SUBJECTS.includes(subject), subject);
});
