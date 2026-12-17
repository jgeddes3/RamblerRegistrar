// hide-restricted.test.js — sections reserved for Rome Center, high-school
// (dual credit) and adult-program students stay out of Search unless the
// student says that is who they are, in Profile's "Which classes I can take".
// RNTL v14: render() and fireEvent are ASYNC — always await them.
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { hiddenSummary } from '../section-place';
import {
  STUDENT_KIND_KEY, effectiveKind, loadStudentKind, saveStudentKind, getSavedKind,
  __resetStudentKindForTests,
} from '../student-kind';

const sec = (extra = {}) => ({
  id: extra.class_number || '5000', class_number: '5000', subject: 'FNAR', catalog_number: '342',
  section_number: '001', title: 'Art in Rome', status: 'Open', building: 'Cuneo Hall',
  room: 'Cuneo Hall - Room 117', meeting_days: 'We', meeting_time_start: '9:00AM', meeting_time_end: '12:00PM',
  enrollment_cap: 15, enrollment_total: 3, ...extra,
});
const CHICAGO = sec({ class_number: '5000', section_number: '001' });
const ROME = sec({ class_number: '5002', section_number: '03', building: 'TBA', room: 'TBA' });
const HIGH_SCHOOL = sec({ class_number: '6676', section_number: '800', building: 'TBA', room: 'TBA', meeting_days: 'TBA', meeting_time_start: '', meeting_time_end: '' });
const ADULT = sec({ class_number: '4958', section_number: '700N', building: 'Online', room: 'Online' });

// ---- pure -----------------------------------------------------------------------------
describe('hiddenSummary', () => {
  test('nothing left out reads as nothing', () => {
    expect(hiddenSummary([CHICAGO], 'chicago')).toEqual({ total: 0, text: '' });
    expect(hiddenSummary(null, 'chicago')).toEqual({ total: 0, text: '' });
  });
  test('says what a Chicago undergraduate is not shown, by group', () => {
    expect(hiddenSummary([CHICAGO, ROME], 'chicago')).toEqual({ total: 1, text: 'Not shown: 1 Rome Center section.' });
    expect(hiddenSummary([ROME, { ...ROME, class_number: '5003' }, HIGH_SCHOOL, ADULT], 'chicago').text)
      .toBe('Not shown: 2 Rome Center sections, 1 high-school section and 1 adult-program section.');
  });
  test('a Rome student is told how many sections are outside the Rome Center', () => {
    expect(hiddenSummary([CHICAGO, ROME, HIGH_SCHOOL], 'rome').text)
      .toBe('Not shown: 1 high-school section and 1 section outside the Rome Center.');
  });
  test('an adult-program student sees their sections and the open ones', () => {
    expect(hiddenSummary([CHICAGO, ADULT, ROME], 'adult').text).toBe('Not shown: 1 Rome Center section.');
  });
});

describe('effectiveKind', () => {
  test('nothing saved, or another account, is a Chicago undergraduate', () => {
    expect(effectiveKind(null, 'u1', '1272')).toBe('chicago');
    expect(effectiveKind({ uid: 'u2', kind: 'adult', termCode: '' }, 'u1', '1272')).toBe('chicago');
    expect(effectiveKind({ uid: 'u1', kind: 'adult', termCode: '' }, null, '1272')).toBe('chicago');
  });
  test('Rome holds for the term it was chosen for only', () => {
    const saved = { uid: 'u1', kind: 'rome', termCode: '1272' };
    expect(effectiveKind(saved, 'u1', '1272')).toBe('rome');
    expect(effectiveKind(saved, 'u1', '1276')).toBe('chicago');
    expect(effectiveKind(saved, 'u1', undefined)).toBe('chicago');
  });
  test('the adult program holds for every term', () => {
    expect(effectiveKind({ uid: 'u1', kind: 'adult', termCode: '' }, 'u1', '1276')).toBe('adult');
  });
});

