// push-taps.test.js — push.js's tap helpers keep its contract: nothing
// throws, and web gets no-ops.
import { Platform } from 'react-native';

const mockLast = jest.fn();
const mockClear = jest.fn();
const mockAdd = jest.fn();
const mockCategory = jest.fn();
const mockRegisterTask = jest.fn();
const mockDismiss = jest.fn();
const mockChannel = jest.fn();
const mockSchedule = jest.fn();
jest.mock('expo-notifications', () => ({
  AndroidImportance: { LOW: 2, MAX: 5 },
  registerTaskAsync: (...a) => mockRegisterTask(...a),
  dismissNotificationAsync: (...a) => mockDismiss(...a),
  setNotificationChannelAsync: (...a) => mockChannel(...a),
  scheduleNotificationAsync: (...a) => mockSchedule(...a),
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
  mockRegisterTask.mockReset().mockResolvedValue(null);
  mockDismiss.mockReset().mockResolvedValue();
  mockChannel.mockReset().mockResolvedValue({});
  mockSchedule.mockReset().mockResolvedValue('id');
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
  // On iOS both open the app: SeatAlertGate does the work once it is running.
  expect(actions.every((a) => a.options.opensAppToForeground === true)).toBe(true);
});

// ---- Android: "Stop watching" without opening the app -------------------------
// push.js remembers whether the task is registered, so each test gets its own
// copy of the module.
const freshPush = () => {
  let mod;
  jest.isolateModules(() => { mod = require('../push'); });
  return mod;
};
const settle = () => new Promise((r) => setTimeout(r, 0));
const stopButton = () => mockCategory.mock.calls.find(([id]) => id === 'seat-open')[1]
  .find((a) => a.identifier === 'stop-watching');

describe('Android', () => {
  beforeEach(() => { Platform.OS = 'android'; });

  test('with the task registered, Stop watching no longer opens the app and the notice gets Undo', async () => {
    const push = freshPush();
    expect(await push.registerSeatAlertTask('the-task')).toBe(true);
    expect(mockRegisterTask).toHaveBeenCalledWith('the-task');
    push.setupSeatAlertCategory();
    await settle();

    expect(stopButton().options).toEqual({ opensAppToForeground: false, isDestructive: true });
    const open = mockCategory.mock.calls.find(([id]) => id === 'seat-open')[1][0];
    expect(open).toMatchObject({ identifier: 'open-locus', options: { opensAppToForeground: true } });
    const notice = mockCategory.mock.calls.find(([id]) => id === 'seat-watch-stopped');
    expect(notice[1]).toEqual([
      { identifier: 'undo-stop-watching', buttonTitle: 'Undo', options: { opensAppToForeground: false } },
    ]);
  });

  test('the buttons wait for the task: registered late still counts', async () => {
    const push = freshPush();
    let finish;
    mockRegisterTask.mockReturnValue(new Promise((r) => { finish = r; }));
    push.registerSeatAlertTask('the-task');
    push.setupSeatAlertCategory();
    await settle();
    expect(mockCategory).not.toHaveBeenCalled();
    finish(null);
    await settle();
    expect(stopButton().options.opensAppToForeground).toBe(false);
  });

  test('no task (a build without the library): Stop watching opens the app as before', async () => {
    const push = freshPush();
    push.setupSeatAlertCategory();
    await settle();
    expect(stopButton().options.opensAppToForeground).toBe(true);
    expect(mockCategory.mock.calls.some(([id]) => id === 'seat-watch-stopped')).toBe(false);
  });

  test('a task that cannot be registered: Stop watching opens the app as before', async () => {
    const push = freshPush();
    mockRegisterTask.mockRejectedValue(new Error('no task manager'));
    expect(await push.registerSeatAlertTask('the-task')).toBe(false);
    mockRegisterTask.mockImplementation(() => { throw new Error('missing'); });
    expect(await push.registerSeatAlertTask('the-task')).toBe(false);
    push.setupSeatAlertCategory();
    await settle();
    expect(stopButton().options.opensAppToForeground).toBe(true);
  });

  test('a notice is posted quietly, on its own channel, and replaces one with the same id', async () => {
    const push = freshPush();
    const posted = await push.postSeatWatchNotice({
      identifier: 'n-1', title: 'Stopped watching COMP 271', body: 'b', data: { kind: 'stopped' }, categoryIdentifier: 'seat-watch-stopped',
    });
    expect(posted).toBe(true);
    expect(mockChannel).toHaveBeenCalledWith('seat-watch-changes', { name: 'Seat watch changes', importance: 2 });
    const request = mockSchedule.mock.calls[0][0];
    expect(request).toMatchObject({
      identifier: 'n-1',
      content: { title: 'Stopped watching COMP 271', body: 'b', data: { kind: 'stopped' }, categoryIdentifier: 'seat-watch-stopped' },
      trigger: { channelId: 'seat-watch-changes' },
    });

    await push.postSeatWatchNotice({ identifier: 'n-2', title: 't', body: 'b' });
    expect(mockSchedule.mock.calls[1][0].content).not.toHaveProperty('categoryIdentifier');
    expect(mockSchedule.mock.calls[1][0].content.data).toEqual({});
  });

  test('a notice that cannot be posted resolves false', async () => {
    const push = freshPush();
    mockSchedule.mockRejectedValue(new Error('denied'));
    expect(await push.postSeatWatchNotice({ identifier: 'n', title: 't', body: 'b' })).toBe(false);
  });

  test('dismissing a notification never throws, and needs an id', async () => {
    const push = freshPush();
    await push.dismissNotification('n-1');
    expect(mockDismiss).toHaveBeenCalledWith('n-1');
    mockDismiss.mockRejectedValue(new Error('gone'));
    await expect(push.dismissNotification('n-1')).resolves.toBeUndefined();
    mockDismiss.mockClear();
    await push.dismissNotification('');
    expect(mockDismiss).not.toHaveBeenCalled();
  });
});

test('iOS: no task is registered and no notice is posted', async () => {
  const push = freshPush();
  expect(await push.registerSeatAlertTask('the-task')).toBe(false);
  expect(await push.postSeatWatchNotice({ identifier: 'n', title: 't', body: 'b' })).toBe(false);
  expect(mockRegisterTask).not.toHaveBeenCalled();
  expect(mockSchedule).not.toHaveBeenCalled();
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

test('web: no task, no notice, nothing dismissed', async () => {
  Platform.OS = 'web';
  const push = freshPush();
  expect(await push.registerSeatAlertTask('the-task')).toBe(false);
  expect(await push.postSeatWatchNotice({ identifier: 'n', title: 't', body: 'b' })).toBe(false);
  await push.dismissNotification('n');
  expect(mockRegisterTask).not.toHaveBeenCalled();
  expect(mockSchedule).not.toHaveBeenCalled();
  expect(mockDismiss).not.toHaveBeenCalled();
});
