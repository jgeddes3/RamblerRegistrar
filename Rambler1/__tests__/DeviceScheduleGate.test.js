// DeviceScheduleGate.test.js — when the phone's leave-by reminders and the
// widget's snapshot get rebuilt, from one read of the schedule.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { AppState } from 'react-native';
import { render, act, waitFor } from '@testing-library/react-native';

const HOME = { is_primary: 1, latitude: 41.996, longitude: -87.657 };
const mockCtx = {
  user: { uid: 'u1', isAnonymous: false }, authLoading: false, profileStatus: 'ready', userLocations: [HOME],
};
jest.mock('../AppContext', () => ({ useAppContext: () => mockCtx }));

let mockScheduleListener = null;
const mockStopSchedule = jest.fn();
jest.mock('../firestore-data', () => ({
  fetchSchedule: jest.fn(),
  getSectionsByClassNumbers: jest.fn(),
  fetchBuildings: jest.fn(),
  subscribeScheduleChanges: (l) => { mockScheduleListener = l; return mockStopSchedule; },
}));

const mockRefresh = jest.fn();
jest.mock('../leave-by-reminders', () => {
  const actual = jest.requireActual('../leave-by-reminders');
  return { ...actual, refreshLeaveByReminders: (...a) => mockRefresh(...a) };
});
jest.mock('expo-notifications', () => ({}));
const mockWidgetRefresh = jest.fn();
let mockWidgetSupported = false;
jest.mock('../widget-bridge', () => ({
  refreshWidgetSnapshot: (...a) => mockWidgetRefresh(...a),
  widgetSupported: () => mockWidgetSupported,
}));

