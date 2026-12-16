// SeatAlertGate.test.js — a tap on a seat alert becomes the banner's alert:
// the tap that launched the app, and taps while it runs. Nobody signed in:
// the tap is dropped so it can't surface for the next account.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { render, act } from '@testing-library/react-native';

const mockCtx = { user: { uid: 'u1', isAnonymous: false }, authLoading: false };
jest.mock('../AppContext', () => ({ useAppContext: () => mockCtx }));

let mockLaunched = null;
let mockListener = null;
const mockForget = jest.fn();
const mockStop = jest.fn();
jest.mock('../push', () => ({
  lastNotificationResponse: () => mockLaunched,
  forgetLastNotificationResponse: (...a) => mockForget(...a),
  onNotificationResponse: (listener) => { mockListener = listener; return mockStop; },
}));

import SeatAlertGate from '../components/SeatAlertGate';
import { getSeatAlert, setSeatAlert, __resetSeatAlertForTests } from '../seat-alert';

const tap = (id = 'n1', data = { classNumber: '4821', termCode: '1272' }) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: { date: 1797430440, request: { identifier: id, content: { title: 'Seat opened: COMP 271', body: 'b', data } } },
});

beforeEach(() => {
  __resetSeatAlertForTests();
  mockCtx.user = { uid: 'u1', isAnonymous: false };
  mockCtx.authLoading = false;
  mockLaunched = null;
  mockListener = null;
  mockForget.mockReset();
  mockStop.mockReset();
});

test('the tap that launched the app becomes the alert, and is not offered again', async () => {
  mockLaunched = tap();
  const view = await render(<SeatAlertGate />);
  expect(getSeatAlert()).toMatchObject({ id: 'n1', classNumber: '4821', termCode: '1272' });
  expect(mockForget).toHaveBeenCalledTimes(1);

  // Dismissed, then the gate mounts again with the OS still holding that tap.
  await act(async () => setSeatAlert(null));
  await view.unmount();
  await render(<SeatAlertGate />);
  expect(getSeatAlert()).toBeNull();
});

test('a tap while the app is running becomes the alert; a newer one replaces it', async () => {
  await render(<SeatAlertGate />);
  expect(getSeatAlert()).toBeNull();
  await act(async () => mockListener(tap('n1')));
  expect(getSeatAlert().id).toBe('n1');
  await act(async () => mockListener(tap('n2', { classNumber: '5000', termCode: '1272' })));
  expect(getSeatAlert()).toMatchObject({ id: 'n2', classNumber: '5000' });
});

test('other notifications are ignored', async () => {
  await render(<SeatAlertGate />);
  await act(async () => mockListener(tap('n3', { kind: 'something-else' })));
  expect(getSeatAlert()).toBeNull();
  expect(mockForget).not.toHaveBeenCalled();
});

test('waits for auth before reading the launch tap', async () => {
  mockCtx.authLoading = true;
  mockLaunched = tap();
  const view = await render(<SeatAlertGate />);
  expect(getSeatAlert()).toBeNull();
  expect(mockListener).toBeNull();

  mockCtx.authLoading = false;
  await view.rerender(<SeatAlertGate />);
  expect(getSeatAlert().id).toBe('n1');
});

test('nobody signed in: the tap is dropped for good', async () => {
  mockCtx.user = { uid: 'anon', isAnonymous: true };
  mockLaunched = tap();
  const view = await render(<SeatAlertGate />);
  expect(getSeatAlert()).toBeNull();
  expect(mockForget).toHaveBeenCalledTimes(1);

  // Someone signs in on this phone: the old tap does not come back.
  mockCtx.user = { uid: 'u2', isAnonymous: false };
  await view.rerender(<SeatAlertGate />);
  expect(getSeatAlert()).toBeNull();
});

test('signing out clears the alert on screen and stops the old listener', async () => {
  const view = await render(<SeatAlertGate />);
  await act(async () => mockListener(tap()));
  expect(getSeatAlert()).not.toBeNull();

  mockCtx.user = null;
  await view.rerender(<SeatAlertGate />);
  expect(getSeatAlert()).toBeNull();
  expect(mockStop).toHaveBeenCalledTimes(1);
});
