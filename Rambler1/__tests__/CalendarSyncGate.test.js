// CalendarSyncGate.test.js — when the phone's calendar is brought in line.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { AppState } from 'react-native';
import { render, act, waitFor } from '@testing-library/react-native';

let mockContext = { user: null, authLoading: false };
jest.mock('../AppContext', () => ({ useAppContext: () => mockContext }));

let mockScheduleListener = null;
const mockStopListening = jest.fn();
jest.mock('../firestore-data', () => ({
  fetchSchedule: jest.fn(),
  getSectionsByClassNumbers: jest.fn(),
  subscribeScheduleChanges: jest.fn((listener) => {
    mockScheduleListener = listener;
    return mockStopListening;
  }),
}));

let mockStore = { uid: null, enabled: false, status: { state: 'off' } };
const mockRefresh = jest.fn(async () => ({ state: 'set', count: 2, classes: 1 }));
const mockHydrate = jest.fn(async () => mockStore.enabled);
let mockSupported = true;
jest.mock('../calendar-sync', () => ({
  useCalendarSync: () => mockStore,
  hydrateCalendarSync: (...args) => mockHydrate(...args),
  refreshCalendar: (...args) => mockRefresh(...args),
  calendarSupported: () => mockSupported,
}));

import CalendarSyncGate, { SCHEDULE_SETTLE_MS, FOREGROUND_RESYNC_MS } from '../components/CalendarSyncGate';

let appStateListener = null;
const mockRemoveAppState = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  mockContext = { user: { uid: 'student-1', isAnonymous: false }, authLoading: false };
  mockStore = { uid: 'student-1', enabled: true, status: { state: 'pending' } };
  mockSupported = true;
  mockScheduleListener = null;
  appStateListener = null;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((type, listener) => {
    if (type === 'change') appStateListener = listener;
    return { remove: mockRemoveAppState };
  });
});
afterEach(() => {
  jest.useRealTimers();
  jest.restoreAllMocks();
});

test('reads the account\'s choice, then syncs', async () => {
  await render(<CalendarSyncGate />);
  expect(mockHydrate).toHaveBeenCalledWith(expect.anything(), 'student-1');
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  expect(mockRefresh.mock.calls[0][0]).toMatchObject({ uid: 'student-1', enabled: true });
});

test('waits for auth to settle', async () => {
  mockContext = { user: null, authLoading: true };
  mockStore = { uid: null, enabled: false, status: { state: 'off' } };
  await render(<CalendarSyncGate />);
  expect(mockHydrate).not.toHaveBeenCalled();
  expect(mockRefresh).not.toHaveBeenCalled();
});

test('does not sync with another account\'s choice still showing', async () => {
  mockStore = { uid: 'someone-else', enabled: true, status: { state: 'set' } };
  await render(<CalendarSyncGate />);
  expect(mockHydrate).toHaveBeenCalledWith(expect.anything(), 'student-1');
  expect(mockRefresh).not.toHaveBeenCalled();
});

test('switched off: one sync to take the calendar out, and nothing listens', async () => {
  mockStore = { uid: 'student-1', enabled: false, status: { state: 'off' } };
  await render(<CalendarSyncGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  expect(mockRefresh.mock.calls[0][0]).toMatchObject({ enabled: false });
  expect(mockScheduleListener).toBeNull();
  expect(appStateListener).toBeNull();
});

test('several quick schedule edits make one sync', async () => {
  await render(<CalendarSyncGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  jest.useFakeTimers();
  mockScheduleListener();
  mockScheduleListener();
  mockScheduleListener();
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  await act(async () => { jest.advanceTimersByTime(SCHEDULE_SETTLE_MS + 10); });
  expect(mockRefresh).toHaveBeenCalledTimes(2);
});

test('coming back to the app syncs again only after a few hours', async () => {
  let now = 1_000_000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  await render(<CalendarSyncGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  now += 60 * 1000;
  await act(async () => appStateListener('active'));
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  now += FOREGROUND_RESYNC_MS + 1;
  await act(async () => appStateListener('background'));
  await act(async () => appStateListener('active'));
  expect(mockRefresh).toHaveBeenCalledTimes(2);
});

test('a failed sync is tried again the next time the app comes back', async () => {
  mockRefresh.mockResolvedValueOnce({ state: 'failed' });
  await render(<CalendarSyncGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  await act(async () => appStateListener('active'));
  expect(mockRefresh).toHaveBeenCalledTimes(2);
});

test('stops listening when it goes away', async () => {
  const view = await render(<CalendarSyncGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  await view.unmount();
  expect(mockStopListening).toHaveBeenCalledTimes(1);
  expect(mockRemoveAppState).toHaveBeenCalledTimes(1);
});

test('on web it does nothing at all', async () => {
  mockSupported = false;
  await render(<CalendarSyncGate />);
  await new Promise((r) => setTimeout(r, 10));
  expect(mockHydrate).not.toHaveBeenCalled();
  expect(mockRefresh).not.toHaveBeenCalled();
});