const mockEnsureWalk = jest.fn(async () => 0);
let mockWalkListener = null;
jest.mock('../walk-times', () => ({
  ensureWalkTimes: (...a) => mockEnsureWalk(...a),
  walkPairsFor: jest.fn(({ sections, home }) => [{ sections, home }]),
  subscribeWalkTimes: (l) => { mockWalkListener = l; return jest.fn(); },
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import DeviceScheduleGate, { FOREGROUND_RESYNC_MS, SCHEDULE_SETTLE_MS } from '../components/DeviceScheduleGate';
import { fetchSchedule, getSectionsByClassNumbers, fetchBuildings } from '../firestore-data';
import { LEAVE_BY_PREF_KEY, setLeaveByEnabled, __resetLeaveByForTests } from '../leave-by-reminders';

let appStateListener = null;
const lastCall = () => mockRefresh.mock.calls[mockRefresh.mock.calls.length - 1][0];
const turnOn = (uid = 'u1') => AsyncStorage.setItem(LEAVE_BY_PREF_KEY, JSON.stringify({ uid, enabled: true }));

beforeEach(async () => {
  await AsyncStorage.clear();
  __resetLeaveByForTests();
  mockCtx.user = { uid: 'u1', isAnonymous: false };
  mockCtx.authLoading = false;
  mockCtx.profileStatus = 'ready';
  mockCtx.userLocations = [HOME];
  mockScheduleListener = null;
  mockStopSchedule.mockReset();
  mockRefresh.mockReset().mockResolvedValue({ state: 'set', count: 1 });
  mockWidgetRefresh.mockReset().mockResolvedValue('unsupported');
  mockEnsureWalk.mockReset().mockResolvedValue(0);
  mockWalkListener = null;
  mockWidgetSupported = false;
  fetchSchedule.mockReset().mockResolvedValue({ section_ids: ['1'] });
  getSectionsByClassNumbers.mockReset().mockResolvedValue([{ class_number: '1' }]);
  fetchBuildings.mockReset().mockResolvedValue([{ id: 'cuneo', name: 'Cuneo Hall' }]);
  appStateListener = null;
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, l) => {
    appStateListener = l;
    return { remove: jest.fn() };
  });
});
afterEach(() => {
  AppState.addEventListener.mockRestore();
  jest.useRealTimers();
});

test('signed in with reminders on: syncs with the account, the choice and the home address', async () => {
  await turnOn();
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  expect(lastCall()).toMatchObject({ uid: 'u1', enabled: true, home: HOME });
  expect(typeof lastCall().load).toBe('function');
});

test('reminders off: one sync that says so (it cancels anything left over)', async () => {
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  expect(lastCall()).toMatchObject({ uid: 'u1', enabled: false });
  expect(mockScheduleListener).toBeNull(); // nothing to keep in step
});

test("another account's choice on this phone does not carry over", async () => {
  await turnOn('someone-else');
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  expect(lastCall()).toMatchObject({ uid: 'u1', enabled: false });
});

test('waits for auth and for the saved profile before touching anything', async () => {
  await turnOn();
  mockCtx.authLoading = true;
  const view = await render(<DeviceScheduleGate />);
  await new Promise((r) => setTimeout(r, 20));
  expect(mockRefresh).not.toHaveBeenCalled();

  // Auth settles, but the profile (and so the address) hasn't loaded: an
  // offline launch must not cancel the reminders for "no address".
  mockCtx.authLoading = false;
  mockCtx.profileStatus = 'failed';
  mockCtx.userLocations = [];
  await view.rerender(<DeviceScheduleGate />);
  await new Promise((r) => setTimeout(r, 20));
  expect(mockRefresh).not.toHaveBeenCalled();

  mockCtx.profileStatus = 'ready';
  mockCtx.userLocations = [HOME];
  await view.rerender(<DeviceScheduleGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  expect(lastCall()).toMatchObject({ uid: 'u1', enabled: true, home: HOME });
});

test('flipping the switch syncs again with the new choice', async () => {
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  await act(async () => { await setLeaveByEnabled(AsyncStorage, 'u1', true); });
  await waitFor(() => expect(lastCall()).toMatchObject({ enabled: true }));
  await act(async () => { await setLeaveByEnabled(AsyncStorage, 'u1', false); });
  await waitFor(() => expect(lastCall()).toMatchObject({ enabled: false }));
});

test('a new home address syncs again', async () => {
  await turnOn();
  const view = await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  const moved = { is_primary: 1, latitude: 41.95, longitude: -87.65 };
  mockCtx.userLocations = [moved];
  await view.rerender(<DeviceScheduleGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(2));
  expect(lastCall().home).toBe(moved);
});

test('signing out syncs as nobody', async () => {
  await turnOn();
  const view = await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  mockCtx.user = null;
  mockCtx.userLocations = [];
  await view.rerender(<DeviceScheduleGate />);
  await waitFor(() => expect(lastCall()).toMatchObject({ uid: null, enabled: false }));
});

test('schedule edits sync once after they settle', async () => {
  await turnOn();
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  jest.useFakeTimers();
  mockScheduleListener();
  mockScheduleListener();
  mockScheduleListener();
  jest.advanceTimersByTime(SCHEDULE_SETTLE_MS - 1);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(mockRefresh).toHaveBeenCalledTimes(2);
});

test('coming back to the foreground syncs only after a few hours, or after a failed sync', async () => {
  await turnOn();
  const realNow = Date.now;
  let clock = 1_800_000_000_000;
  Date.now = () => clock;
  try {
    await render(<DeviceScheduleGate />);
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));

    await act(async () => appStateListener('active'));
    expect(mockRefresh).toHaveBeenCalledTimes(1); // just synced

    clock += FOREGROUND_RESYNC_MS + 1;
    await act(async () => appStateListener('background'));
    expect(mockRefresh).toHaveBeenCalledTimes(1);
    mockRefresh.mockResolvedValue({ state: 'failed' });
    await act(async () => appStateListener('active'));
    expect(mockRefresh).toHaveBeenCalledTimes(2);

    // That one failed, so the next return tries again straight away.
    await act(async () => appStateListener('active'));
    expect(mockRefresh).toHaveBeenCalledTimes(3);
  } finally {
    Date.now = realNow;
  }
});

// ---- the widget's snapshot -------------------------------------------------------
const lastWidgetCall = () => mockWidgetRefresh.mock.calls[mockWidgetRefresh.mock.calls.length - 1][0];

test('the widget is refreshed in the same sync, from the same single read', async () => {
  mockWidgetSupported = true;
  await turnOn();
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockWidgetRefresh).toHaveBeenCalled());
  expect(lastWidgetCall()).toMatchObject({ uid: 'u1', home: HOME });

  // Both sides are handed the same loader; using it twice reads once.
  expect(lastWidgetCall().load).toBe(lastCall().load);
  const [a, b] = await Promise.all([lastWidgetCall().load(), lastCall().load()]);
  expect(a).toBe(b);
  expect(fetchSchedule).toHaveBeenCalledTimes(1);
});

test('a widget alone (reminders off) still follows schedule edits and the foreground', async () => {
  mockWidgetSupported = true;
  mockWidgetRefresh.mockResolvedValue('written');
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockWidgetRefresh).toHaveBeenCalledTimes(1));
  expect(mockScheduleListener).not.toBeNull();
  expect(appStateListener).not.toBeNull();

  jest.useFakeTimers();
  mockScheduleListener();
  await act(async () => { jest.advanceTimersByTime(SCHEDULE_SETTLE_MS); });
  expect(mockWidgetRefresh).toHaveBeenCalledTimes(2);
});

