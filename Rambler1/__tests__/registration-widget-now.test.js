// registration-widget-now.test.js — the JS twin of the iOS registration
// widget's Swift core. The Swift tests' cases (targets/widget-core-tests/
// RegistrationTests.swift), replayed against the shared fixture.
import fixtureFile from './fixtures/registration-snapshot-v1.json';
import { registrationContent, registrationDisplay, whenLong, daysUntil, OPEN_DAYS } from '../registration-widget-now';

const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
// The fixture's instant is 10:00 AM in Chicago. Written here as 10:00 AM on
// the machine running the tests, so they hold in any time zone.
const fixture = { ...fixtureFile, opensAt: at(2027, 4, 14, 10, 0).toISOString() };
const display = (now, snapshot = fixture) => registrationDisplay(registrationContent(snapshot, now), now);
const TERM = { code: '1276', label: 'Fall 2027' };

describe('which state', () => {
  it('before it opens, then open for a week, then over', () => {
    expect(registrationContent(fixture, at(2027, 4, 14, 9, 59)).kind).toBe('upcoming');
    expect(registrationContent(fixture, at(2027, 4, 14, 10, 0)).kind).toBe('open');
    expect(registrationContent(fixture, at(2027, 4, 21, 9, 59)).kind).toBe('open');
    expect(registrationContent(fixture, at(2027, 4, 21, 10, 0))).toEqual({ kind: 'over', termLabel: 'Fall 2027' });
    expect(OPEN_DAYS).toBe(7);
  });

  it('every other state is named', () => {
    const now = at(2027, 3, 1, 9, 0);
    expect(registrationContent(null, now)).toEqual({ kind: 'signedOut' });
    expect(registrationContent('unreadable', now)).toEqual({ kind: 'needsApp' });
    expect(registrationContent({ ...fixture, v: 2 }, now)).toEqual({ kind: 'needsApp' });
    expect(registrationContent({ v: 1, term: TERM, opensAt: null, source: null, classes: [] }, now)).toEqual({ kind: 'noTime' });
  });
});

describe('the words', () => {
  it('weeks out it counts days and says how many classes may be full', () => {
    const d = display(at(2027, 4, 2, 9, 0));
    expect(d).toMatchObject({
      kind: 'info',
      eyebrow: 'REGISTRATION',
      term: 'Fall 2027',
      headline: 'In 12 days',
      when: 'Wed, Apr 14 at 10:00 AM',
      isEstimate: false,
      summary: '5 classes, 3 may be full',
      summaryWarns: true,
      estimateNote: null, // the student's own time
    });
  });

  it('the list gives the class number and marks only the risky ones', () => {
    expect(display(at(2027, 4, 2, 9, 0)).rows).toEqual([
      { classNumber: '4821', label: 'COMP 271 · 002', risk: 'full' },
      { classNumber: '4822', label: 'COMP 271 · 02L', risk: 'full' },
      { classNumber: '2718', label: 'MATH 162 · 001', risk: 'tight' },
      { classNumber: '3301', label: 'PHIL 130 · 004', risk: null }, // "open" needs no mark
      { classNumber: '3120', label: 'UCWR 110 · 012', risk: null },
    ]);
  });

  it('the day before and the day of', () => {
    expect(display(at(2027, 4, 13, 8, 0)).headline).toBe('Tomorrow');
    expect(display(at(2027, 4, 13, 22, 0)).headline).toBe('Tomorrow');
    expect(display(at(2027, 4, 14, 7, 30)).headline).toBe('Today');
  });

  it('once open it says so and keeps the list', () => {
    const d = display(at(2027, 4, 14, 10, 5));
    expect(d).toMatchObject({
      eyebrow: 'REGISTRATION OPEN',
      headline: 'Open now',
      when: 'Since Wed, Apr 14 at 10:00 AM',
      summary: '5 classes to register',
      summaryWarns: false, // "may be full" is over once it is open
      estimateNote: null,
    });
    expect(d.rows).toHaveLength(5);
  });

  it('an estimate is flagged, and counts are worded for one and none', () => {
    const opensAt = at(2027, 4, 14, 10, 0).toISOString();
    const one = { code: 'COMP 271', title: '', section: '', classNumber: '', risk: null };
    const d = display(at(2027, 4, 2, 9, 0), { v: 1, term: TERM, opensAt, source: 'estimate', classes: [one] });
    expect(d).toMatchObject({ isEstimate: true, estimateNote: 'Estimate. Check LOCUS.', summary: '1 class', summaryWarns: false });
    // Only the course is planned: no class number, no section.
    expect(d.rows).toEqual([{ classNumber: '', label: 'COMP 271', risk: null }]);

    const none = display(at(2027, 4, 2, 9, 0), { v: 1, term: TERM, opensAt, source: 'yours', classes: [] });
    expect(none.summary).toBe('No classes planned yet');
  });

  it('every message says what to do', () => {
    const now = at(2027, 3, 1, 9, 0);
    expect(display(now, null).detail).toBe('Open the app and sign in to see when you register.');
    expect(display(now, 'unreadable').detail).toBe('Open the app to refresh your registration time.');
    expect(display(now, { v: 1, term: TERM, opensAt: null, source: null, classes: [] }).detail)
      .toBe('Add your class year or your registration time in Profile.');
    expect(display(at(2027, 5, 1, 9, 0)).detail)
      .toBe('Fall 2027 registration week is over. Open the app for the next one.');
  });

  it('nothing the widget says has a dash in it', () => {
    const moments = [at(2027, 4, 2, 9), at(2027, 4, 13, 8), at(2027, 4, 14, 7, 30), at(2027, 4, 14, 10, 5), at(2027, 5, 1, 9)];
    for (const now of moments) {
      const d = display(now);
      const said = JSON.stringify(d);
      expect(said).not.toMatch(/[—–]/);
    }
  });

  it('dates and day counts read the way the app writes them', () => {
    expect(whenLong(at(2027, 4, 14, 16, 0))).toBe('Wed, Apr 14 at 4:00 PM');
    expect(daysUntil(at(2027, 4, 14, 10), at(2027, 4, 14, 23))).toBe('Today');
    expect(daysUntil(at(2027, 4, 14, 10), at(2027, 4, 13, 23, 59))).toBe('Tomorrow');
    expect(daysUntil(at(2027, 4, 14, 10), at(2027, 4, 2, 9))).toBe('In 12 days');
  });
});
