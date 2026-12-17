// seat-alert-background.test.js — "Stop watching" and "Undo" pressed with the
// app closed or out of sight: the watch changes, and the answer is a notice
// in the shade. A change that can't be made says so and can be tried again.
const mockDismiss = jest.fn();
const mockPost = jest.fn();
const mockForget = jest.fn();
jest.mock('../push', () => ({
  dismissNotification: (...a) => mockDismiss(...a),
  postSeatWatchNotice: (...a) => mockPost(...a),
  forgetLastNotificationResponse: (...a) => mockForget(...a),
}));
jest.mock('../firestore-data', () => ({ addWatch: jest.fn(), removeWatch: jest.fn() }));
jest.mock('../firebaseConfig', () => ({ auth: { authStateReady: jest.fn().mockResolvedValue(), currentUser: null } }));

import {
  runSeatAlertAction, seatAlertTask, seatWatchNotice, isBackgroundAction, pressFromTaskData, SEAT_ALERT_TASK,
} from '../seat-alert-background';
import { __resetSeatAlertForTests } from '../seat-alert';
import { auth } from '../firebaseConfig';
import { removeWatch } from '../firestore-data';

const NAMED = { classNumber: '4821', termCode: '1272', courseCode: 'COMP 271', sectionNumber: '002' };
const press = (action, id = 'push-1', data = NAMED) => ({
  actionIdentifier: action,
  notification: { date: 1797430440000, request: { identifier: id, content: { title: 'Seat opened: COMP 271', body: 'b', data } } },
});

