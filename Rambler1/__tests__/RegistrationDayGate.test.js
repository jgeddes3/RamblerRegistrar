// RegistrationDayGate.test.js — keeping Android's registration-day
// notification in step with the account.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { AppState } from 'react-native';
import { render, waitFor, act } from '@testing-library/react-native';

let mockScheduleListener = null;
jest.mock('../firestore-data', () => ({
  fetchSchedule: jest.fn(),
  getSectionsByClassNumbers: jest.fn(),
  fetchPlans: jest.fn(async () => ({})),
  fetchWatches: jest.fn(async () => []),
  fetchCourseDetail: jest.fn(async () => null),
  subscribeScheduleChanges: jest.fn((listener) => {
    mockScheduleListener = listener;
    return () => { mockScheduleListener = null; };
  }),
}));
let mockSupported = true;
jest.mock('../registration-day-android', () => ({
  registrationDaySupported: () => mockSupported,
  refreshRegistrationDay: jest.fn(async () => 'shown'),
  cancelRegistrationDay: jest.fn(async () => true),
}));
const mockContext = {
  user: { uid: 'u1', isAnonymous: false }, authLoading: false, profileStatus: 'ready',
  classYear: 'Sophomore', isHonors: false, isAthlete: false,
};
jest.mock('../AppContext', () => ({ useAppContext: () => mockContext }));

import RegistrationDayGate, { FOREGROUND_RESYNC_MS, SCHEDULE_SETTLE_MS } from '../components/RegistrationDayGate';
import { fetchSchedule, getSectionsByClassNumbers } from '../firestore-data';
import { refreshRegistrationDay, cancelRegistrationDay } from '../registration-day-android';
import { __resetWindowStoreForTests } from '../registration-window-store';

// A sophomore's Fall 2027 slot: Wed Apr 14, 2027 at 4:00 PM.
const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
const SECTION = { subject: 'COMP', catalog_number: '271', class_number: '1', section_number: '001', status: 'Open', enrollment_cap: 30, enrollment_total: 27 };

let appStateListener = null;
beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.clearAllMocks();
  __resetWindowStoreForTests();
  mockSupported = true;
  mockContext.user = { uid: 'u1', isAnonymous: false };
  mockContext.authLoading = false;
  mockContext.profileStatus = 'ready';
  fetchSchedule.mockResolvedValue({ section_ids: ['1'] });
  getSectionsByClassNumbers.mockResolvedValue([SECTION]);
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener;
    return { remove: () => { appStateListener = null; } };
  });
});
afterEach(() => {
  AppState.addEventListener.mockRestore();
  jest.useRealTimers();
});

it('on registration day: reads the classes and hands them to the notification', async () => {
  jest.setSystemTime(at(2027, 4, 14, 10, 0));
  await render(<RegistrationDayGate />);
  await waitFor(() => expect(refreshRegistrationDay).toHaveBeenCalledTimes(1));
  const arg = refreshRegistrationDay.mock.calls[0][0];
  expect(arg.termLabel).toBe('Fall 2027');
  expect(arg.window.opensAt).toEqual(at(2027, 4, 14, 16, 0));
  expect(arg.classes.map((c) => c.code)).toEqual(['COMP 271']);
  expect(fetchSchedule).toHaveBeenCalledWith('u1', '1276');
  expect(cancelRegistrationDay).not.toHaveBeenCalled();
});

it('more than a week out: makes sure nothing is up, and reads nothing', async () => {
  jest.setSystemTime(at(2026, 12, 17, 9, 0));
  await render(<RegistrationDayGate />);
  await waitFor(() => expect(cancelRegistrationDay).toHaveBeenCalledTimes(1));
  expect(fetchSchedule).not.toHaveBeenCalled();
  expect(refreshRegistrationDay).not.toHaveBeenCalled();
});

it('signed out: takes it down', async () => {
  jest.setSystemTime(at(2027, 4, 14, 10, 0));
  mockContext.user = null;
  await render(<RegistrationDayGate />);
  await waitFor(() => expect(cancelRegistrationDay).toHaveBeenCalledTimes(1));
  expect(fetchSchedule).not.toHaveBeenCalled();
});

it('waits for the saved profile: the class year the window is estimated from', async () => {
  jest.setSystemTime(at(2027, 4, 14, 10, 0));
  mockContext.profileStatus = 'loading';
  const view = await render(<RegistrationDayGate />);
  await act(async () => {});
  expect(fetchSchedule).not.toHaveBeenCalled();
  expect(cancelRegistrationDay).not.toHaveBeenCalled();

  mockContext.profileStatus = 'ready';
  await view.rerender(<RegistrationDayGate />);
  await waitFor(() => expect(refreshRegistrationDay).toHaveBeenCalledTimes(1));
});

it('a failed read leaves the notification alone', async () => {
  jest.setSystemTime(at(2027, 4, 14, 10, 0));
  fetchSchedule.mockRejectedValue(new Error('offline'));
  await render(<RegistrationDayGate />);
  await waitFor(() => expect(fetchSchedule).toHaveBeenCalled());
  expect(refreshRegistrationDay).not.toHaveBeenCalled();
  expect(cancelRegistrationDay).not.toHaveBeenCalled();
});

it('syncs again when the schedule changes, once for a burst of edits', async () => {
  jest.setSystemTime(at(2027, 4, 14, 10, 0));
  await render(<RegistrationDayGate />);
  await waitFor(() => expect(refreshRegistrationDay).toHaveBeenCalledTimes(1));
  await act(async () => {
    mockScheduleListener();
    mockScheduleListener();
    jest.advanceTimersByTime(SCHEDULE_SETTLE_MS + 10);
  });
  await waitFor(() => expect(refreshRegistrationDay).toHaveBeenCalledTimes(2));
});

it('syncs again when the app comes back, but not more than every few minutes', async () => {
  jest.setSystemTime(at(2027, 4, 14, 10, 0));
  await render(<RegistrationDayGate />);
  await waitFor(() => expect(refreshRegistrationDay).toHaveBeenCalledTimes(1));

  await act(async () => { appStateListener('active'); });
  expect(refreshRegistrationDay).toHaveBeenCalledTimes(1); // too soon

  jest.setSystemTime(new Date(at(2027, 4, 14, 10, 0).getTime() + FOREGROUND_RESYNC_MS + 1000));
  await act(async () => { appStateListener('active'); });
  await waitFor(() => expect(refreshRegistrationDay).toHaveBeenCalledTimes(2));
});

it('does nothing at all where the notification is not available', async () => {
  jest.setSystemTime(at(2027, 4, 14, 10, 0));
  mockSupported = false;
  await render(<RegistrationDayGate />);
  await act(async () => {});
  expect(fetchSchedule).not.toHaveBeenCalled();
  expect(cancelRegistrationDay).not.toHaveBeenCalled();
  expect(appStateListener).toBeNull();
});
