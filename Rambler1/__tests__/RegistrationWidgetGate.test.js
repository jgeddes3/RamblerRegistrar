// RegistrationWidgetGate.test.js — when the registration widget's snapshot
// gets rebuilt.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { AppState } from 'react-native';
import { render, act, waitFor } from '@testing-library/react-native';

const mockCtx = {
  user: { uid: 'u1', isAnonymous: false }, authLoading: false, profileStatus: 'ready',
  classYear: 'Junior', isHonors: false, isAthlete: false,
};
jest.mock('../AppContext', () => ({ useAppContext: () => mockCtx }));

let mockScheduleListener = null;
jest.mock('../firestore-data', () => ({
  fetchSchedule: jest.fn(), getSectionsByClassNumbers: jest.fn(), fetchPlans: jest.fn(),
  fetchCourseDetail: jest.fn(),
  subscribeScheduleChanges: (l) => { mockScheduleListener = l; return jest.fn(); },
}));

let mockShownWindow = null;
let mockSaved = null;
jest.mock('../registration-window-store', () => ({
  useRegistrationWindow: () => ({ window: mockShownWindow }),
  loadSavedWindow: jest.fn(async () => mockSaved),
}));

const mockLoadPlan = jest.fn();
jest.mock('../registration-plan-loader', () => ({ loadRegistrationPlan: (...a) => mockLoadPlan(...a) }));

const mockRefresh = jest.fn();
const mockCountdown = jest.fn();
let mockSupported = true;
jest.mock('../widget-bridge', () => ({
  refreshRegistrationSnapshot: (...a) => mockRefresh(...a),
  syncRegistrationCountdown: (...a) => mockCountdown(...a),
  widgetSupported: () => mockSupported,
}));

import RegistrationWidgetGate, { FOREGROUND_RESYNC_MS, SCHEDULE_SETTLE_MS } from '../components/RegistrationWidgetGate';

let appStateListener = null;
const lastCall = () => mockRefresh.mock.calls[mockRefresh.mock.calls.length - 1][0];
const windowAt = (h) => ({ termCode: '1276', opensAt: new Date(2027, 3, 14, h), source: 'yours' });

beforeEach(() => {
  mockCtx.user = { uid: 'u1', isAnonymous: false };
  mockCtx.authLoading = false;
  mockCtx.profileStatus = 'ready';
  mockCtx.classYear = 'Junior';
  mockSupported = true;
  mockShownWindow = windowAt(10);
  mockSaved = { uid: 'u1', termCode: '1276', opensAt: new Date(2027, 3, 14, 10).toISOString() };
  mockScheduleListener = null;
  appStateListener = null;
  mockRefresh.mockReset().mockResolvedValue('written');
  mockCountdown.mockReset().mockResolvedValue('none');
  mockLoadPlan.mockReset().mockResolvedValue({ state: 'ok', snapshot: {} });
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_t, l) => { appStateListener = l; return { remove: jest.fn() }; });
});
afterEach(() => {
  AppState.addEventListener.mockRestore();
  jest.useRealTimers();
});

