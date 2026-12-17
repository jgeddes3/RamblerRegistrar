// scan-import.test.js — from the text of a LOCUS page to classes and a
// registration time the student can confirm.
import { interpretScan, addScannedSections, addedSummary } from '../scan-import';

const FALL = { code: '1266', label: 'Fall 2026' };
const SPRING = { code: '1272', label: 'Spring 2027' };
const NOW = new Date(2026, 9, 20); // Oct 20 2026

const sec = (class_number, subject, catalog_number, section_number) => ({ class_number, subject, catalog_number, section_number });
const COMP170 = sec('3119', 'COMP', '170', '001');
const COMP170_B = sec('3382', 'COMP', '170', '002');
const MATH131 = sec('4021', 'MATH', '131', '002');

// What each term holds: { termCode: [sections] }.
const makeApi = (byTerm) => ({
  getSectionsByClassNumbers: jest.fn(async (term, ids) =>
    (byTerm[term] || []).filter((s) => ids.includes(s.class_number))),
  getCourseSections: jest.fn(async (term, code) =>
    (byTerm[term] || []).filter((s) => `${s.subject} ${s.catalog_number}` === code)),
});

const PAGE = `COMP 170 - Introduction to Programming
3119 001 LEC TuTh 1:00PM - 2:15PM
MATH 131 - Applied Calculus I
4021 002 LEC MoWeFr 9:20AM - 10:10AM`;

describe('interpretScan', () => {
  test('finds the classes on the page in the term that has them', async () => {
    const api = makeApi({ 1272: [COMP170, COMP170_B, MATH131] });
    const found = await interpretScan({ text: PAGE, terms: [FALL, SPRING], api, now: NOW });
    expect(found.state).toBe('found');
    expect(found.classes.term).toEqual(SPRING);
    expect(found.classes.matches.map((m) => m.section.class_number)).toEqual(['3119', '4021']);
    expect(found.appointment).toBeNull();
  });

  test('a page that names its term is looked up in that term only', async () => {
    const api = makeApi({ 1266: [COMP170], 1272: [COMP170, MATH131] });
    const found = await interpretScan({ text: `2026 Fall\n${PAGE}`, terms: [FALL, SPRING], api, now: NOW });
    expect(found.classes.term).toEqual(FALL);
    expect(found.classes.matches.map((m) => m.section.class_number)).toEqual(['3119']);
    expect(api.getSectionsByClassNumbers).toHaveBeenCalledTimes(1);
    expect(api.getSectionsByClassNumbers.mock.calls[0][0]).toBe('1266');
  });

  test('a page that names no term goes to the term more of its classes match', async () => {
    const api = makeApi({ 1266: [COMP170], 1272: [COMP170, MATH131] });
    const found = await interpretScan({ text: PAGE, terms: [FALL, SPRING], api, now: NOW });
    expect(found.classes.term).toEqual(SPRING);
  });

  test('on a tie the later term wins: that is the one being registered for', async () => {
    const api = makeApi({ 1266: [COMP170, MATH131], 1272: [COMP170, MATH131] });
    const found = await interpretScan({ text: PAGE, terms: [FALL, SPRING], api, now: NOW });
    expect(found.classes.term).toEqual(SPRING);
  });

  test('a term named on the page that the student has no schedule in is not forced', async () => {
    const api = makeApi({ 1272: [COMP170, MATH131] });
    const found = await interpretScan({ text: `Fall 2025\n${PAGE}`, terms: [FALL, SPRING], api, now: NOW });
    expect(found.classes.term).toEqual(SPRING);
  });

  test('a course named without a readable section is reported as unsure', async () => {
    const api = makeApi({ 1272: [COMP170, COMP170_B] });
    const found = await interpretScan({ text: 'COMP 170 Introduction to Programming', terms: [SPRING], api, now: NOW });
    expect(found.classes.matches).toEqual([]);
    expect(found.classes.unsure).toEqual([{ code: 'COMP 170', count: 2 }]);
  });

  test('reads a registration time, and which term it is for', async () => {
    const page = 'Enrollment Appointments\nSpring 2027\nNovember 9, 2026 9:30AM December 20, 2026 11:59PM';
    const found = await interpretScan({ text: page, terms: [FALL, SPRING], api: makeApi({}), now: NOW });
    expect(found).toEqual({
      state: 'found',
      classes: null,
      appointment: { opensAt: new Date(2026, 10, 9, 9, 30), termCode: '1272', termLabel: 'Spring 2027' },
    });
  });

  test('a registration time on a page that names no term is for the next term to register for', async () => {
    const page = 'Appointment begins 11/09/2026 9:30AM';
    const found = await interpretScan({ text: page, terms: [FALL, SPRING], api: makeApi({}), now: NOW });
    expect(found.appointment.termCode).toBe('1272');
  });

  test('nothing readable is "nothing", and looks nothing up', async () => {
    const api = makeApi({ 1272: [COMP170] });
    expect(await interpretScan({ text: 'a photo of a cat', terms: [SPRING], api, now: NOW })).toEqual({ state: 'nothing' });
    expect(await interpretScan({ text: '', terms: [SPRING], api, now: NOW })).toEqual({ state: 'nothing' });
    expect(api.getCourseSections).not.toHaveBeenCalled();
  });

  test('course-shaped words that match no real class are "nothing"', async () => {
    const api = makeApi({ 1272: [COMP170] });
    expect(await interpretScan({ text: 'FLAT 204 and BLOCK 1234', terms: [SPRING], api, now: NOW })).toEqual({ state: 'nothing' });
  });

  test('a lookup that fails is "failed", not "nothing"', async () => {
    const api = makeApi({});
    api.getCourseSections.mockResolvedValue(null);
    expect(await interpretScan({ text: PAGE, terms: [SPRING], api, now: NOW })).toEqual({ state: 'failed' });
  });

  test('never throws', async () => {
    const api = { getSectionsByClassNumbers: jest.fn(async () => { throw new Error('offline'); }), getCourseSections: jest.fn() };
    expect(await interpretScan({ text: PAGE, terms: [SPRING], api, now: NOW })).toEqual({ state: 'failed' });
    expect(await interpretScan()).toEqual({ state: 'nothing' });
  });
});

