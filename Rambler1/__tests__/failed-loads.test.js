// failed-loads.test.js — a load that failed is not "nothing there".
//
// Four places used to answer a failed read with an empty state: the Add a
// Class window ("No courses found", "No sections for Spring 2027"), the
// schedule generator (it built schedules without the course), Fills Fast
// ("No fill history yet") and Planning (every semester "Nothing planned
// yet"). Each now says the load failed and offers Try again.
// RNTL v14: render() and fireEvent are ASYNC — always await them.
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));

const mockData = {
  fetchSchedule: jest.fn(async () => ({ section_ids: [] })),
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
  fetchFastestFilling: jest.fn(async () => []),
  fetchFastestFillingOrNull: jest.fn(async () => []),
  fetchPlans: jest.fn(async () => ({})),
  fetchPlansOrNull: jest.fn(async () => ({})),
  fetchCourseDetail: jest.fn(async () => null),
  fetchPrerequisites: jest.fn(async () => []),
  savePlan: jest.fn(async () => ({ success: true })),
  addCourseToPlan: jest.fn(),
  removeCourseFromPlan: jest.fn(),
  PLAN_TERM_CAP: 15,
};
jest.mock('../firestore-data', () => mockData);
jest.mock('../alert', () => jest.fn());
jest.mock('../AppContext', () => {
  const ctx = {
    user: { uid: 'u1', isAnonymous: false }, isLoggedIn: true,
    selectedProgram: null, selectedProgram2: null, selectedMinors: [], selectedCourses: [], selectedFocus: null,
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
jest.mock('../components/ScheduleMapModal', () => () => null);
jest.mock('../CourseDetailModal', () => () => null);
jest.mock('../components/WhatIfModal', () => () => null);

import showAlert from '../alert';
import { ToastProvider, ToastHost } from '../components/ui/Toast';
import { __resetTermForTests } from '../term';

const NOV_2026 = new Date(2026, 10, 18); // registering for Spring 2027
const COMP170 = { code: 'COMP 170', name: 'Intro to OOP', credits: 3 };
const SECTION = {
  class_number: '3119', subject: 'COMP', catalog_number: '170', section_number: '001', title: 'Intro to OOP',
  meeting_days: 'TuTh', meeting_time_start: '1:00PM', meeting_time_end: '2:15PM', status: 'Open',
};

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
  for (const fn of Object.values(mockData)) if (fn && fn.mockClear) fn.mockClear();
  mockData.searchCourses.mockImplementation(async () => []);
  mockData.getCourseSections.mockImplementation(async () => []);
  mockData.fetchFastestFillingOrNull.mockImplementation(async () => []);
  mockData.fetchPlansOrNull.mockImplementation(async () => ({}));
  showAlert.mockClear();
});
afterEach(() => jest.useRealTimers());

describe('Schedule: the Add a Class window', () => {
  const ScheduleScreen = require('../screens/ScheduleScreen').default;
  const openAdd = async () => {
    await render(<ToastProvider><ScheduleScreen /><ToastHost /></ToastProvider>);
    await fireEvent.press(await screen.findByLabelText('Add class'));
    await screen.findByText('Add a Class');
  };
  const type = (text) => fireEvent.changeText(screen.getByPlaceholderText('Search courses (e.g. COMP 170)'), text);

  test('a search that could not be read says so, and Try again runs it again', async () => {
    mockData.searchCourses.mockImplementationOnce(async () => null);
    await openAdd();
    await type('comp');
    await screen.findByText('The course search could not be loaded');
    expect(screen.queryByText('No courses found')).toBeNull();
    mockData.searchCourses.mockImplementation(async () => [COMP170]);
    await fireEvent.press(screen.getByLabelText('Try again'));
    await screen.findByText('COMP 170');
    expect(screen.queryByText('The course search could not be loaded')).toBeNull();
  });

  test('a search that found nothing still says "No courses found"', async () => {
    await openAdd();
    await type('zzzz');
    await screen.findByText('No courses found');
    expect(screen.queryByText('The course search could not be loaded')).toBeNull();
  });

  test('sections that could not be read say so, and are not "No sections"', async () => {
    mockData.searchCourses.mockImplementation(async () => [COMP170]);
    mockData.getCourseSections.mockImplementationOnce(async () => null);
    await openAdd();
    await type('comp');
    await fireEvent.press(await screen.findByText('COMP 170'));
    await screen.findByText('COMP 170 sections could not be loaded');
    expect(screen.queryByText('No sections for Spring 2027')).toBeNull();
    mockData.getCourseSections.mockImplementation(async () => [SECTION]);
    await fireEvent.press(screen.getByLabelText('Try again'));
    await screen.findByText(/^Sec 001/);
    expect(screen.queryByText('COMP 170 sections could not be loaded')).toBeNull();
  });

  test('a course with no sections this term still says "No sections"', async () => {
    mockData.searchCourses.mockImplementation(async () => [COMP170]);
    await openAdd();
    await type('comp');
    await fireEvent.press(await screen.findByText('COMP 170'));
    await screen.findByText('No sections for Spring 2027');
  });
});

describe('the schedule generator', () => {
  const GenerateScheduleModal = require('../components/GenerateScheduleModal').default;
  const open = async () => {
    await render(
      <GenerateScheduleModal
        visible
        onClose={() => {}}
        termCode="1272"
        termLabel="Spring 2027"
        recommended={[{ code: 'COMP 170', name: 'Intro to OOP' }, { code: 'MATH 131', name: 'Applied Calculus I' }]}
        onApply={async () => true}
      />
    );
    await fireEvent.press(await screen.findByLabelText('Add recommended COMP 170'));
    await fireEvent.press(await screen.findByLabelText('Add recommended MATH 131'));
  };

  test('a course whose sections could not be read stops the run and is named', async () => {
    mockData.getCourseSections.mockImplementation(async (term, code) => (code === 'MATH 131' ? null : [SECTION]));
    await open();
    await fireEvent.press(screen.getByLabelText('Generate schedules'));
    await waitFor(() => expect(showAlert).toHaveBeenCalledTimes(1));
    const [title, message] = showAlert.mock.calls[0];
    expect(title).toBe('Sections could not be loaded');
    expect(message).toMatch(/^MATH 131: the sections did not load, so no schedules were built\./);
    // Still on the setup page: no schedules built without the course.
    expect(screen.getByLabelText('Generate schedules')).toBeTruthy();
    expect(screen.queryByLabelText('Preview schedule option 1')).toBeNull();
  });

  test('with every course read, schedules are built', async () => {
    const math = { ...SECTION, class_number: '4021', subject: 'MATH', catalog_number: '131', meeting_days: 'MoWeFr', meeting_time_start: '9:20AM', meeting_time_end: '10:10AM' };
    mockData.getCourseSections.mockImplementation(async (term, code) => (code === 'MATH 131' ? [math] : [SECTION]));
    await open();
    await fireEvent.press(screen.getByLabelText('Generate schedules'));
    await screen.findByLabelText('Preview schedule option 1');
    expect(showAlert).not.toHaveBeenCalled();
  });
});

describe('Fills Fast', () => {
  const FastestFillingScreen = require('../screens/FastestFillingScreen').default;

  test('a list that could not be read says so, and Try again reads it again', async () => {
    mockData.fetchFastestFillingOrNull.mockImplementationOnce(async () => null);
    await render(<FastestFillingScreen />);
    await screen.findByText('Fill history could not be loaded');
    expect(screen.queryByText('No fill history yet')).toBeNull();
    await fireEvent.press(screen.getByLabelText('Try again'));
    await screen.findByText('No fill history yet'); // read this time, and empty
    expect(mockData.fetchFastestFillingOrNull).toHaveBeenCalledTimes(2);
  });

  test('a list that was read and is empty still says "No fill history yet"', async () => {
    await render(<FastestFillingScreen />);
    await screen.findByText('No fill history yet');
    expect(screen.queryByText('Fill history could not be loaded')).toBeNull();
  });
});

describe('Planning', () => {
  const PlanningScreen = require('../screens/PlanningScreen').default;
  const open = () => render(<ToastProvider><PlanningScreen /><ToastHost /></ToastProvider>);

  test('a plan that could not be read says so instead of showing empty semesters', async () => {
    mockData.fetchPlansOrNull.mockImplementationOnce(async () => null);
    await open();
    await screen.findByText('Your plan could not be loaded');
    expect(screen.queryByText('Nothing planned yet.')).toBeNull();
    mockData.fetchPlansOrNull.mockImplementation(async () => ({ 1272: ['COMP 271'] }));
    await fireEvent.press(screen.getByLabelText('Try again'));
    await screen.findByText('COMP 271  ✕');
    expect(screen.queryByText('Your plan could not be loaded')).toBeNull();
  });

  test('a plan that was read and is empty still shows "Nothing planned yet."', async () => {
    await open();
    expect((await screen.findAllByText('Nothing planned yet.')).length).toBeGreaterThan(0);
    expect(screen.queryByText('Your plan could not be loaded')).toBeNull();
  });
});
