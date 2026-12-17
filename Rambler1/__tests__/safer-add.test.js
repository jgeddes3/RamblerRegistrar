// safer-add.test.js — adding from Search: a row already on the schedule says
// so, and an add that overlaps another class, or is full or closed in LOCUS,
// is asked about first.
// RNTL v14: render() and fireEvent are ASYNC — always await them.
import React from 'react';
import { Alert, Text } from 'react-native';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import { seatState, conflictsWith, addWarning, hasSchedulingPrefs } from '../add-check';

const sec = (class_number, subject, catalog_number, days, start, end, extra = {}) => ({
  class_number, subject, catalog_number, section_number: '001',
  meeting_days: days, meeting_time_start: start, meeting_time_end: end, status: 'Open', ...extra,
});
const COMP170 = sec('3119', 'COMP', '170', 'TuTh', '1:00PM', '2:15PM');
const MATH131 = sec('4021', 'MATH', '131', 'MoWeFr', '9:20AM', '10:10AM');
const PHIL181 = sec('5000', 'PHIL', '181', 'TuTh', '1:30PM', '2:45PM'); // overlaps COMP 170
const HIST101 = sec('6000', 'HIST', '101', 'MoWeFr', '9:00AM', '9:50AM'); // overlaps MATH 131

// ---- the check --------------------------------------------------------------------
describe('seatState', () => {
  test('goes by the seat counts when LOCUS gave them', () => {
    expect(seatState({ enrollment_cap: 30, enrollment_total: 10, status: 'Open' })).toBe('open');
    expect(seatState({ enrollment_cap: 30, enrollment_total: 30, status: 'Open' })).toBe('full');
    expect(seatState({ enrollment_cap: 30, enrollment_total: 34, status: 'Open' })).toBe('full');
  });
  test('goes by the status when there are no counts', () => {
    expect(seatState({ status: 'Closed' })).toBe('closed');
    expect(seatState({ status: 'Wait List' })).toBe('waitlist');
    expect(seatState({ status: 'Open' })).toBe('open');
    expect(seatState({ status: '' })).toBe('open');
  });
  test('a section with seats left but a wait-list status is wait-listed', () => {
    expect(seatState({ enrollment_cap: 30, enrollment_total: 28, status: 'Wait List' })).toBe('waitlist');
  });
  test('nothing known is open', () => {
    expect(seatState(null)).toBe('open');
    expect(seatState({})).toBe('open');
  });
});

describe('conflictsWith', () => {
  test('names the class on the schedule it meets at the same time as', () => {
    expect(conflictsWith(PHIL181, [COMP170, MATH131])).toEqual(['COMP 170']);
  });
  test('names each one once, in schedule order', () => {
    const both = sec('7000', 'ART', '100', 'MoTuWeThFr', '9:00AM', '2:00PM');
    expect(conflictsWith(both, [MATH131, COMP170])).toEqual(['MATH 131', 'COMP 170']);
  });
  test('no overlap, an empty schedule, or no meeting time: nothing', () => {
    expect(conflictsWith(COMP170, [MATH131])).toEqual([]);
    expect(conflictsWith(COMP170, [])).toEqual([]);
    expect(conflictsWith({ ...PHIL181, meeting_days: 'TBA' }, [COMP170])).toEqual([]);
    expect(conflictsWith(null, [COMP170])).toEqual([]);
  });
  test('a section is not in conflict with itself', () => {
    expect(conflictsWith(COMP170, [COMP170])).toEqual([]);
  });
  test('two classes that already clash on the schedule are not this add\'s business', () => {
    expect(conflictsWith(sec('8000', 'BIOL', '101', 'Fr', '3:00PM', '4:00PM'), [COMP170, PHIL181])).toEqual([]);
  });
});

