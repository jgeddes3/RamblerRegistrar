// ScheduleScreen.quick-add.test.js — adding several classes in one go.
//
// The Add a Class window used to close after every class, and every add,
// remove or undo blanked the whole tab to "Loading your schedule...". A
// lecture and its lab, or a four-class term, meant reopening the window and
// searching again each time.
// RNTL v14: render() and fireEvent are ASYNC — always await them.
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('../firestore-data', () => ({
  fetchSchedule: jest.fn(),
  saveSchedule: jest.fn(async () => ({ success: true })),
  getSectionsByClassNumbers: jest.fn(),
  searchCourses: jest.fn(),
  getCourseSections: jest.fn(),
  fetchBuildings: jest.fn(async () => []),
  fetchDegreeProgress: jest.fn(async () => null),
  fetchUserCoreProgress: jest.fn(async () => null),
  fetchWatches: jest.fn(async () => []),
  fetchCourseDetail: jest.fn(async () => null),
  fetchFastestFilling: jest.fn(async () => []),
  addWatch: jest.fn(), removeWatch: jest.fn(),
  addSectionToSchedule: jest.fn(),
  removeSectionFromSchedule: jest.fn(),
  clearSchedule: jest.fn(),
  restoreSectionsToSchedule: jest.fn(),
}));
// Confirming is pressing the destructive button; other alerts just record.
jest.mock('../alert', () => jest.fn((t, m, buttons) => {
  const b = (buttons || []).find((x) => x.style === 'destructive'); if (b) b.onPress();
}));
jest.mock('../AppContext', () => {
  const ctx = {
    user: { uid: 'u1', isAnonymous: false },
    selectedProgram: null, selectedProgram2: null, selectedMinors: [], selectedFocus: null,
    graduationYear: '2028', classYear: 'Junior', isHonors: false, isAthlete: false,
    userLocations: [], quizResults: null,
  };
  return { useAppContext: () => ctx };
});
jest.mock('@react-navigation/native', () => {
  const React = require('react');
  return { useFocusEffect: (effect) => React.useEffect(effect, [effect]) };
});
jest.mock('expo-sharing', () => ({ isAvailableAsync: jest.fn(), shareAsync: jest.fn() }));
jest.mock('../ics-export', () => ({ writeCacheFile: jest.fn() }));
jest.mock('../components/ScheduleGrid', () => () => null);
jest.mock('../components/GenerateScheduleModal', () => () => null);
jest.mock('../components/ScheduleMapModal', () => () => null);
jest.mock('../CourseDetailModal', () => () => null);

import ScheduleScreen from '../screens/ScheduleScreen';
import { ToastProvider, ToastHost } from '../components/ui/Toast';
import {
  fetchSchedule, getSectionsByClassNumbers, searchCourses, getCourseSections,
  addSectionToSchedule, removeSectionFromSchedule, clearSchedule,
} from '../firestore-data';
import showAlert from '../alert';
import { __resetTermForTests } from '../term';

const NOV_2026 = new Date(2026, 10, 18); // registering for Spring 2027
const row = (class_number, section_number, days, start, end, extra = {}) => ({
  class_number, subject: 'COMP', catalog_number: '170', section_number, title: 'Intro to OOP',
  meeting_days: days, meeting_time_start: start, meeting_time_end: end, status: 'Open', ...extra,
});
const LEC = row('3119', '001', 'TuTh', '1:00PM', '2:15PM');
const LAB = row('3120', '01L', 'Fr', '2:00PM', '3:15PM');
const LEC2 = row('3382', '002', 'TuTh', '1:30PM', '2:45PM'); // overlaps LEC
const ALL = [LEC, LAB, LEC2];
let saved; // what the account's Spring 2027 schedule holds

beforeEach(() => {
  jest.useFakeTimers({
    now: NOV_2026,
    doNotFake: [
      'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate',
      'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame',
      'requestIdleCallback', 'cancelIdleCallback', 'performance', 'hrtime',
    ],
  });
  __resetTermForTests(NOV_2026);
  jest.clearAllMocks();
  saved = [];
  fetchSchedule.mockImplementation(async () => ({ section_ids: [...saved] }));
  getSectionsByClassNumbers.mockImplementation(async (term, ids) => ALL.filter((s) => ids.map(String).includes(s.class_number)));
  searchCourses.mockImplementation(async () => [{ code: 'COMP 170', name: 'Intro to OOP', credits: 3 }]);
  getCourseSections.mockImplementation(async () => ALL);
  addSectionToSchedule.mockImplementation(async (u, t, id) => { saved = [...saved, String(id)]; return { added: true }; });
  removeSectionFromSchedule.mockImplementation(async (u, t, id) => { saved = saved.filter((x) => x !== String(id)); return { removed: true }; });
});
afterEach(() => jest.useRealTimers());

const openToSections = async () => {
  await render(<ToastProvider><ScheduleScreen /><ToastHost /></ToastProvider>);
  await fireEvent.press(await screen.findByLabelText('Add class'));
  await fireEvent.changeText(screen.getByPlaceholderText('Search courses (e.g. COMP 170)'), 'comp');
  await fireEvent.press(await screen.findByText('COMP 170'));
  await screen.findByLabelText(/^Add section 001/);
};

