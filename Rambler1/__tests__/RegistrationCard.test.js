// RegistrationCard.test.js — Home's card in the weeks before registration.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('../firestore-data', () => ({
  fetchSchedule: jest.fn(),
  getSectionsByClassNumbers: jest.fn(),
  fetchPlans: jest.fn(),
  fetchCourseDetail: jest.fn(),
  fetchFastestFilling: jest.fn(async () => []),
}));
jest.mock('@react-navigation/native', () => {
  const React = require('react');
  return { useFocusEffect: (cb) => React.useEffect(cb, [cb]) };
});
let mockAlarmModule = null;
jest.mock('expo', () => ({ requireOptionalNativeModule: () => mockAlarmModule }));
const mockShow = jest.fn();
jest.mock('../components/ui/Toast', () => ({ useToast: () => ({ show: mockShow }) }));
const mockPanel = jest.fn();
jest.mock('../components/BackupsPanel', () => (props) => { mockPanel(props); return null; });
const mockContext = { user: { uid: 'u1', isAnonymous: false }, classYear: 'Sophomore', isHonors: false, isAthlete: false };
jest.mock('../AppContext', () => ({ useAppContext: () => mockContext }));

import { Platform } from 'react-native';
import RegistrationCard, { daysUntilLine } from '../components/RegistrationCard';
import { __resetRegistrationAlarmForTests } from '../registration-alarm';
import { fetchSchedule, getSectionsByClassNumbers, fetchPlans, fetchCourseDetail } from '../firestore-data';
import { __resetWindowStoreForTests } from '../registration-window-store';
import { __resetWindowRiskCacheForTests } from '../use-window-risk';

// A sophomore's estimated Fall 2027 slot is Wed Apr 14, 2027 at 4 PM.
const setNow = (date) => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.setSystemTime(date);
};
const section = (subject, catalog_number, class_number) => ({ subject, catalog_number, class_number });
const FILL = {
  'COMP 271': { term_code: '1266', class: 'day1-2', date_at_90: '2026-04-14', final_pct: 99, cap_changed: false },
  'PHIL 181': { term_code: '1266', class: 'first-week', date_at_90: '2026-04-15', final_pct: 95, cap_changed: false },
};

beforeEach(() => {
  jest.clearAllMocks();
  __resetWindowStoreForTests();
  __resetWindowRiskCacheForTests();
  mockContext.classYear = 'Sophomore';
  mockContext.user = { uid: 'u1', isAnonymous: false };
  fetchSchedule.mockResolvedValue({ section_ids: ['1', '2', '3'] });
  getSectionsByClassNumbers.mockResolvedValue([
    section('COMP', '271', '1'), section('PHIL', '181', '2'), section('HIST', '101', '3'),
  ]);
  fetchPlans.mockResolvedValue({});
  fetchCourseDetail.mockImplementation(async (code) => ({ code, fill_stats: FILL[code] ?? null }));
});
afterEach(() => jest.useRealTimers());

it('two weeks out: shows when the window opens and how many classes may be full', async () => {
  setNow(new Date(2027, 3, 2, 9, 0));
  await render(<RegistrationCard />);
  expect(screen.getByText('Fall 2027 registration opens for you')).toBeTruthy();
  expect(screen.getByText('Wed, Apr 14 at 4:00 PM')).toBeTruthy();
  expect(screen.getByText('In 12 days. An estimate: enter your time from LOCUS in Profile.')).toBeTruthy();
  const line = await screen.findByRole('button', {
    name: '2 of 3 classes may be full by your window. Show classes',
  });
  expect(fetchSchedule).toHaveBeenCalledWith('u1', '1276');

  await fireEvent.press(line);
  await fireEvent.press(screen.getByRole('button', { name: 'COMP 271, Likely full. Open for backups' }));
  await waitFor(() =>
    expect(mockPanel).toHaveBeenCalledWith(expect.objectContaining({
      visible: true, course: { code: 'COMP 271' }, term: { code: '1276', label: 'Fall 2027' },
    }))
  );
});

it('uses the planned courses when the schedule for that term is empty', async () => {
  setNow(new Date(2027, 3, 2, 9, 0));
  fetchSchedule.mockResolvedValue(null);
  fetchPlans.mockResolvedValue({ '1276': ['comp 271', 'HIST 101'], '1282': ['PHIL 181'] });
  await render(<RegistrationCard />);
  await screen.findByRole('button', { name: '1 of 2 classes may be full by your window. Show classes' });
});

