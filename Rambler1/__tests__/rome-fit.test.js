// rome-fit.test.js — "Should I apply to Rome?": which remaining requirements
// a Rome class can meet, and what that means for graduation.
// RNTL v14: render() and fireEvent are ASYNC — always await them.
import React from 'react';
import { Linking } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { romeCourses, romeFit, fitVerdict, ROME_MIN_CLASSES } from '../rome-fit';
import { upcomingRomeDeadlines, ROME_RULES } from '../rome-center';

const rome = (subject, catalog, title, extra = {}) => ({
  class_number: `${subject}${catalog}${extra.section_number || '01'}`, subject, catalog_number: catalog,
  section_number: '01', title, building: 'TBA', room: 'TBA', status: 'Open', ...extra,
});
const ROME_SECTIONS = [
  rome('PHIL', '181', 'Ethics'),
  rome('PHIL', '181', 'Ethics', { section_number: '02' }),
  rome('THEO', '107', 'Introduction to Religious Studies'),
  rome('FNAR', '342', 'Art in Rome', { section_number: '03' }),
  rome('HIST', '101', 'Western Ideas & Institutions to 17th Century'),
  rome('ENVS', '101', 'The Scientific Basis of Environmental Issues'),
  // a Chicago section of a course Rome also offers: not a Rome course
  rome('COMP', '170', 'Intro to Programming', { section_number: '001', building: 'Cuneo Hall' }),
];
const COURSES = romeCourses(ROME_SECTIONS);

describe('romeCourses', () => {
  test('one row per Rome course, sorted, Chicago sections left out', () => {
    expect(COURSES.map((c) => c.code)).toEqual(['ENVS 101', 'FNAR 342', 'HIST 101', 'PHIL 181', 'THEO 107']);
    expect(COURSES.find((c) => c.code === 'PHIL 181').title).toBe('Ethics');
    expect(romeCourses(null)).toEqual([]);
  });
});

const progress = (remaining, extra = {}) => ({ requirementsUnknown: false, remaining, ...extra });
const CORE = {
  areas: [
    { id: 1, name: 'Ethics', status: 'incomplete', courseOptions: [{ course_code: 'PHIL 181' }, { course_code: 'THEO 185' }] },
    { id: 2, name: 'Historical Knowledge', status: 'completed', courseOptions: [{ course_code: 'HIST 101' }] },
    { id: 3, name: 'Quantitative Analysis', status: 'incomplete', courseOptions: [{ course_code: 'MATH 131' }] },
    { id: 4, name: 'Scientific Literacy', status: 'waived', courseOptions: [{ course_code: 'ENVS 101' }] },
  ],
};

describe('romeFit', () => {
  test('a required course Rome offers is a match; one it does not offer is not', () => {
    const fit = romeFit({
      programs: [{ name: 'History BA', progress: progress([{ code: 'HIST 101' }, { code: 'HIST 299' }]) }],
      core: null, courses: COURSES,
    });
    expect(fit.count).toBe(1);
    expect(fit.matches[0]).toMatchObject({ need: 'HIST 101', from: 'History BA' });
    expect(fit.known).toBe(true);
  });

  test('a "choose from" group counts once, however many of its options Rome offers', () => {
    const fit = romeFit({
      programs: [{
        name: 'Philosophy BA',
        progress: progress([
          { code: 'PHIL 181', choice_group: 7, choice_note: 'Choose 1:' },
          { code: 'THEO 107', choice_group: 7, choice_note: 'Choose 1:' },
          { code: 'PHIL 999', choice_group: 7, choice_note: 'Choose 1:' },
          { code: 'PHIL 300', choice_group: 8, choice_note: 'Choose 2:' }, // nothing in Rome
        ]),
      }],
      courses: COURSES,
    });
    expect(fit.count).toBe(1);
    expect(fit.matches[0].need).toBe('Choose 1');
    expect(fit.matches[0].courses.map((c) => c.code)).toEqual(['PHIL 181', 'THEO 107']);
  });

  test('"any PHIL course" rows are not checked', () => {
    const fit = romeFit({
      programs: [{ name: 'X', progress: progress([{ code: 'PHIL 181', is_placeholder: true, name: 'Any PHIL course' }]) }],
      courses: COURSES,
    });
    expect(fit.count).toBe(0);
  });

  test('core areas still open count once each; completed and waived areas do not', () => {
    const fit = romeFit({ programs: [], core: CORE, courses: COURSES });
    expect(fit.matches.map((m) => m.need)).toEqual(['Ethics']);
    expect(fit.matches[0]).toMatchObject({ from: 'Core' });
    expect(fit.matches[0].courses.map((c) => c.code)).toEqual(['PHIL 181']);
  });

  test('a program whose requirements are not loaded, or could not be read, is named and not counted', () => {
    const fit = romeFit({
      programs: [
        { name: 'Italian Studies Minor', progress: progress([], { requirementsUnknown: true }) },
        { name: 'History BA', progress: null },
      ],
      core: null, courses: COURSES,
    });
    expect(fit).toMatchObject({ count: 0, known: false, unknown: ['Italian Studies Minor', 'History BA'] });
  });

  test('nothing to go on is not a crash', () => {
    expect(romeFit()).toEqual({ matches: [], count: 0, unknown: [], known: false });
  });
});