test('the window stays open after a class is added, and the row says Added', async () => {
  await openToSections();
  expect(screen.getByText('Nothing on your Spring 2027 schedule yet')).toBeTruthy();

  await fireEvent.press(screen.getByLabelText(/^Add section 001/));
  await screen.findByLabelText('Section 001, added to your schedule');
  expect(addSectionToSchedule).toHaveBeenCalledWith('u1', '1272', '3119');
  // Still in the window, on the same course, with the other sections there.
  expect(screen.getByText('Add a Class')).toBeTruthy();
  expect(screen.getByLabelText(/^Add section 01L/)).toBeTruthy();
  expect(screen.getByText('1 class on your Spring 2027 schedule')).toBeTruthy();
});

test('a lecture and its lab are added one after the other, without searching again', async () => {
  await openToSections();
  await fireEvent.press(screen.getByLabelText(/^Add section 001/));
  await screen.findByLabelText('Section 001, added to your schedule');
  await fireEvent.press(screen.getByLabelText(/^Add section 01L/));
  await screen.findByLabelText('Section 01L, added to your schedule');

  expect(saved).toEqual(['3119', '3120']);
  expect(screen.getByText('2 classes on your Spring 2027 schedule')).toBeTruthy();
  expect(searchCourses).toHaveBeenCalledTimes(1);
  expect(getCourseSections).toHaveBeenCalledTimes(1);
});

test('a row that is already added cannot be pressed again', async () => {
  await openToSections();
  await fireEvent.press(screen.getByLabelText(/^Add section 001/));
  const added = await screen.findByLabelText('Section 001, added to your schedule');
  expect(added.props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(added);
  expect(addSectionToSchedule).toHaveBeenCalledTimes(1);
  expect(showAlert).not.toHaveBeenCalledWith('Already added', expect.any(String));
});

test('"added, Undo" shows inside the window, and Undo takes the class back off', async () => {
  await openToSections();
  await fireEvent.press(screen.getByLabelText(/^Add section 001/));
  await screen.findByLabelText('Section 001, added to your schedule');
  // One host on the screen and one in the window: the window's is the one seen.
  expect(screen.getAllByText('COMP 170 Sec 001 added.').length).toBe(2);

  await fireEvent.press(screen.getAllByText('Undo')[0]);
  await waitFor(() => expect(removeSectionFromSchedule).toHaveBeenCalledWith('u1', '1272', '3119'));
  await screen.findByLabelText(/^Add section 001/); // addable again
  expect(saved).toEqual([]);
});

test('a time conflict is still asked about, and nothing is added until it is answered', async () => {
  await openToSections();
  await fireEvent.press(screen.getByLabelText(/^Add section 001/));
  await screen.findByLabelText('Section 001, added to your schedule');
  await fireEvent.press(screen.getByLabelText(/^Add section 002/));
  expect(showAlert).toHaveBeenLastCalledWith('Time conflict', expect.stringMatching(/overlaps/), expect.any(Array));
  expect(saved).toEqual(['3119']);
});

test('a save that fails leaves the row addable and says so', async () => {
  addSectionToSchedule.mockImplementationOnce(async () => null);
  await openToSections();
  await fireEvent.press(screen.getByLabelText(/^Add section 001/));
  await waitFor(() => expect(showAlert).toHaveBeenCalledWith('Save failed', expect.any(String)));
  expect(screen.getByLabelText(/^Add section 001/)).toBeTruthy();
  expect(screen.getByText('Nothing on your Spring 2027 schedule yet')).toBeTruthy();
});

test('Done closes the window, and the classes are on the schedule', async () => {
  await openToSections();
  await fireEvent.press(screen.getByLabelText(/^Add section 001/));
  await screen.findByLabelText('Section 001, added to your schedule');
  await fireEvent.press(screen.getByLabelText('Done adding classes'));
  expect(screen.queryByText('Add a Class')).toBeNull();
  expect(screen.getByLabelText('Register in LOCUS: 1 class number for Spring 2027')).toBeTruthy();
});

test('the tab is not blanked to the loading page by an add or a remove', async () => {
  saved = ['3119'];
  await render(<ToastProvider><ScheduleScreen /><ToastHost /></ToastProvider>);
  await screen.findByLabelText('Register in LOCUS: 1 class number for Spring 2027');

  clearSchedule.mockImplementation(async () => { const cleared = [...saved]; saved = []; return { cleared }; });
  // Hold the re-read that follows a change, and look at the screen meanwhile.
  let release;
  const held = new Promise((resolve) => { release = resolve; });
  fetchSchedule.mockImplementationOnce(async () => { await held; return { section_ids: [...saved] }; });

  await fireEvent.press(screen.getByLabelText('Clear Spring 2027 schedule'));
  // (confirm is pressed by the alert fake) the save is done, the re-read is waiting
  await waitFor(() => expect(fetchSchedule).toHaveBeenCalledTimes(2));
  expect(screen.queryByText('Loading your schedule...')).toBeNull();
  expect(screen.getByLabelText('Clear Spring 2027 schedule')).toBeTruthy(); // still the schedule, not a spinner
  release();
  await screen.findByText('No classes yet. Tap + to add'); // then it shows the change
});