it('says when nothing is planned for the term yet', async () => {
  setNow(new Date(2027, 3, 2, 9, 0));
  fetchSchedule.mockResolvedValue(null);
  await render(<RegistrationCard />);
  await waitFor(() => expect(screen.getByText('Nothing on your Fall 2027 schedule or plan yet.')).toBeTruthy());
});

it('still shows the date when the schedule cannot be read', async () => {
  setNow(new Date(2027, 3, 2, 9, 0));
  fetchSchedule.mockRejectedValue(new Error('offline'));
  await render(<RegistrationCard />);
  expect(screen.getByText('Wed, Apr 14 at 4:00 PM')).toBeTruthy();
  await waitFor(() => expect(fetchSchedule).toHaveBeenCalled());
  expect(screen.queryByText(/may be full by your window/)).toBeNull();
});

it('stays off Home until 30 days before the window, and reads nothing', async () => {
  setNow(new Date(2026, 11, 17, 9, 0));
  await render(<RegistrationCard />);
  expect(screen.queryByText(/registration opens for you/)).toBeNull();
  expect(fetchSchedule).not.toHaveBeenCalled();
});

it('goes away once the window has opened', async () => {
  setNow(new Date(2027, 3, 14, 16, 1));
  await render(<RegistrationCard />);
  expect(screen.queryByText(/registration opens for you/)).toBeNull();
});

it('renders nothing without a class year or saved time to go on', async () => {
  setNow(new Date(2027, 3, 2, 9, 0));
  mockContext.classYear = '';
  await render(<RegistrationCard />);
  expect(screen.queryByText(/registration opens for you/)).toBeNull();
});

describe('the phone alarm (Android)', () => {
  const realOS = Platform.OS;
  beforeEach(() => {
    Platform.OS = 'android';
    mockAlarmModule = { setClockAlarm: jest.fn(async () => true) };
    __resetRegistrationAlarmForTests();
  });
  afterEach(() => {
    Platform.OS = realOS;
    mockAlarmModule = null;
    __resetRegistrationAlarmForTests();
  });

  it('on the last day, one tap sets a clock alarm ten minutes before the window', async () => {
    setNow(new Date(2027, 3, 14, 9, 0)); // registration day; the window is 4:00 PM
    await render(<RegistrationCard />);
    await fireEvent.press(screen.getByRole('button', { name: 'Set a phone alarm for 3:50 PM' }));
    await waitFor(() => expect(mockAlarmModule.setClockAlarm).toHaveBeenCalledWith(
      15, 50, 'Fall 2027 registration opens at 4:00 PM'
    ));
    expect(mockShow).toHaveBeenCalledWith({ message: 'Alarm set for 3:50 PM in your clock app.' });
  });

  it('says so when the phone has no clock app that takes alarms', async () => {
    setNow(new Date(2027, 3, 14, 9, 0));
    mockAlarmModule.setClockAlarm.mockResolvedValue(false);
    await render(<RegistrationCard />);
    await fireEvent.press(screen.getByRole('button', { name: 'Set a phone alarm for 3:50 PM' }));
    await waitFor(() => expect(mockShow).toHaveBeenCalledWith({ message: 'No clock app on this phone takes alarms.' }));
  });

  it('is not offered days ahead: a clock alarm would ring on the wrong day', async () => {
    setNow(new Date(2027, 3, 2, 9, 0));
    await render(<RegistrationCard />);
    expect(screen.getByText('Wed, Apr 14 at 4:00 PM')).toBeTruthy();
    expect(screen.queryByText(/Set a phone alarm/)).toBeNull();
  });

  it('is not offered on iPhone', async () => {
    Platform.OS = 'ios';
    __resetRegistrationAlarmForTests();
    setNow(new Date(2027, 3, 14, 9, 0));
    await render(<RegistrationCard />);
    expect(screen.queryByText(/Set a phone alarm/)).toBeNull();
  });
});

describe('daysUntilLine', () => {
  const now = new Date(2027, 3, 12, 22, 0);
  it('counts calendar days', () => {
    expect(daysUntilLine(new Date(2027, 3, 12, 23, 0), now)).toBe('Today');
    expect(daysUntilLine(new Date(2027, 3, 13, 9, 0), now)).toBe('Tomorrow');
    expect(daysUntilLine(new Date(2027, 3, 14, 16, 0), now)).toBe('In 2 days');
  });
});