describe('fitVerdict', () => {
  test('four or more: a whole term of needed classes', () => {
    const v = fitVerdict(5, 'Spring 2027');
    expect(v.headline).toBe('5 of your remaining requirements have a Rome class in Spring 2027');
    expect(v.detail).toBe('A Rome term is 4 to 6 classes, so you could fill a Rome term with classes you need.');
  });
  test('one to three: says how many of the four would be electives', () => {
    expect(fitVerdict(1, 'Spring 2027').headline).toBe('1 of your remaining requirements has a Rome class in Spring 2027');
    expect(fitVerdict(1, 'Spring 2027').detail).toMatch(/so 3 of them would be electives/);
    expect(fitVerdict(ROME_MIN_CLASSES - 1, 'Spring 2027').detail).toMatch(/so 1 of them would be an elective/);
  });
  test('none: all electives', () => {
    const v = fitVerdict(0, 'Spring 2027');
    expect(v.headline).toBe('None of your remaining requirements has a Rome class in Spring 2027');
    expect(v.detail).toMatch(/all electives/);
  });
});

describe('application facts', () => {
  test('only deadlines still ahead are shown', () => {
    expect(upcomingRomeDeadlines(new Date(2026, 11, 17)).map((d) => d.text))
      .toEqual(['Fall 2027 and Summer 2027: apply by Mar 27, 2027']);
    expect(upcomingRomeDeadlines(new Date(2026, 8, 1))).toHaveLength(2);
    expect(upcomingRomeDeadlines(new Date(2027, 2, 27))).toHaveLength(1); // the day itself still counts
    expect(upcomingRomeDeadlines(new Date(2027, 2, 28))).toEqual([]);
  });
  test('no rule uses an em dash', () => {
    for (const rule of ROME_RULES) expect(rule).not.toMatch(/—/);
  });
});

// ---- the screen -------------------------------------------------------------------------
const mockRomeSections = jest.fn();
const mockDegree = jest.fn();
const mockCore = jest.fn();
jest.mock('../firestore-data', () => ({
  fetchRomeSections: (...a) => mockRomeSections(...a),
  fetchDegreeProgress: (...a) => mockDegree(...a),
  fetchUserCoreProgress: (...a) => mockCore(...a),
}));
const mockCtx = { current: {} };
jest.mock('../AppContext', () => ({ useAppContext: () => mockCtx.current }));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));

import RomeScreen from '../screens/RomeScreen';
import { __resetTermForTests } from '../term';
import { STUDENT_KIND_KEY, __resetStudentKindForTests } from '../student-kind';

const DEC_2026 = new Date(2026, 11, 17); // Fall 2026 in session, registering for Spring 2027

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.setSystemTime(DEC_2026);
  __resetTermForTests(DEC_2026);
  __resetStudentKindForTests();
  await AsyncStorage.clear();
  jest.clearAllMocks();
  mockCtx.current = {
    user: { uid: 'u1', isAnonymous: false },
    selectedProgram: { id: 12, name: 'History BA', school: 'CAS' }, selectedProgram2: null, selectedMinors: [],
  };
  mockRomeSections.mockImplementation(async (term) => (term === '1272' ? ROME_SECTIONS : []));
  mockDegree.mockResolvedValue(progress([{ code: 'HIST 101' }, { code: 'HIST 299' }]));
  mockCore.mockResolvedValue(CORE);
});
afterEach(() => jest.useRealTimers());

