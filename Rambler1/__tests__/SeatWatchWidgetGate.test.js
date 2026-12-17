// SeatWatchWidgetGate.test.js — keeping the Android seat-watch widget's list
// in step with the account from inside the app.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { AppState, Platform } from 'react-native';
import { render, waitFor, act } from '@testing-library/react-native';

let mockWatchListener = null;
jest.mock('../firestore-data', () => ({
  fetchWatches: jest.fn(async () => []),
  getSectionsByClassNumbers: jest.fn(async () => []),
  subscribeWatchChanges: jest.fn((listener) => {
    mockWatchListener = listener;
    return () => { mockWatchListener = null; };
  }),
}));
const mockSync = jest.fn(async () => 'written');
let mockMissing = false;
jest.mock('../seat-watch-android', () => ({
  get syncSeatWatch() {
    if (mockMissing) throw new Error("'AndroidWidget' could not be found");
    return mockSync;
  },
}));
jest.mock('../term', () => ({ getRegistrationTerm: () => ({ code: '1276', label: 'Fall 2027' }) }));
const mockContext = { user: { uid: 'u1', isAnonymous: false }, authLoading: false };
jest.mock('../AppContext', () => ({ useAppContext: () => mockContext }));

import SeatWatchWidgetGate, {
  FOREGROUND_RESYNC_MS, WATCH_SETTLE_MS, __resetSeatWatchWidgetGateForTests,
} from '../components/SeatWatchWidgetGate';
import { fetchWatches } from '../firestore-data';

let appStateListener = null;
const realOS = Platform.OS;
beforeEach(() => {
  Platform.OS = 'android';
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.setSystemTime(new Date(2027, 3, 14, 10, 0));
  jest.clearAllMocks();
  mockMissing = false;
  mockContext.user = { uid: 'u1', isAnonymous: false };
  mockContext.authLoading = false;
  __resetSeatWatchWidgetGateForTests();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    appStateListener = listener;
    return { remove: () => { appStateListener = null; } };
  });
});
afterEach(() => {
  Platform.OS = realOS;
  AppState.addEventListener.mockRestore();
  jest.useRealTimers();
});

it('hands the signed-in account and a loader to the widget', async () => {
  await render(<SeatWatchWidgetGate />);
  await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(1));
  const arg = mockSync.mock.calls[0][0];
  expect(arg.uid).toBe('u1');
  await arg.load();
  expect(fetchWatches).toHaveBeenCalledWith('u1');
});

it('signed out: syncs with no account, which clears the list', async () => {
  mockContext.user = null;
  await render(<SeatWatchWidgetGate />);
  await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(1));
  expect(mockSync.mock.calls[0][0].uid).toBeNull();
});

it('syncs again when a watch is added or removed, once for a burst', async () => {
  await render(<SeatWatchWidgetGate />);
  await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(1));
  await act(async () => {
    mockWatchListener();
    mockWatchListener();
    jest.advanceTimersByTime(WATCH_SETTLE_MS + 10);
  });
  await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(2));
});

it('syncs again when the app comes back, but not more than every few minutes', async () => {
  await render(<SeatWatchWidgetGate />);
  await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(1));
  await act(async () => { appStateListener('active'); });
  expect(mockSync).toHaveBeenCalledTimes(1);
  jest.setSystemTime(new Date(new Date(2027, 3, 14, 10, 0).getTime() + FOREGROUND_RESYNC_MS + 1000));
  await act(async () => { appStateListener('active'); });
  await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(2));
});

it('a failed sync does not hold off the next return to the app', async () => {
  mockSync.mockResolvedValueOnce('failed');
  await render(<SeatWatchWidgetGate />);
  await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(1));
  await act(async () => { appStateListener('active'); });
  await waitFor(() => expect(mockSync).toHaveBeenCalledTimes(2));
});

it('does nothing on iOS, or in an Android build without the widget library', async () => {
  Platform.OS = 'ios';
  await render(<SeatWatchWidgetGate />);
  await act(async () => {});
  expect(mockSync).not.toHaveBeenCalled();

  __resetSeatWatchWidgetGateForTests();
  Platform.OS = 'android';
  mockMissing = true;
  await render(<SeatWatchWidgetGate />);
  await act(async () => {});
  expect(mockSync).not.toHaveBeenCalled();
});
