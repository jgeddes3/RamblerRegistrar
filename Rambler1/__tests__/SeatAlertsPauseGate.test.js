// SeatAlertsPauseGate.test.js — applying the Quick Settings tile's tap, the
// notice while seat alerts are paused, and keeping the tile in step.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { Linking } from 'react-native';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('../firestore-data', () => ({
  saveUserProfile: jest.fn(async () => ({ success: true })),
  fetchWatches: jest.fn(async () => [{ class_number: '1' }, { class_number: '2' }]),
  subscribeWatchChanges: jest.fn(() => () => {}),
}));
jest.mock('../push', () => ({ registerAndSaveToken: jest.fn(async () => 'ExponentPushToken[abc]') }));
const mockSetTile = jest.fn(async () => true);
jest.mock('expo', () => ({ requireOptionalNativeModule: () => ({ setSeatAlertsTile: mockSetTile }) }));
const mockShow = jest.fn();
jest.mock('../components/ui/Toast', () => ({ useToast: () => ({ show: mockShow }) }));
const mockContext = { user: { uid: 'u1', isAnonymous: false } };
jest.mock('../AppContext', () => ({ useAppContext: () => mockContext }));

import { Platform } from 'react-native';
import SeatAlertsPauseGate, { PAUSE_MESSAGES, __resetSeatAlertsPauseGateForTests } from '../components/SeatAlertsPauseGate';
import { saveUserProfile } from '../firestore-data';
import { registerAndSaveToken } from '../push';
import { SEAT_ALERTS_PAUSED_KEY, __resetSeatAlertsPauseForTests } from '../seat-alerts-pause';

let urlListener = null;
const realOS = Platform.OS;
beforeEach(async () => {
  Platform.OS = 'android';
  jest.clearAllMocks();
  __resetSeatAlertsPauseForTests();
  __resetSeatAlertsPauseGateForTests();
  await AsyncStorage.clear();
  mockContext.user = { uid: 'u1', isAnonymous: false };
  jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
  jest.spyOn(Linking, 'addEventListener').mockImplementation((_type, listener) => {
    urlListener = listener;
    return { remove: () => { urlListener = null; } };
  });
});
afterEach(() => {
  Platform.OS = realOS;
  Linking.getInitialURL.mockRestore();
  Linking.addEventListener.mockRestore();
});

it('shows nothing while alerts are on, and tells the tile what is watched', async () => {
  await render(<SeatAlertsPauseGate />);
  await waitFor(() => expect(mockSetTile).toHaveBeenLastCalledWith(true, false, 2));
  expect(screen.queryByText('Seat alerts are paused')).toBeNull();
});

it('a tap on the tile pauses alerts, says so, and the notice appears', async () => {
  await render(<SeatAlertsPauseGate />);
  await act(async () => { urlListener({ url: 'ramblerregistrar://seat-alerts?pause=1' }); });
  await waitFor(() => expect(screen.getByText('Seat alerts are paused')).toBeTruthy());
  expect(saveUserProfile).toHaveBeenCalledWith('u1', { expoPushToken: null });
  expect(mockShow).toHaveBeenCalledWith({ message: PAUSE_MESSAGES.paused });
  expect(screen.getByText('A seat that opens now will not be announced.')).toBeTruthy();
  await waitFor(() => expect(mockSetTile).toHaveBeenLastCalledWith(true, true, 2));
});

it('the notice turns alerts back on', async () => {
  await AsyncStorage.setItem(SEAT_ALERTS_PAUSED_KEY, JSON.stringify({ uid: 'u1', paused: true }));
  await render(<SeatAlertsPauseGate />);
  await fireEvent.press(await screen.findByRole('button', { name: 'Turn alerts back on' }));
  await waitFor(() => expect(screen.queryByText('Seat alerts are paused')).toBeNull());
  expect(registerAndSaveToken).toHaveBeenCalledWith('u1');
  expect(mockShow).toHaveBeenCalledWith({ message: PAUSE_MESSAGES.resumed });
  expect(await AsyncStorage.getItem(SEAT_ALERTS_PAUSED_KEY)).toBeNull();
});

it('launching the app from the tile applies what it asked, once', async () => {
  await AsyncStorage.setItem(SEAT_ALERTS_PAUSED_KEY, JSON.stringify({ uid: 'u1', paused: true }));
  Linking.getInitialURL.mockResolvedValue('ramblerregistrar://seat-alerts?pause=0');
  const view = await render(<SeatAlertsPauseGate />);
  await waitFor(() => expect(registerAndSaveToken).toHaveBeenCalledTimes(1));
  await view.unmount();
  await render(<SeatAlertsPauseGate />); // signed out and back in: the same launch address
  await act(async () => {});
  expect(registerAndSaveToken).toHaveBeenCalledTimes(1);
});

it('asking for what is already so changes nothing and says nothing', async () => {
  await render(<SeatAlertsPauseGate />);
  await act(async () => { urlListener({ url: 'ramblerregistrar://seat-alerts?pause=0' }); });
  await act(async () => {});
  expect(saveUserProfile).not.toHaveBeenCalled();
  expect(registerAndSaveToken).not.toHaveBeenCalled();
  expect(mockShow).not.toHaveBeenCalled();
});

it('a pause that could not be saved says so and leaves alerts on', async () => {
  saveUserProfile.mockResolvedValueOnce(null);
  await render(<SeatAlertsPauseGate />);
  await act(async () => { urlListener({ url: 'ramblerregistrar://seat-alerts?pause=1' }); });
  await waitFor(() => expect(mockShow).toHaveBeenCalledWith({ message: PAUSE_MESSAGES.failed }));
  expect(screen.queryByText('Seat alerts are paused')).toBeNull();
});

it('ignores addresses that are not about seat alerts', async () => {
  await render(<SeatAlertsPauseGate />);
  await act(async () => { urlListener({ url: 'ramblerregistrar://day-map?weekday=2' }); });
  await act(async () => { urlListener({ url: 'ramblerregistrar://seat-alerts' }); });
  expect(saveUserProfile).not.toHaveBeenCalled();
  expect(mockShow).not.toHaveBeenCalled();
});
