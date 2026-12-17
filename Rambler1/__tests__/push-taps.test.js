// push-taps.test.js — push.js's tap helpers keep its contract: nothing
// throws, and web gets no-ops.
import { Platform } from 'react-native';

const mockLast = jest.fn();
const mockClear = jest.fn();
const mockAdd = jest.fn();
const mockCategory = jest.fn();
jest.mock('expo-notifications', () => ({
  setNotificationCategoryAsync: (...a) => mockCategory(...a),
  getLastNotificationResponse: (...a) => mockLast(...a),
  clearLastNotificationResponse: (...a) => mockClear(...a),
  addNotificationResponseReceivedListener: (...a) => mockAdd(...a),
}));
jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-constants', () => ({ expoConfig: {} }));
jest.mock('../firestore-data', () => ({ saveUserProfile: jest.fn() }));

import {
  lastNotificationResponse, forgetLastNotificationResponse, onNotificationResponse, setupSeatAlertCategory,
} from '../push';

const realOS = Platform.OS;
beforeEach(() => {
  Platform.OS = 'ios';
  mockLast.mockReset();
  mockClear.mockReset();
  mockAdd.mockReset();
  mockCategory.mockReset().mockResolvedValue({});
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  Platform.OS = realOS;
  console.log.mockRestore();
});

test('the last tap is returned, or null when there is none or it cannot be read', () => {
  const tap = { actionIdentifier: 'x' };
  mockLast.mockReturnValue(tap);
  expect(lastNotificationResponse()).toBe(tap);
  mockLast.mockReturnValue(undefined);
  expect(lastNotificationResponse()).toBeNull();
  mockLast.mockImplementation(() => { throw new Error('unavailable'); });
  expect(lastNotificationResponse()).toBeNull();
});

test('forgetting the last tap never throws', () => {
  forgetLastNotificationResponse();
  expect(mockClear).toHaveBeenCalledTimes(1);
  mockClear.mockImplementation(() => { throw new Error('unavailable'); });
  expect(() => forgetLastNotificationResponse()).not.toThrow();
});

test('listening returns a stop function that removes the listener', () => {
  const remove = jest.fn();
  mockAdd.mockReturnValue({ remove });
  const listener = jest.fn();
  const stop = onNotificationResponse(listener);
  expect(mockAdd).toHaveBeenCalledWith(listener);
  stop();
  expect(remove).toHaveBeenCalledTimes(1);
});

test('a listener that cannot be added leaves a harmless stop function', () => {
  mockAdd.mockImplementation(() => { throw new Error('unavailable'); });
  const stop = onNotificationResponse(jest.fn());
  expect(() => stop()).not.toThrow();
});

test("a seat alert's two buttons are registered under the category the backend sends", () => {
  setupSeatAlertCategory();
  expect(mockCategory).toHaveBeenCalledTimes(1);
  const [category, actions] = mockCategory.mock.calls[0];
  expect(category).toBe('seat-open');
  expect(actions.map((a) => [a.identifier, a.buttonTitle])).toEqual([
    ['open-locus', 'Open LOCUS'],
    ['stop-watching', 'Stop watching'],
  ]);
  // Both open the app: SeatAlertGate does the work once it is running.
  expect(actions.every((a) => a.options.opensAppToForeground === true)).toBe(true);
});

test('registering the buttons never throws, whether it fails now or later', async () => {
  mockCategory.mockImplementation(() => { throw new Error('unavailable'); });
  expect(() => setupSeatAlertCategory()).not.toThrow();
  mockCategory.mockReset().mockRejectedValue(new Error('later'));
  expect(() => setupSeatAlertCategory()).not.toThrow();
  await new Promise((r) => setTimeout(r, 0));
});

test('web: nothing is called', () => {
  Platform.OS = 'web';
  setupSeatAlertCategory();
  expect(lastNotificationResponse()).toBeNull();
  forgetLastNotificationResponse();
  expect(() => onNotificationResponse(jest.fn())()).not.toThrow();
  expect(mockLast).not.toHaveBeenCalled();
  expect(mockClear).not.toHaveBeenCalled();
  expect(mockAdd).not.toHaveBeenCalled();
  expect(mockCategory).not.toHaveBeenCalled();
});