describe('Should I apply to Rome?', () => {
  test('says how many remaining requirements Rome covers, and which', async () => {
    await render(<RomeScreen />);
    await screen.findByText('2 of your remaining requirements have a Rome class in Spring 2027');
    expect(screen.getByText(/so 2 of them would be electives/)).toBeTruthy();
    expect(screen.getByText('HIST 101')).toBeTruthy();
    expect(screen.getByText('History BA')).toBeTruthy();
    expect(screen.getByText('Ethics')).toBeTruthy(); // the open core area
    expect(screen.getByText('All Rome courses in Spring 2027 (5)')).toBeTruthy();
    expect(mockCore).toHaveBeenCalledWith('u1', 'CAS');
  });

  test('a term with no Rome classes listed says so', async () => {
    await render(<RomeScreen />);
    await screen.findByText('No Rome classes are listed for Fall 2026 yet.');
  });

  test('shows the rules and the deadline still ahead, with a link to Loyola', async () => {
    const open = jest.spyOn(Linking, 'openURL').mockResolvedValue();
    await render(<RomeScreen />);
    await screen.findByText('Before you apply');
    expect(screen.getByText(/at least 12 Loyola credit hours, a 2.75 GPA/)).toBeTruthy();
    expect(screen.getByText('Fall 2027 and Summer 2027: apply by Mar 27, 2027')).toBeTruthy();
    expect(screen.queryByText(/Spring 2027: apply by/)).toBeNull(); // passed in October
    await fireEvent.press(screen.getByRole('link', { name: "Open Loyola's Rome Center page for Loyola students" }));
    expect(open).toHaveBeenCalledWith('https://www.luc.edu/rome/admission/loyolastudents/');
    open.mockRestore();
  });

  test('a student who is going can switch the registration term to Rome classes', async () => {
    await render(<RomeScreen />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Plan Spring 2027 as a Rome term' }));
    await waitFor(async () =>
      expect(JSON.parse(await AsyncStorage.getItem(STUDENT_KIND_KEY))).toEqual({ uid: 'u1', kind: 'rome', termCode: '1272' }));
    await screen.findByText(/You are planning Spring 2027 as a Rome term/);
    expect(screen.queryByRole('button', { name: 'Plan Spring 2027 as a Rome term' })).toBeNull();
  });

  test('no major chosen: the course list still shows, with a pointer to Profile', async () => {
    mockCtx.current = { user: { uid: 'u1', isAnonymous: false }, selectedProgram: null, selectedProgram2: null, selectedMinors: [] };
    await render(<RomeScreen />);
    await screen.findByText('Choose a major in Profile to see which of your requirements Rome covers.');
    expect(screen.getByText('All Rome courses in Spring 2027 (5)')).toBeTruthy();
    expect(mockDegree).not.toHaveBeenCalled();
  });

  test('signed out: no fit, no switch, the rules still show', async () => {
    mockCtx.current = { user: null, selectedProgram: null, selectedProgram2: null, selectedMinors: [] };
    await render(<RomeScreen />);
    await screen.findByText('Sign in and choose a major to see which of your requirements Rome covers.');
    expect(screen.queryByText('Already going?')).toBeNull();
    expect(screen.getByText('Before you apply')).toBeTruthy();
  });

  test('a failed read offers a retry, and the retry loads', async () => {
    mockRomeSections.mockResolvedValue(null);
    await render(<RomeScreen />);
    await screen.findByText("Rome's classes could not be loaded");
    mockRomeSections.mockImplementation(async (term) => (term === '1272' ? ROME_SECTIONS : []));
    await fireEvent.press(screen.getByRole('button', { name: /Try again/ }));
    await screen.findByText('All Rome courses in Spring 2027 (5)');
  });
});
