// registration-plan.test.js — the classes to register for, in the order to
// try them, and the document the registration widget draws from.
//
// fixtures/registration-snapshot-v1.json is the contract with the Swift side
// (targets/widget-core-tests decodes the same file).
import fs from 'fs';
import path from 'path';
import {
  classesToRegister, orderForRegistration, buildRegistrationSnapshot, sameRegistrationSnapshot,
  REGISTRATION_SNAPSHOT_VERSION,
} from '../registration-plan';
import { resolveWindow } from '../registration-window';

const FIXTURE = path.join(__dirname, 'fixtures', 'registration-snapshot-v1.json');
const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);

// Getting ready for Fall 2027 (registration week assumed Mon Apr 12, 2027);
// this student's own time is Wed Apr 14 at 10:00 AM.
const NOW = at(2027, 3, 1);
const windowAt = (opensAt, now = NOW) => resolveWindow({
  termCode: '1276', saved: { termCode: '1276', opensAt: opensAt.toISOString() }, now,
});
const WINDOW = windowAt(at(2027, 4, 14, 10));

// Fill history from Fall 2026 registration (week of Mon Apr 13, 2026).
const row = (over) => ({ term_code: '1266', class: 'first-week', final_pct: 98, cap_changed: false, ...over });
const FILL = {
  'COMP 271': row({ class: 'day1-2', date_at_90: '2026-04-13' }), // 90% full on the Monday: full by Wednesday
  'MATH 162': row({ date_at_90: '2026-04-16' }),                  // 90% the morning after the slot: tight
  'PHIL 130': row({ class: 'steady', date_at_90: '2026-04-20' }), // a week later: open
  // UCWR 110 has no history: nothing to say.
};
const section = (n, subject, catalog, sec, title) => ({
  class_number: String(n), subject, catalog_number: catalog, section_number: sec, title,
});
const SECTIONS = [
  section(3301, 'PHIL', '130', '004', 'Philosophy & Persons'),
  section(3120, 'UCWR', '110', '012', 'Writing Seminar'),
  section(2718, 'MATH', '162', '001', 'Calculus II'),
  section(4821, 'COMP', '271', '002', 'Data Structures'),
  section(4822, 'COMP', '271', '02L', 'Data Structures Lab'),
];
const list = (over = {}) => classesToRegister({ sections: SECTIONS, fillRows: FILL, window: WINDOW, ...over });

describe('classesToRegister', () => {
  test('riskiest first: likely full, then tight, then the rest in schedule order', () => {
    expect(list().map((c) => [c.code, c.section, c.classNumber, c.risk])).toEqual([
      ['COMP 271', '002', '4821', 'full'],
      ['COMP 271', '02L', '4822', 'full'], // the lab is its own class number to enter
      ['MATH 162', '001', '2718', 'tight'],
      ['PHIL 130', '004', '3301', 'open'],
      ['UCWR 110', '012', '3120', null],
    ]);
    expect(list()[0]).toEqual({
      code: 'COMP 271', title: 'Data Structures', section: '002', classNumber: '4821', risk: 'full',
    });
  });

  test('the order does not reshuffle when the window opens', () => {
    const before = list().map((c) => c.classNumber);
    const opened = windowAt(at(2027, 4, 14, 10), at(2027, 4, 14, 10, 5));
    expect(opened.hasOpened).toBe(true);
    expect(list({ window: opened }).map((c) => c.classNumber)).toEqual(before);
    expect(list({ window: opened })[0].risk).toBe('full');
  });

  test('an earlier window changes the risks, and so the order', () => {
    // Monday at 9: before COMP 271 had filled.
    const early = list({ window: windowAt(at(2027, 4, 12, 9)) });
    expect(early.find((c) => c.code === 'COMP 271').risk).toBe('tight');
    expect(early.find((c) => c.code === 'MATH 162').risk).toBe('open');
  });

  test('no sections yet: the plan\'s course codes, without class numbers', () => {
    const fromPlan = list({ sections: [], planCodes: ['phil 130', 'COMP  271', 'COMP 271', '', null] });
    expect(fromPlan).toEqual([
      { code: 'COMP 271', title: '', section: '', classNumber: '', risk: 'full' },
      { code: 'PHIL 130', title: '', section: '', classNumber: '', risk: 'open' },
    ]);
  });

  test('sections win over the plan when both exist', () => {
    expect(list({ planCodes: ['HIST 101'] }).some((c) => c.code === 'HIST 101')).toBe(false);
  });

  test('no window, or no fill history: the classes in schedule order, no risks', () => {
    for (const over of [{ window: null }, { fillRows: null }]) {
      const out = list(over);
      expect(out.map((c) => c.classNumber)).toEqual(['3301', '3120', '2718', '4821', '4822']);
      expect(out.every((c) => c.risk === null)).toBe(true);
    }
  });

  test('nothing planned: an empty list', () => {
    expect(classesToRegister()).toEqual([]);
    expect(list({ sections: [], planCodes: [] })).toEqual([]);
  });

  test('orderForRegistration keeps ties in the order given', () => {
    const tagged = [{ id: 'a', risk: null }, { id: 'b', risk: 'tight' }, { id: 'c', risk: 'full' },
      { id: 'd', risk: 'open' }, { id: 'e', risk: 'full' }];
    expect(orderForRegistration(tagged).map((c) => c.id)).toEqual(['c', 'e', 'b', 'a', 'd']);
    expect(orderForRegistration(null)).toEqual([]);
  });
});