test('signed in: one sync, whose load works the window out afresh and reads the plan for that term', async () => {
  await render(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  expect(lastCall().uid).toBe('u1');

  await lastCall().load();
  const args = mockLoadPlan.mock.calls[0][0];
  expect(args.uid).toBe('u1');
  expect(typeof args.termCode).toBe('string');
  expect(typeof args.api.fetchCourseDetail).toBe('function');
  // The student's own saved time is what the window is built from.
  if (args.termCode === '1276') expect(args.window).toMatchObject({ source: 'yours' });
});

test("another account's saved time is not used", async () => {
  mockSaved = { uid: 'someone-else', termCode: '1276', opensAt: new Date(2027, 3, 12, 9).toISOString() };
  await render(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  await lastCall().load();
  const { window } = mockLoadPlan.mock.calls[0][0];
  expect(window === null || window.source === 'estimate').toBe(true);
});

test('a new time entered in Profile syncs again', async () => {
  const view = await render(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  mockShownWindow = windowAt(11);
  await view.rerender(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(2));
  // The same window again does not.
  mockShownWindow = windowAt(11);
  await view.rerender(<RegistrationWidgetGate />);
  await new Promise((r) => setTimeout(r, 20));
  expect(mockRefresh).toHaveBeenCalledTimes(2);
});

test('a changed class year (what the estimate is made from) syncs again', async () => {
  const view = await render(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  mockCtx.classYear = 'Senior';
  await view.rerender(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(2));
});

test('waits for auth and for the saved profile', async () => {
  mockCtx.authLoading = true;
  const view = await render(<RegistrationWidgetGate />);
  await new Promise((r) => setTimeout(r, 20));
  expect(mockRefresh).not.toHaveBeenCalled();

  // No class year yet would mean "no window" and wipe a good snapshot.
  mockCtx.authLoading = false;
  mockCtx.profileStatus = 'failed';
  await view.rerender(<RegistrationWidgetGate />);
  await new Promise((r) => setTimeout(r, 20));
  expect(mockRefresh).not.toHaveBeenCalled();

  mockCtx.profileStatus = 'ready';
  await view.rerender(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
});

test('signing out syncs as nobody, and stops following the schedule', async () => {
  const view = await render(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  expect(mockScheduleListener).not.toBeNull();
  mockCtx.user = null;
  await view.rerender(<RegistrationWidgetGate />);
  await waitFor(() => expect(lastCall().uid).toBeNull());
});

test('schedule edits sync once after they settle', async () => {
  await render(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
  jest.useFakeTimers();
  mockScheduleListener();
  mockScheduleListener();
  jest.advanceTimersByTime(SCHEDULE_SETTLE_MS - 1);
  expect(mockRefresh).toHaveBeenCalledTimes(1);
  await act(async () => { jest.advanceTimersByTime(1); });
  expect(mockRefresh).toHaveBeenCalledTimes(2);
});

test('the foreground syncs only after a few hours, or straight away after a failed sync', async () => {
  const realNow = Date.now;
  let clock = 1_800_000_000_000;
  Date.now = () => clock;
  try {
    await render(<RegistrationWidgetGate />);
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    await act(async () => appStateListener('active'));
    expect(mockRefresh).toHaveBeenCalledTimes(1);

    clock += FOREGROUND_RESYNC_MS + 1;
    mockRefresh.mockResolvedValue('failed');
    await act(async () => appStateListener('active'));
    expect(mockRefresh).toHaveBeenCalledTimes(2);
    await act(async () => appStateListener('active'));
    expect(mockRefresh).toHaveBeenCalledTimes(3);
  } finally {
    Date.now = realNow;
  }
});

test('no widget in the build (Android, web): nothing happens at all', async () => {
  mockSupported = false;
  await render(<RegistrationWidgetGate />);
  await new Promise((r) => setTimeout(r, 20));
  expect(mockRefresh).not.toHaveBeenCalled();
  expect(mockScheduleListener).toBeNull();
  expect(appStateListener).toBeNull();
});

// ---- the countdown on the Lock Screen ------------------------------------------
test('the countdown is asked for with the snapshot this sync read', async () => {
  const SNAP = { v: 1, opensAt: '2027-04-14T15:00:00.000Z', classes: [] };
  mockLoadPlan.mockResolvedValue({ state: 'ok', snapshot: SNAP });
  // The real refresh calls load; stand in for that.
  mockRefresh.mockImplementation(async ({ load }) => { await load(); return 'written'; });
  await render(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockCountdown).toHaveBeenCalledTimes(1));
  expect(mockCountdown.mock.calls[0][0]).toBe(SNAP);
  expect(mockCountdown.mock.calls[0][1]).toBeInstanceOf(Date);
});

test('a failed read leaves the countdown alone', async () => {
  mockLoadPlan.mockResolvedValue({ state: 'failed' });
  mockRefresh.mockImplementation(async ({ load }) => { await load(); return 'failed'; });
  await render(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  await new Promise((r) => setTimeout(r, 20));
  expect(mockCountdown).not.toHaveBeenCalled();
});

test('signing out takes the countdown down', async () => {
  mockCtx.user = null;
  await render(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockCountdown).toHaveBeenCalledTimes(1));
  expect(mockCountdown.mock.calls[0][0]).toBeNull();
});

// ---- the tester's switch (test builds only) ---------------------------------------
test('a pretend window (test builds) replaces the real one for the widget and countdown', async () => {
  const { __setTestToolsForTests, setPretendWindowIn } = require('../test-tools');
  __setTestToolsForTests({ enabled: true });
  try {
    const view = await render(<RegistrationWidgetGate />);
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(1));
    await act(async () => { setPretendWindowIn(123); });
    await view.rerender(<RegistrationWidgetGate />);
    await waitFor(() => expect(mockRefresh).toHaveBeenCalledTimes(2)); // it resyncs by itself
    await lastCall().load();
    const { window } = mockLoadPlan.mock.calls[mockLoadPlan.mock.calls.length - 1][0];
    expect(window.source).toBe('yours');
    expect(window.opensAt.getTime() - Date.now()).toBeGreaterThan(120 * 60000);
    expect(window.opensAt.getTime() - Date.now()).toBeLessThan(124 * 60000);
  } finally {
    __setTestToolsForTests({ enabled: false });
  }
});

test('with test tools off the window is always the real one', async () => {
  const { __setTestToolsForTests } = require('../test-tools');
  __setTestToolsForTests({ enabled: false, windowAt: Date.now() + 600000 });
  await render(<RegistrationWidgetGate />);
  await waitFor(() => expect(mockRefresh).toHaveBeenCalled());
  await lastCall().load();
  const { window, termCode } = mockLoadPlan.mock.calls[0][0];
  if (termCode === '1276') expect(window.opensAt.getTime()).toBe(new Date(2027, 3, 14, 10).getTime());
});
