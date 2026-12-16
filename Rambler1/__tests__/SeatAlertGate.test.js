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

const mockRemoveWatch = jest.fn();
const mockAddWatch = jest.fn();
jest.mock('../firestore-data', () => ({
  removeWatch: (...a) => mockRemoveWatch(...a),
  addWatch: (...a) => mockAddWatch(...a),
}));
const mockShowToast = jest.fn();
jest.mock('../components/ui/Toast', () => ({ useToast: () => ({ show: mockShowToast }) }));
jest.mock('../alert', () => jest.fn());

import { Linking } from 'react-native';
import showAlert from '../alert';
import SeatAlertGate from '../components/SeatAlertGate';
import { getSeatAlert, setSeatAlert, __resetSeatAlertForTests } from '../seat-alert';

const tap = (id = 'n1', data = { classNumber: '4821', termCode: '1272' }, action = 'expo.modules.notifications.actions.DEFAULT') => ({
  actionIdentifier: action,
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
  mockRemoveWatch.mockReset().mockResolvedValue({ success: true });
  mockAddWatch.mockReset().mockResolvedValue({ success: true });
  mockShowToast.mockReset();
  showAlert.mockReset();
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});
afterEach(() => Linking.openURL.mockRestore());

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

// ---- the buttons under a seat alert --------------------------------------------
const NAMED = { classNumber: '4821', termCode: '1272', courseCode: 'COMP 271', sectionNumber: '002' };

test('a plain tap opens nothing outside the app', async () => {
  await render(<SeatAlertGate />);
  await act(async () => mockListener(tap()));
  expect(Linking.openURL).not.toHaveBeenCalled();
  expect(mockRemoveWatch).not.toHaveBeenCalled();
});

test('Open LOCUS shows the banner and opens LOCUS', async () => {
  await render(<SeatAlertGate />);
  await act(async () => mockListener(tap('n1', NAMED, 'open-locus')));
  expect(getSeatAlert()).toMatchObject({ classNumber: '4821', action: 'open-locus' });
  expect(Linking.openURL).toHaveBeenCalledWith('https://locus.luc.edu');
});

test('Stop watching removes the watch and says so, with no banner', async () => {
  await render(<SeatAlertGate />);
  await act(async () => mockListener(tap('n1', NAMED, 'stop-watching')));
  expect(mockRemoveWatch).toHaveBeenCalledWith('u1', '4821');
  expect(getSeatAlert()).toBeNull();
  expect(mockShowToast).toHaveBeenCalledWith(expect.objectContaining({
    message: 'Stopped watching COMP 271 Sec 002.', actionLabel: 'Undo',
  }));

  // Undo puts the watch back on the same term.
  await act(async () => mockShowToast.mock.calls[0][0].onAction());
  expect(mockAddWatch).toHaveBeenCalledWith('u1', '1272', '4821');
  expect(showAlert).not.toHaveBeenCalled();
});

test('Stop watching takes down a banner for the same section, and leaves another one', async () => {
  await render(<SeatAlertGate />);
  await act(async () => mockListener(tap('n1', NAMED)));
  expect(getSeatAlert()).not.toBeNull();
  await act(async () => mockListener(tap('n2', { ...NAMED, classNumber: '5000' }, 'stop-watching')));
  expect(getSeatAlert()).toMatchObject({ classNumber: '4821' });
  await act(async () => mockListener(tap('n1', NAMED, 'stop-watching')));
  expect(getSeatAlert()).toBeNull();
});

test('a watch that cannot be removed says it is still watched, and nothing claims otherwise', async () => {
  mockRemoveWatch.mockResolvedValue(null);
  await render(<SeatAlertGate />);
  await act(async () => mockListener(tap('n1', { classNumber: '4821', termCode: '1272' }, 'stop-watching')));
  expect(showAlert).toHaveBeenCalledWith("Couldn't stop watching", expect.stringMatching(/^That section is still watched/));
  expect(mockShowToast).not.toHaveBeenCalled();
});

test('an Undo that fails says the section is no longer watched', async () => {
  mockAddWatch.mockResolvedValue(null);
  await render(<SeatAlertGate />);
  await act(async () => mockListener(tap('n1', NAMED, 'stop-watching')));
  await act(async () => mockShowToast.mock.calls[0][0].onAction());
  expect(showAlert).toHaveBeenCalledWith("Couldn't undo", expect.stringMatching(/^COMP 271 Sec 002 is no longer watched/));
});

test('a button pressed with nobody signed in does nothing', async () => {
  mockCtx.user = { uid: 'anon', isAnonymous: true };
  mockLaunched = tap('n1', NAMED, 'stop-watching');
  await render(<SeatAlertGate />);
  expect(mockRemoveWatch).not.toHaveBeenCalled();
  expect(Linking.openURL).not.toHaveBeenCalled();
});

test('a toast showing does not make the gate read the launch tap again', async () => {
  const view = await render(<SeatAlertGate />);
  mockStop.mockClear();
  await view.rerender(<SeatAlertGate />); // what a toast appearing does to it
  expect(mockStop).not.toHaveBeenCalled();
});
