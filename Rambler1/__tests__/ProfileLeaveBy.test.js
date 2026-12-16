// ProfileLeaveBy.test.js — the "Leave-by reminders" switch under the home
// address: asks for notification permission, stores the choice on the phone,
// and says what the phone will do.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { Platform } from 'react-native';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

jest.mock('../firestore-data', () => ({
  fetchPrograms: jest.fn(async () => []),
  fetchCourses: jest.fn(async () => []),
  addUserCourse: jest.fn(),
  removeUserCourse: jest.fn(),
  saveUserProfile: jest.fn(),
  fetchEnrichedRecommendations: jest.fn(async () => []),
  fetchQuizFocusAreas: jest.fn(async () => []),
  setUserLocation: jest.fn(),
  deleteAllUserData: jest.fn(),
}));
jest.mock('../auth', () => ({ signOut: jest.fn(), reauthenticate: jest.fn(), deleteCurrentAccount: jest.fn() }));
jest.mock('../campus-api', () => ({ geocodeAddress: jest.fn(), suggestAddresses: jest.fn(async () => []) }));
jest.mock('../alert', () => jest.fn());
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: jest.fn() }) }));

const HOME = { label: 'Home', address: '6363 N Winthrop Ave', latitude: 41.99, longitude: -87.65, is_primary: 1 };
const mockCtx = {
  user: { uid: 'u1', email: 'a@b.c', isAnonymous: false },
  selectedProgram: { id: 12, name: 'Computer Science', degree: 'BS' },
  selectedProgram2: null, selectedMinors: [], selectedCourses: [], graduationYear: '2028',
  classYear: 'Junior', quizResults: null, selectedFocus: null, isHonors: false, isAthlete: false,
  userLocations: [HOME], dataSaleOptOut: false, profileStatus: 'ready',
};
for (const k of ['setSelectedProgram', 'setSelectedProgram2', 'setSelectedMinors', 'setSelectedCourses',
  'setSelectedFocus', 'setIsHonors', 'setIsAthlete', 'setUserLocations', 'setDataSaleOptOut',
  'retryProfileRestore']) mockCtx[k] = jest.fn();
jest.mock('../AppContext', () => ({ useAppContext: () => mockCtx }));

let mockPermission = 'granted';
jest.mock('expo-notifications', () => ({
  getPermissionsAsync: jest.fn(async () => ({ status: mockPermission })),
  requestPermissionsAsync: jest.fn(async () => ({ status: mockPermission })),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import ProfileScreen from '../screens/ProfileScreen';
import showAlert from '../alert';
import { LEAVE_BY_PREF_KEY, getLeaveBy, hydrateLeaveBy, __resetLeaveByForTests } from '../leave-by-reminders';

const theSwitch = () => screen.getByLabelText('Leave-by reminders');
const realOS = Platform.OS;

beforeEach(async () => {
  Platform.OS = 'ios';
  await AsyncStorage.clear();
  __resetLeaveByForTests();
  await hydrateLeaveBy(AsyncStorage, 'u1');
  mockPermission = 'granted';
  mockCtx.userLocations = [HOME];
  showAlert.mockReset();
});
afterEach(() => { Platform.OS = realOS; });

test('the switch sits under a saved address, off to start, and says what it does', async () => {
  await render(<ProfileScreen visible onClose={() => {}} />);
  expect(theSwitch().props.value).toBe(false);
  expect(screen.getByText(/A notification 10 minutes before it is time to leave for your\s+first class of the day\. Set on this phone only\./)).toBeTruthy();
});

test('no saved address, or the web app: no switch', async () => {
  mockCtx.userLocations = [];
  const view = await render(<ProfileScreen visible onClose={() => {}} />);
  expect(screen.queryByLabelText('Leave-by reminders')).toBeNull();
  await view.unmount();

  mockCtx.userLocations = [HOME];
  Platform.OS = 'web';
  await render(<ProfileScreen visible onClose={() => {}} />);
  expect(screen.queryByLabelText('Leave-by reminders')).toBeNull();
});

test('turning it on stores the choice for this account on the phone', async () => {
  await render(<ProfileScreen visible onClose={() => {}} />);
  await fireEvent(theSwitch(), 'valueChange', true);
  await waitFor(() => expect(theSwitch().props.value).toBe(true));
  expect(JSON.parse(await AsyncStorage.getItem(LEAVE_BY_PREF_KEY))).toEqual({ uid: 'u1', enabled: true });
  expect(showAlert).not.toHaveBeenCalled();

  await fireEvent(theSwitch(), 'valueChange', false);
  await waitFor(() => expect(theSwitch().props.value).toBe(false));
  expect(JSON.parse(await AsyncStorage.getItem(LEAVE_BY_PREF_KEY))).toEqual({ uid: 'u1', enabled: false });
});

test('permission refused: it stays off and says where to turn notifications on', async () => {
  mockPermission = 'denied';
  await render(<ProfileScreen visible onClose={() => {}} />);
  await fireEvent(theSwitch(), 'valueChange', true);
  await waitFor(() => expect(showAlert).toHaveBeenCalledWith('Notifications are off', expect.stringMatching(/Settings/)));
  expect(theSwitch().props.value).toBe(false);
  expect(getLeaveBy().enabled).toBe(false);
  expect(await AsyncStorage.getItem(LEAVE_BY_PREF_KEY)).toBeNull();
});

test('once on, the line under it says what the phone will do', async () => {
  await AsyncStorage.setItem(LEAVE_BY_PREF_KEY, JSON.stringify({ uid: 'u1', enabled: true }));
  await hydrateLeaveBy(AsyncStorage, 'u1');
  await render(<ProfileScreen visible onClose={() => {}} />);
  expect(screen.queryByText(/Next reminder/)).toBeNull(); // first sync not finished

  // DeviceScheduleGate's sync reports through the same store; stand in for it here.
  const { refreshLeaveByReminders } = require('../leave-by-reminders');
  const Notifications = require('expo-notifications');
  Notifications.getPermissionsAsync.mockResolvedValueOnce({ status: 'denied' });
  await act(async () => {
    await refreshLeaveByReminders({ uid: 'u1', enabled: true, home: HOME, api: {}, now: new Date(2026, 10, 2, 7, 0) });
  });
  expect(screen.getByText(/Notifications are turned off for Rambler Registrar/)).toBeTruthy();
});