describe('addWarning', () => {
  test('nothing to ask for an open section that fits', () => {
    expect(addWarning(COMP170, [MATH131], 'COMP 170 Sec 001')).toBeNull();
    expect(addWarning(null, [])).toBeNull();
  });
  test('a time conflict names both classes', () => {
    expect(addWarning(PHIL181, [COMP170], 'PHIL 181 Sec 001')).toEqual({
      title: 'Time conflict',
      message: 'PHIL 181 Sec 001 meets at the same time as COMP 170 on your schedule.',
      confirm: 'Add anyway',
    });
  });
  test('a full, closed or wait-listed section says what that means', () => {
    expect(addWarning({ ...MATH131, enrollment_cap: 30, enrollment_total: 30 }, [], 'MATH 131 Sec 002')).toEqual({
      title: 'This section is full',
      message: 'MATH 131 Sec 002 is full in LOCUS, so you may not be able to register for it.',
      confirm: 'Add anyway',
    });
    expect(addWarning({ ...MATH131, status: 'Closed' }, []).title).toBe('This section is closed');
    expect(addWarning({ ...MATH131, status: 'Wait List' }, []).message)
      .toBe('MATH 131 Sec 001 is on the wait list in LOCUS, so you may not get a seat.');
  });
  test('both at once are both said', () => {
    expect(addWarning({ ...PHIL181, status: 'Closed' }, [COMP170], 'PHIL 181 Sec 001')).toEqual({
      title: 'Check before adding',
      message: 'PHIL 181 Sec 001 meets at the same time as COMP 170 on your schedule. It also is closed in LOCUS, so you may not be able to register for it.',
      confirm: 'Add anyway',
    });
  });
  test('two conflicts are joined in words', () => {
    const both = sec('7000', 'ART', '100', 'MoTuWeThFr', '9:00AM', '2:00PM');
    expect(addWarning(both, [MATH131, COMP170], 'ART 100 Sec 001').message)
      .toBe('ART 100 Sec 001 meets at the same time as MATH 131 and COMP 170 on your schedule.');
  });
  test('no em dash (the app shows it as is)', () => {
    expect(addWarning({ ...PHIL181, status: 'Closed' }, [COMP170]).message).not.toMatch(/—/);
  });
});

describe('hasSchedulingPrefs', () => {
  test('true when the student told us a time, a week shape or a campus', () => {
    expect(hasSchedulingPrefs({ timePreference: 'early' })).toBe(true);
    expect(hasSchedulingPrefs({ weekShape: 'tuth' })).toBe(true);
    expect(hasSchedulingPrefs({ campus: 'lsc' })).toBe(true);
  });
  test('false when the quiz was skipped, or every answer was "no preference"', () => {
    expect(hasSchedulingPrefs({})).toBe(false);
    expect(hasSchedulingPrefs(null)).toBe(false);
    expect(hasSchedulingPrefs({ campus: 'either' })).toBe(false);
    expect(hasSchedulingPrefs({ timePreference: '', weekShape: null })).toBe(false);
  });
});

// ---- Search -------------------------------------------------------------------------
const mockSearchCourses = jest.fn();
const mockGetCourseSections = jest.fn();
const mockAddSection = jest.fn();
const mockFetchSchedule = jest.fn();
const mockScheduleRows = jest.fn();
let mockScheduleListener = null;
jest.mock('../firestore-data', () => ({
  searchCourses: (...a) => mockSearchCourses(...a),
  getCourseSections: (...a) => mockGetCourseSections(...a),
  searchByInstructor: jest.fn(async () => []),
  addSectionToSchedule: (...a) => mockAddSection(...a),
  removeSectionFromSchedule: jest.fn(async () => ({ removed: true })),
  fetchSchedule: (...a) => mockFetchSchedule(...a),
  getSectionsByClassNumbers: (...a) => mockScheduleRows(...a),
  subscribeScheduleChanges: jest.fn((listener) => { mockScheduleListener = listener; return () => {}; }),
}));
jest.mock('../Database', () => ({ fetchCourses: jest.fn(async () => []) }));
const mockCtx = { current: {} };
jest.mock('../AppContext', () => ({ useAppContext: () => mockCtx.current }));
jest.mock('../CourseDetailModal', () => () => null);
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('react-native/Libraries/Lists/FlatList', () => {
  const React = require('react');
  const { View } = require('react-native');
  const MockFlatList = (props) => React.createElement(
    View, null,
    props.data.map((item, index) =>
      React.createElement(View, { key: props.keyExtractor(item, index) }, props.renderItem({ item, index }))),
  );
  return { __esModule: true, default: MockFlatList };
});
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => {}),
}));