describe('buildRegistrationSnapshot', () => {
  const GENERATED = new Date(Date.UTC(2027, 2, 1, 15, 0, 0));
  const build = (over = {}) => buildRegistrationSnapshot({
    termCode: '1276', window: WINDOW, sections: SECTIONS, fillRows: FILL, now: GENERATED, ...over,
  });

  test('the snapshot is exactly the fixture the Swift tests decode', () => {
    const snapshot = build();
    // opensAt is an instant, and "Wed 10:00 AM" is a different instant in
    // each time zone, so the fixture holds Chicago's and the instant itself
    // is checked on its own line.
    expect(snapshot.opensAt).toBe(WINDOW.opensAt.toISOString());
    const comparable = { ...snapshot, opensAt: '2027-04-14T15:00:00.000Z' };
    if (process.env.UPDATE_WIDGET_FIXTURE === '1') {
      fs.writeFileSync(FIXTURE, `${JSON.stringify(comparable, null, 2)}\n`);
    }
    expect(comparable).toEqual(JSON.parse(fs.readFileSync(FIXTURE, 'utf8')));
    expect(snapshot.v).toBe(REGISTRATION_SNAPSHOT_VERSION);
  });

  test('the term, the time, and whether the time is the student\'s own', () => {
    expect(build()).toMatchObject({ term: { code: '1276', label: 'Fall 2027' }, source: 'yours' });
    const estimated = resolveWindow({ termCode: '1276', classYear: 'Junior', now: NOW });
    expect(build({ window: estimated })).toMatchObject({
      source: 'estimate', opensAt: estimated.opensAt.toISOString(),
    });
  });

  test('no window to plan against: no time, no risks, the classes still listed', () => {
    const snapshot = build({ window: null });
    expect(snapshot).toMatchObject({ opensAt: null, source: null });
    expect(snapshot.classes).toHaveLength(5);
    expect(snapshot.classes.every((c) => c.risk === null)).toBe(true);
  });

  test('nothing private goes in: only the time, not what it was worked out from', () => {
    const json = JSON.stringify(build({ window: { ...WINDOW, basis: 'earnedHours', uid: 'uid-123' } }));
    expect(json).not.toMatch(/uid-123|earnedHours|basis|classYear|hasOpened/);
  });

  test('sameRegistrationSnapshot ignores when it was made, and nothing else', () => {
    const a = build();
    expect(sameRegistrationSnapshot(a, build({ now: new Date(GENERATED.getTime() + 60000) }))).toBe(true);
    expect(sameRegistrationSnapshot(a, build({ sections: SECTIONS.slice(1) }))).toBe(false);
    expect(sameRegistrationSnapshot(a, null)).toBe(false);
    expect(sameRegistrationSnapshot(null, null)).toBe(true);
  });
});