test('no widget in the build and reminders off: nothing is read', async () => {
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  expect(fetchSchedule).not.toHaveBeenCalled();
  expect(appStateListener).toBeNull();
});

test('signing out refreshes the widget as nobody (which clears it)', async () => {
  mockWidgetSupported = true;
  const view = await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockWidgetRefresh).toHaveBeenCalledTimes(1));
  mockCtx.user = null;
  mockCtx.userLocations = [];
  await view.rerender(<DeviceScheduleGate />);
  await waitFor(() => expect(lastWidgetCall()).toMatchObject({ uid: null }));
});

test('a widget sync that failed is retried on the next return to the foreground', async () => {
  mockWidgetSupported = true;
  mockWidgetRefresh.mockResolvedValue('failed');
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockWidgetRefresh).toHaveBeenCalledTimes(1));
  await act(async () => appStateListener('active'));
  expect(mockWidgetRefresh).toHaveBeenCalledTimes(2);
});

// ---- real walking times -------------------------------------------------------
test('once the schedule is read, its walks are looked up before anything is built on them', async () => {
  mockWidgetSupported = true;
  await turnOn();
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockWidgetRefresh).toHaveBeenCalled());
  expect(mockEnsureWalk).not.toHaveBeenCalled(); // nothing has asked for the schedule yet
  const loaded = await lastWidgetCall().load();
  expect(loaded.state).toBe('ok');
  expect(mockEnsureWalk).toHaveBeenCalledTimes(1);
  expect(mockEnsureWalk.mock.calls[0][0]).toEqual([{ sections: loaded.sections, home: HOME }]);
});

test('an empty schedule asks Apple Maps nothing', async () => {
  mockWidgetSupported = true;
  fetchSchedule.mockResolvedValue({ section_ids: [] });
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockWidgetRefresh).toHaveBeenCalled());
  await lastWidgetCall().load();
  expect(mockEnsureWalk).not.toHaveBeenCalled();
});

test('walking times that arrive later rebuild the reminders and the widget, once they settle', async () => {
  mockWidgetSupported = true;
  mockWidgetRefresh.mockResolvedValue('written');
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockWidgetRefresh).toHaveBeenCalledTimes(1));
  expect(mockWalkListener).not.toBeNull();
  jest.useFakeTimers();
  mockWalkListener();
  mockWalkListener();
  await act(async () => { jest.advanceTimersByTime(SCHEDULE_SETTLE_MS); });
  expect(mockWidgetRefresh).toHaveBeenCalledTimes(2);
});

test('walking times that arrive during a sync do not start a second one', async () => {
  mockWidgetSupported = true;
  let finish;
  mockWidgetRefresh.mockImplementation(() => new Promise((r) => { finish = () => r('written'); }));
  await render(<DeviceScheduleGate />);
  await waitFor(() => expect(mockWidgetRefresh).toHaveBeenCalledTimes(1));
  jest.useFakeTimers();
  mockWalkListener(); // the sync in flight asked for these itself
  await act(async () => { jest.advanceTimersByTime(SCHEDULE_SETTLE_MS * 2); });
  expect(mockWidgetRefresh).toHaveBeenCalledTimes(1);
  jest.useRealTimers();
  await act(async () => { finish(); });
});

// ---- the tester's switch (test builds only) ---------------------------------------
test('choosing a term to pretend (test builds) rebuilds the reminders and the widget', async () => {
  const { __setTestToolsForTests, setPretendTerm } = require('../test-tools');
  __setTestToolsForTests({ enabled: true });
  try {
    mockWidgetSupported = true;
    mockWidgetRefresh.mockResolvedValue('written');
    const view = await render(<DeviceScheduleGate />);
    await waitFor(() => expect(mockWidgetRefresh).toHaveBeenCalledTimes(1));
    await act(async () => { setPretendTerm('1272'); });
    await view.rerender(<DeviceScheduleGate />);
    await waitFor(() => expect(mockWidgetRefresh).toHaveBeenCalledTimes(2));
    // The shared loader now reads the pretend term's schedule.
    await lastWidgetCall().load();
    expect(fetchSchedule).toHaveBeenLastCalledWith('u1', '1272');
  } finally {
    __setTestToolsForTests({ enabled: false });
  }
});