import SearchScreen from '../screens/SearchScreen';
import { ToastProvider, ToastHost } from '../components/ui/Toast';
import { __resetTermForTests } from '../term';
import { useTermSchedule } from '../use-term-schedule';

const NOV_2026 = new Date(2026, 10, 18); // registering for Spring 2027 (1272)
let onSchedule; // the account's Spring 2027 schedule: section rows

const open = async (sections) => {
  mockGetCourseSections.mockResolvedValue(sections);
  await render(<ToastProvider><SearchScreen /><ToastHost /></ToastProvider>);
  const before = mockSearchCourses.mock.calls.length;
  await fireEvent.changeText(screen.getByPlaceholderText(/Search courses/), 'PHIL 181');
  await waitFor(() => expect(mockSearchCourses.mock.calls.length).toBe(before + 1), { timeout: 3000 });
  await screen.findByText('Sec 001');
};
const lastAlert = () => Alert.alert.mock.calls[Alert.alert.mock.calls.length - 1];
const pressAlert = (label) => act(async () => { await lastAlert()[2].find((b) => b.text === label).onPress(); });
const ADD = 'Add PHIL 181 Sec 001 to your schedule';

beforeEach(() => {
  __resetTermForTests(NOV_2026);
  jest.clearAllMocks();
  mockScheduleListener = null;
  mockCtx.current = { selectedProgram: null, user: { uid: 'u1', isAnonymous: false } };
  onSchedule = [COMP170];
  mockSearchCourses.mockResolvedValue([{ code: 'PHIL 181', name: 'Ethics', credits: 3 }]);
  mockFetchSchedule.mockImplementation(async () => ({ section_ids: onSchedule.map((s) => s.class_number) }));
  mockScheduleRows.mockImplementation(async () => onSchedule);
  mockAddSection.mockResolvedValue({ added: true });
  jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => jest.restoreAllMocks());

describe('Search: adding a section', () => {
  test('a section that fits and has seats is added in one tap, with no question', async () => {
    await open([{ ...PHIL181, meeting_time_start: '3:00PM', meeting_time_end: '4:15PM' }]);
    await fireEvent.press(screen.getByLabelText(ADD));
    await waitFor(() => expect(mockAddSection).toHaveBeenCalledWith('u1', '1272', '5000'));
    expect(Alert.alert).not.toHaveBeenCalled();
  });

  test('a class that meets at the same time as one on the schedule is asked about first', async () => {
    await open([PHIL181]);
    await waitFor(() => expect(mockScheduleRows).toHaveBeenCalled()); // the schedule has been read
    await fireEvent.press(screen.getByLabelText(ADD));
    expect(lastAlert()[0]).toBe('Time conflict');
    expect(lastAlert()[1]).toBe('PHIL 181 Sec 001 meets at the same time as COMP 170 on your schedule.');
    expect(mockAddSection).not.toHaveBeenCalled();
    await pressAlert('Add anyway');
    expect(mockAddSection).toHaveBeenCalledWith('u1', '1272', '5000');
  });

  test('cancelling adds nothing', async () => {
    await open([PHIL181]);
    await waitFor(() => expect(mockScheduleRows).toHaveBeenCalled());
    await fireEvent.press(screen.getByLabelText(ADD));
    const cancel = lastAlert()[2].find((b) => b.style === 'cancel');
    expect(cancel.text).toBe('Cancel');
    expect(mockAddSection).not.toHaveBeenCalled();
  });

  test('a full section is asked about first', async () => {
    onSchedule = [];
    await open([{ ...PHIL181, enrollment_cap: 30, enrollment_total: 30 }]);
    await fireEvent.press(screen.getByLabelText(ADD));
    expect(lastAlert()[0]).toBe('This section is full');
    expect(mockAddSection).not.toHaveBeenCalled();
  });

  test('a section already on the schedule says "On schedule" where the "+" was', async () => {
    onSchedule = [PHIL181];
    await open([PHIL181]);
    await screen.findByText('On schedule');
    expect(screen.getByLabelText('PHIL 181 Sec 001 is on your schedule')).toBeTruthy();
    expect(screen.queryByLabelText(ADD)).toBeNull();
  });

  test('the mark appears as soon as the section is added, and goes when it is removed elsewhere', async () => {
    onSchedule = [];
    await open([{ ...PHIL181, meeting_time_start: '3:00PM', meeting_time_end: '4:15PM' }]);
    expect(screen.getByLabelText(ADD)).toBeTruthy();
    // The add lands; firestore-data tells every listener the schedule changed.
    onSchedule = [PHIL181];
    await act(async () => { await mockScheduleListener(); });
    await screen.findByText('On schedule');
    onSchedule = [];
    await act(async () => { await mockScheduleListener(); });
    await screen.findByLabelText(ADD);
  });

  test('a schedule that could not be read marks nothing and still lets the "+" work', async () => {
    mockFetchSchedule.mockRejectedValue(new Error('offline'));
    await open([PHIL181]);
    expect(screen.queryByText('On schedule')).toBeNull();
    await fireEvent.press(screen.getByLabelText(ADD));
    await waitFor(() => expect(mockAddSection).toHaveBeenCalled());
  });

  test('signed out: nothing is read and there is no "+"', async () => {
    mockCtx.current = { selectedProgram: null, user: null };
    await open([PHIL181]);
    expect(mockFetchSchedule).not.toHaveBeenCalled();
    expect(screen.queryByLabelText(ADD)).toBeNull();
  });
});

// ---- the hook -------------------------------------------------------------------------
describe('useTermSchedule', () => {
  const Probe = ({ uid, term, enabled }) => {
    const { ids, sections, ready } = useTermSchedule(uid, term, { enabled });
    return <Text>{`${ready ? 'ready' : 'not ready'}: ${[...ids].join(',')} (${sections.length})`}</Text>;
  };

  test('reads the term\'s schedule and its sections', async () => {
    onSchedule = [COMP170, MATH131];
    await render(<Probe uid="u1" term="1272" />);
    await screen.findByText('ready: 3119,4021 (2)');
    expect(mockFetchSchedule).toHaveBeenCalledWith('u1', '1272');
  });

  test('an empty schedule is ready and empty, without asking for sections', async () => {
    onSchedule = [];
    await render(<Probe uid="u1" term="1272" />);
    await screen.findByText('ready:  (0)');
    expect(mockScheduleRows).not.toHaveBeenCalled();
  });

  test('not enabled, or nobody signed in, reads nothing', async () => {
    await render(<Probe uid="u1" term="1272" enabled={false} />);
    await render(<Probe uid={null} term="1272" />);
    await new Promise((r) => setTimeout(r, 10));
    expect(mockFetchSchedule).not.toHaveBeenCalled();
  });

  test('a failed read is not ready, not a crash', async () => {
    mockFetchSchedule.mockRejectedValue(new Error('offline'));
    await render(<Probe uid="u1" term="1272" />);
    await new Promise((r) => setTimeout(r, 10));
    expect(screen.getByText('not ready:  (0)')).toBeTruthy();
  });
});
