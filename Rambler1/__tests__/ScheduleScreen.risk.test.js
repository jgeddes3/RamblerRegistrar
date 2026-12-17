// ScheduleScreen.risk.test.js — the line that says how many classes on the
// schedule may be full by the student's registration window.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('../firestore-data', () => ({
  fetchSchedule: jest.fn(),
  saveSchedule: jest.fn(async () => ({ success: true })),
  getSectionsByClassNumbers: jest.fn(async () => []),
  searchCourses: jest.fn(async () => []),
  getCourseSections: jest.fn(async () => []),
  fetchBuildings: jest.fn(async () => []),
  fetchDegreeProgress: jest.fn(async () => null),
  fetchUserCoreProgress: jest.fn(async () => null),
  fetchWatches: jest.fn(async () => []),
  addWatch: jest.fn(),
  removeWatch: jest.fn(),
  fetchCourseDetail: jest.fn(),
  fetchFastestFilling: jest.fn(async () => []),
}));
jest.mock('../AppContext', () => {
  const ctx = {
    user: { uid: 'u1', isAnonymous: false },
    selectedProgram: null, selectedProgram2: null, selectedMinors: [], selectedFocus: null,
    graduationYear: '2029', classYear: 'Sophomore', isHonors: false, isAthlete: false,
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
const mockDetailProps = jest.fn();
jest.mock('../CourseDetailModal', () => (props) => { mockDetailProps(props); return null; });

import ScheduleScreen from '../screens/ScheduleScreen';
import { fetchSchedule, getSectionsByClassNumbers, fetchCourseDetail } from '../firestore-data';
import { __resetTermForTests } from '../term';
import { __resetWindowStoreForTests } from '../registration-window-store';
import { __resetWindowRiskCacheForTests } from '../use-window-risk';

const MAR_2027 = new Date(2027, 2, 20); // registering for Fall 2027; a sophomore's slot is Wed Apr 14, 4 PM
const DEC_2026 = new Date(2026, 11, 17); // schedule shows Spring 2027; the next window is for Fall 2027

const setToday = (date) => jest.useFakeTimers({
  now: date,
  doNotFake: [
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate',
    'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame',
    'requestIdleCallback', 'cancelIdleCallback', 'performance', 'hrtime',
  ],
});

const section = (subject, catalog_number, class_number) => ({
  subject, catalog_number, class_number, section_number: '001', title: `${subject} ${catalog_number} title`,
  meeting_days: class_number === '1' ? 'MoWeFr' : 'TuTh',
  meeting_time_start: '9:00AM', meeting_time_end: '9:50AM', status: 'Open',
  enrollment_cap: 30, enrollment_total: 10,
});
const SECTIONS = [section('COMP', '271', '1'), section('HIST', '101', '2')];
// Fall 2026 history: COMP 271 was 90% full the Tuesday morning of registration
// week; HIST 101 not until ten days later.
const FILL = {
  'COMP 271': { term_code: '1266', class: 'day1-2', date_at_90: '2026-04-14', final_pct: 99, cap_changed: false },
  'HIST 101': { term_code: '1266', class: 'steady', date_at_90: '2026-04-24', final_pct: 92, cap_changed: false },
};

beforeEach(() => {
  jest.clearAllMocks();
  __resetWindowStoreForTests();
  __resetWindowRiskCacheForTests();
  fetchSchedule.mockResolvedValue({ section_ids: ['1', '2'] });
  getSectionsByClassNumbers.mockResolvedValue(SECTIONS);
  fetchCourseDetail.mockImplementation(async (code) => ({ code, fill_stats: FILL[code] ?? null }));
});
afterEach(() => jest.useRealTimers());

test('says how many classes may be full by the window, and opens to the classes', async () => {
  setToday(MAR_2027);
  __resetTermForTests(MAR_2027);
  await render(<ScheduleScreen />);

  const line = await screen.findByRole('button', {
    name: '1 of 2 classes may be full by your window. Show classes',
  });
  expect(screen.queryByText('COMP 271')).toBeNull();

  await fireEvent.press(line);
  expect(screen.getByText('COMP 271')).toBeTruthy();
  expect(screen.getByText('Likely full')).toBeTruthy();
  expect(screen.queryByText('HIST 101')).toBeNull(); // likely open: not listed

  // Tapping the class opens its pop-up, where "See backups" lives.
  await fireEvent.press(screen.getByRole('button', { name: 'COMP 271, Likely full. Open for backups' }));
  await waitFor(() =>
    expect(mockDetailProps).toHaveBeenCalledWith(expect.objectContaining({
      visible: true, section: SECTIONS[0],
    }))
  );

  await fireEvent.press(screen.getByRole('button', {
    name: '1 of 2 classes may be full by your window. Hide',
  }));
  expect(screen.queryByText('Likely full')).toBeNull();
});

test('says nothing for a schedule whose registration has already happened', async () => {
  setToday(DEC_2026);
  __resetTermForTests(DEC_2026);
  await render(<ScheduleScreen />);
  await waitFor(() => expect(getSectionsByClassNumbers).toHaveBeenCalled());
  await waitFor(() => expect(screen.queryByText(/may be full by your window/)).toBeNull());
  expect(fetchCourseDetail).not.toHaveBeenCalled();
});

test('says nothing when no class on the schedule is at risk', async () => {
  setToday(MAR_2027);
  __resetTermForTests(MAR_2027);
  fetchCourseDetail.mockImplementation(async (code) => ({ code, fill_stats: FILL['HIST 101'] }));
  await render(<ScheduleScreen />);
  await waitFor(() => expect(fetchCourseDetail).toHaveBeenCalledTimes(2));
  expect(screen.queryByText(/may be full by your window/)).toBeNull();
});