describe('saving the choice', () => {
  beforeEach(async () => { __resetStudentKindForTests(); await AsyncStorage.clear(); });

  test('Rome is saved with its term and read back for the same account', async () => {
    expect(await saveStudentKind({ uid: 'u1', kind: 'rome', termCode: '1272' })).toBe(true);
    expect(JSON.parse(await AsyncStorage.getItem(STUDENT_KIND_KEY))).toEqual({ uid: 'u1', kind: 'rome', termCode: '1272' });
    __resetStudentKindForTests();
    expect(await loadStudentKind('u1')).toEqual({ uid: 'u1', kind: 'rome', termCode: '1272' });
    expect(await loadStudentKind('someone-else')).toBeNull();
  });
  test('Rome with no term, an unknown kind or no account is not saved', async () => {
    expect(await saveStudentKind({ uid: 'u1', kind: 'rome' })).toBe(false);
    expect(await saveStudentKind({ uid: 'u1', kind: 'wizard', termCode: '1272' })).toBe(false);
    expect(await saveStudentKind({ uid: null, kind: 'adult' })).toBe(false);
    expect(await AsyncStorage.getItem(STUDENT_KIND_KEY)).toBeNull();
  });
  test('going back to Chicago undergraduate removes the saved choice', async () => {
    await saveStudentKind({ uid: 'u1', kind: 'adult' });
    expect(getSavedKind().kind).toBe('adult');
    expect(await saveStudentKind({ uid: 'u1', kind: 'chicago' })).toBe(true);
    expect(getSavedKind()).toBeNull();
    expect(await AsyncStorage.getItem(STUDENT_KIND_KEY)).toBeNull();
  });
  test('a damaged saved value counts as none', async () => {
    await AsyncStorage.setItem(STUDENT_KIND_KEY, '{not json');
    expect(await loadStudentKind('u1')).toBeNull();
    await AsyncStorage.setItem(STUDENT_KIND_KEY, JSON.stringify({ uid: 'u1', kind: 'wizard' }));
    expect(await loadStudentKind('u1')).toBeNull();
  });
});