let deps;
beforeEach(() => {
  __resetSeatAlertForTests();
  mockDismiss.mockReset().mockResolvedValue();
  mockPost.mockReset().mockResolvedValue(true);
  mockForget.mockReset();
  deps = {
    getUid: jest.fn().mockResolvedValue('u1'),
    removeWatch: jest.fn().mockResolvedValue({ success: true }),
    addWatch: jest.fn().mockResolvedValue({ success: true }),
    refreshWidget: jest.fn().mockResolvedValue(),
    timeoutMs: 50,
  };
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => console.log.mockRestore());

test('the task has a name Android can keep', () => {
  expect(SEAT_ALERT_TASK).toBe('rambler-seat-alert-actions');
});

test('only the two buttons count as background presses', () => {
  expect(isBackgroundAction({ action: 'stop-watching' })).toBe(true);
  expect(isBackgroundAction({ action: 'undo-stop-watching' })).toBe(true);
  expect(isBackgroundAction({ action: 'open-locus' })).toBe(false);
  expect(isBackgroundAction(null)).toBe(false);
});

test('Stop watching removes the watch, clears the alert and posts a notice with Undo', async () => {
  expect(await runSeatAlertAction(press('stop-watching'), deps)).toBe('stopped');
  expect(deps.removeWatch).toHaveBeenCalledWith('u1', '4821');
  expect(mockDismiss).toHaveBeenCalledWith('push-1');
  expect(mockPost).toHaveBeenCalledTimes(1);
  expect(mockPost.mock.calls[0][0]).toEqual({
    identifier: 'seat-watch-1272-4821-push-1',
    title: 'Stopped watching COMP 271 Sec 002',
    body: "You won't get seat alerts for it.",
    categoryIdentifier: 'seat-watch-stopped',
    data: { ...NAMED, kind: 'stopped' },
  });
  expect(deps.refreshWidget).toHaveBeenCalledTimes(1);
  expect(mockForget).toHaveBeenCalledTimes(1);
});

test('Undo puts the watch back and replaces the notice it was pressed on', async () => {
  const notice = press('undo-stop-watching', 'seat-watch-1272-4821-push-1', { ...NAMED, kind: 'stopped' });
  expect(await runSeatAlertAction(notice, deps)).toBe('undone');
  expect(deps.addWatch).toHaveBeenCalledWith('u1', '1272', '4821');
  expect(deps.removeWatch).not.toHaveBeenCalled();
  expect(mockPost.mock.calls[0][0]).toEqual({
    identifier: 'seat-watch-1272-4821-push-1',
    title: 'Watching COMP 271 Sec 002 again',
    body: "You'll get an alert when a seat opens.",
    data: { ...NAMED, kind: 'rewatched' },
  });
  expect(deps.refreshWidget).toHaveBeenCalledTimes(1);
});

test('the same press handed over twice is done once', async () => {
  const both = await Promise.all([
    runSeatAlertAction(press('stop-watching'), deps),
    runSeatAlertAction(press('stop-watching'), deps),
  ]);
  expect(both.sort()).toEqual(['ignored', 'stopped']);
  expect(deps.removeWatch).toHaveBeenCalledTimes(1);
});

test('a watch that cannot be removed leaves the alert up, says so, and can be tried again', async () => {
  deps.removeWatch.mockResolvedValueOnce(null);
  expect(await runSeatAlertAction(press('stop-watching'), deps)).toBe('failed');
  expect(mockDismiss).not.toHaveBeenCalledWith('push-1');
  expect(mockPost.mock.calls[0][0]).toMatchObject({
    identifier: 'seat-watch-1272-4821-push-1-failed',
    title: "Couldn't stop watching",
    body: 'COMP 271 Sec 002 is still watched. You can stop watching it on the Schedule tab.',
    data: { kind: 'stop-failed' },
  });
  expect(mockPost.mock.calls[0][0].categoryIdentifier).toBeUndefined();
  expect(deps.refreshWidget).not.toHaveBeenCalled();

  // The same button, pressed again with a connection.
  expect(await runSeatAlertAction(press('stop-watching'), deps)).toBe('stopped');
  expect(mockDismiss).toHaveBeenCalledWith('seat-watch-1272-4821-push-1-failed');
  expect(mockDismiss).toHaveBeenCalledWith('push-1');
});

test('an Undo that fails says the section is no longer watched, and keeps the notice', async () => {
  deps.addWatch.mockResolvedValue(null);
  const notice = press('undo-stop-watching', 'notice-1', { ...NAMED, kind: 'stopped' });
  expect(await runSeatAlertAction(notice, deps)).toBe('failed');
  expect(mockPost.mock.calls[0][0]).toMatchObject({
    identifier: 'notice-1-failed',
    title: "Couldn't undo",
    body: 'COMP 271 Sec 002 is no longer watched. You can watch it again from Search.',
  });
  expect(mockDismiss).not.toHaveBeenCalled();
});

test('a write that never settles is given up on', async () => {
  deps.removeWatch.mockReturnValue(new Promise(() => {}));
  expect(await runSeatAlertAction(press('stop-watching'), deps)).toBe('failed');
  expect(mockPost.mock.calls[0][0]).toMatchObject({ title: "Couldn't stop watching" });
});

test('a write that throws is a failure, not a crash', async () => {
  deps.removeWatch.mockRejectedValue(new Error('offline'));
  expect(await runSeatAlertAction(press('stop-watching'), deps)).toBe('failed');
  expect(mockPost.mock.calls[0][0]).toMatchObject({ title: "Couldn't stop watching" });
});

test('nobody signed in: nothing is removed and the notice says it is still watched', async () => {
  deps.getUid.mockResolvedValue(null);
  expect(await runSeatAlertAction(press('stop-watching'), deps)).toBe('failed');
  expect(deps.removeWatch).not.toHaveBeenCalled();
  expect(mockPost.mock.calls[0][0]).toMatchObject({ title: "Couldn't stop watching" });
});

test('an alert from a backend that sends no course name still reads as a sentence', async () => {
  await runSeatAlertAction(press('stop-watching', 'push-2', { classNumber: '4821', termCode: '1272' }), deps);
  expect(mockPost.mock.calls[0][0].title).toBe('Stopped watching that section');
  expect(seatWatchNotice('stop-failed', { courseCode: '' }).body).toMatch(/^That section is still watched/);
});

test('anything else is ignored: other buttons, plain taps, other notifications, arriving pushes', async () => {
  expect(await runSeatAlertAction(press('open-locus'), deps)).toBe('ignored');
  expect(await runSeatAlertAction(press('expo.modules.notifications.actions.DEFAULT'), deps)).toBe('ignored');
  expect(await runSeatAlertAction(press('stop-watching', 'x', { other: 1 }), deps)).toBe('ignored');
  // What the task is handed when a push arrives: no press in it.
  expect(await runSeatAlertAction({ notification: null, data: { body: '{}' } }, deps)).toBe('ignored');
  expect(await runSeatAlertAction(undefined, deps)).toBe('ignored');
  expect(deps.getUid).not.toHaveBeenCalled();
  expect(mockPost).not.toHaveBeenCalled();
  expect(mockForget).not.toHaveBeenCalled();
});

test('a notice that cannot be posted changes nothing about what was done', async () => {
  mockPost.mockRejectedValue(new Error('no channel'));
  expect(await runSeatAlertAction(press('stop-watching'), deps)).toBe('stopped');
  expect(deps.removeWatch).toHaveBeenCalledTimes(1);
  expect(mockDismiss).toHaveBeenCalledWith('push-1');
});

test('unknown notice kinds have no words', () => {
  expect(seatWatchNotice('nope', NAMED)).toBeNull();
});

describe('the task Android runs', () => {
  test('uses the signed-in account read back from storage', async () => {
    auth.currentUser = { uid: 'u9', isAnonymous: false };
    removeWatch.mockResolvedValue({ success: true });
    await seatAlertTask({ data: press('stop-watching', 'push-task') });
    expect(auth.authStateReady).toHaveBeenCalled();
    expect(removeWatch).toHaveBeenCalledWith('u9', '4821');
    expect(mockPost.mock.calls[0][0]).toMatchObject({ title: 'Stopped watching COMP 271 Sec 002' });
  });

  test('a guest account is not an account with watches', async () => {
    auth.currentUser = { uid: 'anon', isAnonymous: true };
    removeWatch.mockClear();
    await seatAlertTask({ data: press('stop-watching', 'push-guest') });
    expect(removeWatch).not.toHaveBeenCalled();
    expect(mockPost.mock.calls[0][0]).toMatchObject({ title: "Couldn't stop watching" });
  });

  test('the press is found whether it is the payload or wrapped inside it', async () => {
    const stop = press('stop-watching', 'push-wrapped');
    expect(pressFromTaskData(stop)).toBe(stop);
    expect(pressFromTaskData({ notification: stop })).toBe(stop);
    // A push arriving: no press in either shape.
    expect(pressFromTaskData({ notification: null, data: { dataString: '{}' } })).toBeNull();
    expect(pressFromTaskData({ notification: { data: { dataString: '{}' } } })).toBeNull();
    expect(pressFromTaskData('x')).toBeNull();

    auth.currentUser = { uid: 'u9', isAnonymous: false };
    removeWatch.mockClear().mockResolvedValue({ success: true });
    await seatAlertTask({ data: { notification: stop } });
    expect(removeWatch).toHaveBeenCalledWith('u9', '4821');
  });

  test('an error or an empty payload does nothing', async () => {
    await seatAlertTask({ error: new Error('x'), data: press('stop-watching', 'push-err') });
    await seatAlertTask({});
    await seatAlertTask();
    expect(mockPost).not.toHaveBeenCalled();
  });
});
