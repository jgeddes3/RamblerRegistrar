// push-taps.test.js — push.js's tap helpers keep its contract: nothing
// throws, and web gets no-ops.
import { Platform } from 'react-native';

const mockLast = jest.fn();
const mockClear = jest.fn();
const mockAdd = jest.fn();
jest.mock('expo-notifications', () => ({
  getLastNotificationResponse: (...a) => mockLast(...a),
  clearLastNotificationResponse: (...a) => mockClear(...a),
  addNotificationResponseReceivedListener: (...a) => mockAdd(...a),
}));
jest.mock('expo-device', () => ({ isDevice: true }));
jest.mock('expo-constants', () => ({ expoConfig: {} }));
jest.mock('../firestore-data', () => ({ saveUserProfile: jest.fn() }));

import { lastNotificationResponse, forgetLastNotificationResponse, onNotificationResponse } from '../push';

const realOS = Platform.OS;
beforeEach(() => {
  Platform.OS = 'ios';
  mockLast.mockReset();
  mockClear.mockReset();
  mockAdd.mockReset();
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

test('web: nothing is called', () => {
  Platform.OS = 'web';
  expect(lastNotificationResponse()).toBeNull();
  forgetLastNotificationResponse();
  expect(() => onNotificationResponse(jest.fn())()).not.toThrow();
  expect(mockLast).not.toHaveBeenCalled();
  expect(mockClear).not.toHaveBeenCalled();
  expect(mockAdd).not.toHaveBeenCalled();
});