// ---- Search and Profile ---------------------------------------------------------------
const mockSearchCourses = jest.fn();
const mockGetCourseSections = jest.fn();
jest.mock('../firestore-data', () => ({
  searchCourses: (...a) => mockSearchCourses(...a),
  getCourseSections: (...a) => mockGetCourseSections(...a),
  searchByInstructor: jest.fn(async () => []),
  addSectionToSchedule: jest.fn(async () => ({ added: true })),
  removeSectionFromSchedule: jest.fn(async () => ({ removed: true })),
  fetchSchedule: jest.fn(async () => ({ section_ids: [] })),
  getSectionsByClassNumbers: jest.fn(async () => []),
  subscribeScheduleChanges: jest.fn(() => () => {}),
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

import SearchScreen from '../screens/SearchScreen';
import StudentKindBlock, { kindChoice } from '../components/StudentKindBlock';
import { ToastProvider, ToastHost } from '../components/ui/Toast';
import { __resetTermForTests } from '../term';

const NOV_2026 = new Date(2026, 10, 18); // registering for Spring 2027 (1272)

const search = async (sections) => {
  mockGetCourseSections.mockResolvedValue(sections);
  await render(<ToastProvider><SearchScreen /><ToastHost /></ToastProvider>);
  const before = mockSearchCourses.mock.calls.length;
  await fireEvent.changeText(screen.getByPlaceholderText(/Search courses/), 'FNAR 342');
  await waitFor(() => expect(mockSearchCourses.mock.calls.length).toBe(before + 1), { timeout: 3000 });
  await waitFor(() => expect(mockGetCourseSections).toHaveBeenCalled());
};

beforeEach(async () => {
  __resetTermForTests(NOV_2026);
  __resetStudentKindForTests();
  await AsyncStorage.clear();
  jest.clearAllMocks();
  mockCtx.current = { selectedProgram: null, user: { uid: 'u1', isAnonymous: false } };
  mockSearchCourses.mockResolvedValue([{ code: 'FNAR 342', name: 'Art in Rome', credits: 3 }]);
});

describe('Search hides sections the student cannot register for', () => {
  test('a Chicago undergraduate sees the Chicago section and a count of the rest', async () => {
    await search([CHICAGO, ROME, HIGH_SCHOOL, ADULT]);
    await screen.findByText('Sec 001');
    expect(screen.queryByText('Sec 03')).toBeNull();
    expect(screen.queryByText('Sec 800')).toBeNull();
    expect(screen.queryByText('Sec 700N')).toBeNull();
    expect(screen.getByText('Not shown: 1 Rome Center section, 1 high-school section and 1 adult-program section.')).toBeTruthy();
  });

  test('a course offered only in Rome says there is nothing they can take, and why', async () => {
    await search([ROME]);
    await screen.findByText('No sections you can take in Spring 2027');
    expect(screen.getByText('Not shown: 1 Rome Center section. To see them, change "Which classes I can take" in Profile.')).toBeTruthy();
    expect(screen.queryByText('Sec 03')).toBeNull();
  });

  test('a course with no restricted sections shows no note', async () => {
    await search([CHICAGO]);
    await screen.findByText('Sec 001');
    expect(screen.queryByText(/Not shown/)).toBeNull();
  });

  test('a student at the Rome Center this term sees the Rome sections only', async () => {
    await saveStudentKind({ uid: 'u1', kind: 'rome', termCode: '1272' });
    await search([CHICAGO, ROME, HIGH_SCHOOL]);
    await screen.findByText('Sec 03');
    expect(screen.queryByText('Sec 001')).toBeNull();
    expect(screen.getByText('Not shown: 1 high-school section and 1 section outside the Rome Center.')).toBeTruthy();
  });

  test('a Rome choice made for another term does not apply to this one', async () => {
    await saveStudentKind({ uid: 'u1', kind: 'rome', termCode: '1266' });
    await search([CHICAGO, ROME]);
    await screen.findByText('Sec 001');
    expect(screen.queryByText('Sec 03')).toBeNull();
  });

  test('an adult-program student also sees the adult-program section', async () => {
    await saveStudentKind({ uid: 'u1', kind: 'adult' });
    await search([CHICAGO, ADULT, ROME]);
    await screen.findByText('Sec 700N');
    expect(screen.getByText('Sec 001')).toBeTruthy();
    expect(screen.queryByText('Sec 03')).toBeNull();
  });
});

describe('Profile: Which classes I can take', () => {
  test('kindChoice names the term for Rome', () => {
    expect(kindChoice('rome', 'Spring 2027').label).toBe('Rome Center, Spring 2027');
    expect(kindChoice('chicago', 'Spring 2027').label).toBe('Chicago undergraduate');
    expect(kindChoice('adult', 'Spring 2027').label).toBe('Adult program');
  });

  test('starts on Chicago undergraduate and saves a new choice for the registration term', async () => {
    await render(<StudentKindBlock />);
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(3);
    expect(radios[0].props.accessibilityState.checked).toBe(true);
    await fireEvent.press(screen.getByRole('radio', { name: /^Rome Center, Spring 2027/ }));
    await waitFor(async () =>
      expect(JSON.parse(await AsyncStorage.getItem(STUDENT_KIND_KEY))).toEqual({ uid: 'u1', kind: 'rome', termCode: '1272' }));
    expect(screen.getByRole('radio', { name: /^Rome Center, Spring 2027/ }).props.accessibilityState.checked).toBe(true);
    await fireEvent.press(screen.getByRole('radio', { name: /^Chicago undergraduate/ }));
    await waitFor(async () => expect(await AsyncStorage.getItem(STUDENT_KIND_KEY)).toBeNull());
  });

  test('signed out or a guest: the choice is not offered', async () => {
    mockCtx.current = { user: { uid: 'g1', isAnonymous: true } };
    await render(<StudentKindBlock />);
    expect(screen.queryByText('Which classes I can take')).toBeNull();
  });
});