describe('addScannedSections', () => {
  test('adds each one and says which were already there', async () => {
    const api = { addSectionToSchedule: jest.fn(async (uid, term, n) => (n === '4021' ? { already: true } : { added: true })) };
    const did = await addScannedSections({ uid: 'u1', termCode: '1272', sections: [COMP170, MATH131], api });
    expect(did).toEqual({ added: [COMP170], already: [MATH131], failed: [], full: false });
    expect(api.addSectionToSchedule.mock.calls).toEqual([['u1', '1272', '3119'], ['u1', '1272', '4021']]);
  });

  test('a save that fails is reported, and the rest still go', async () => {
    const api = { addSectionToSchedule: jest.fn(async (uid, term, n) => (n === '3119' ? null : { added: true })) };
    const did = await addScannedSections({ uid: 'u1', termCode: '1272', sections: [COMP170, MATH131], api });
    expect(did.added).toEqual([MATH131]);
    expect(did.failed).toEqual([COMP170]);
  });

  test('once the schedule is full it stops trying', async () => {
    const api = { addSectionToSchedule: jest.fn(async () => ({ full: true })) };
    const did = await addScannedSections({ uid: 'u1', termCode: '1272', sections: [COMP170, MATH131], api });
    expect(did).toEqual({ added: [], already: [], failed: [COMP170, MATH131], full: true });
    expect(api.addSectionToSchedule).toHaveBeenCalledTimes(1);
  });

  test('a throwing save is a failed one, not a crash', async () => {
    const api = { addSectionToSchedule: jest.fn(async () => { throw new Error('offline'); }) };
    expect((await addScannedSections({ uid: 'u1', termCode: '1272', sections: [COMP170], api })).failed).toEqual([COMP170]);
    expect(await addScannedSections()).toEqual({ added: [], already: [], failed: [], full: false });
  });
});

describe('addedSummary', () => {
  const none = { added: [], already: [], failed: [], full: false };
  test('says what happened to each', () => {
    expect(addedSummary({ ...none, added: [COMP170, MATH131] }, 'Spring 2027')).toBe('2 classes added to your Spring 2027 schedule.');
    expect(addedSummary({ ...none, added: [COMP170], already: [MATH131] }, 'Spring 2027'))
      .toBe('1 class added to your Spring 2027 schedule. 1 was already on it.');
    expect(addedSummary({ ...none, failed: [COMP170] }, 'Spring 2027'))
      .toBe('1 class could not be added. Check your connection and try again.');
    expect(addedSummary({ ...none, failed: [COMP170, MATH131], full: true }, 'Spring 2027'))
      .toBe('2 classes did not fit: a schedule holds 40 sections.');
    expect(addedSummary(none, 'Spring 2027')).toBe('Nothing was added.');
  });
});
