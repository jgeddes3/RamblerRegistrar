// leave-by-reminders.test.js — the on/off choice, and keeping the phone's
// scheduled notifications equal to the plan.
import { Platform } from 'react-native';

// A stand-in for the phone's scheduler: id -> request.
const mockScheduled = new Map();
let mockPermission = 'granted';
const mockRequest = jest.fn(async () => ({ status: mockPermission }));
let mockScheduleFails = false;
jest.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: { DATE: 'date' },
  AndroidImportance: { DEFAULT: 3 },
  getPermissionsAsync: jest.fn(async () => ({ status: mockPermission })),
  requestPermissionsAsync: (...a) => mockRequest(...a),
  setNotificationChannelAsync: jest.fn(async () => {}),
  getAllScheduledNotificationsAsync: jest.fn(async () =>
    [...mockScheduled.entries()].map(([identifier, r]) => ({ identifier, content: r.content, trigger: r.trigger }))),
  cancelScheduledNotificationAsync: jest.fn(async (id) => { mockScheduled.delete(id); }),
  scheduleNotificationAsync: jest.fn(async (r) => {
    if (mockScheduleFails) throw new Error('refused');
    mockScheduled.set(r.identifier, r);
    return r.identifier;
  }),
}));

import * as Notifications from 'expo-notifications';
import {
  LEAVE_BY_PREF_KEY, getLeaveBy, loadLeaveByPref, hydrateLeaveBy, setLeaveByEnabled,
  ensureNotificationPermission, refreshLeaveByReminders, leaveByStatusLine, __resetLeaveByForTests,
} from '../leave-by-reminders';

const storageOf = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: jest.fn(async (k) => (data.has(k) ? data.get(k) : null)),
    setItem: jest.fn(async (k, v) => { data.set(k, v); }),
  };
};

const BUILDINGS = [{ id: 'cuneo', name: 'Cuneo Hall', latitude: 41.9990, longitude: -87.6570, campus: 'LSC' }];
const HOME = { is_primary: 1, latitude: 41.9960, longitude: -87.6570 };
const SECTION = {
  class_number: '1', subject: 'COMP', catalog_number: '271', meeting_days: 'MoWeFr',
  meeting_time_start: '10:25AM', meeting_time_end: '11:15AM', building: 'Cuneo Hall',
};
const apiOf = (over = {}) => ({
  fetchSchedule: jest.fn(async () => ({ section_ids: ['1'] })),
  getSectionsByClassNumbers: jest.fn(async () => [SECTION]),
  fetchBuildings: jest.fn(async () => BUILDINGS),
  ...over,
});

const NOW = new Date(2026, 10, 2, 7, 0); // Monday Nov 2 2026, Fall in session
const refresh = (over = {}) =>
  refreshLeaveByReminders({ uid: 'u1', enabled: true, home: HOME, api: apiOf(), now: NOW, ...over });

const realOS = Platform.OS;
beforeEach(async () => {
  Platform.OS = 'ios';
  mockScheduled.clear();
  mockPermission = 'granted';
  mockScheduleFails = false;
  mockRequest.mockClear();
  jest.clearAllMocks();
  __resetLeaveByForTests();
  jest.spyOn(console, 'log').mockImplementation(() => {});
  await hydrateLeaveBy(storageOf({ [LEAVE_BY_PREF_KEY]: JSON.stringify({ uid: 'u1', enabled: true }) }), 'u1');
});
afterEach(() => {
  Platform.OS = realOS;
  console.log.mockRestore();
});

describe('the choice', () => {
  test('off until turned on, per account, and survives a reload', async () => {
    const storage = storageOf();
    expect(await loadLeaveByPref(storage, 'u1')).toBe(false);
    expect(await setLeaveByEnabled(storage, 'u1', true)).toBe(true);
    expect(getLeaveBy()).toMatchObject({ uid: 'u1', enabled: true, status: { state: 'pending' } });
    expect(await loadLeaveByPref(storage, 'u1')).toBe(true);
    expect(await loadLeaveByPref(storage, 'u2')).toBe(false); // another account on this phone
    expect(await loadLeaveByPref(storage, null)).toBe(false);
  });

  test('hydrating for another account, or nobody, starts off', async () => {
    const storage = storageOf({ [LEAVE_BY_PREF_KEY]: JSON.stringify({ uid: 'u1', enabled: true }) });
    expect(await hydrateLeaveBy(storage, 'u2')).toBe(false);
    expect(getLeaveBy()).toMatchObject({ uid: 'u2', enabled: false, status: { state: 'off' } });
    await hydrateLeaveBy(storage, null);
    expect(getLeaveBy()).toMatchObject({ uid: null, enabled: false });
  });

  test('a choice that cannot be stored goes back', async () => {
    const storage = storageOf();
    storage.setItem.mockRejectedValue(new Error('disk full'));
    await hydrateLeaveBy(storage, 'u1');
    expect(await setLeaveByEnabled(storage, 'u1', true)).toBe(false);
    expect(getLeaveBy().enabled).toBe(false);
  });

  test('unreadable storage reads as off', async () => {
    expect(await loadLeaveByPref(storageOf({ [LEAVE_BY_PREF_KEY]: 'not json' }), 'u1')).toBe(false);
  });
});

describe('permission', () => {
  test('asks only when not yet granted', async () => {
    expect(await ensureNotificationPermission()).toBe(true);
    expect(mockRequest).not.toHaveBeenCalled();
    mockPermission = 'denied';
    expect(await ensureNotificationPermission()).toBe(false);
    expect(mockRequest).toHaveBeenCalledTimes(1);
  });
});

describe('refreshLeaveByReminders', () => {
  test('schedules the plan as dated local notifications and reports the next one', async () => {
    const status = await refresh();
    expect(status).toMatchObject({ state: 'set', count: 12, termLabel: 'Fall 2026' }); // 4 weeks of Mo/We/Fr
    expect(mockScheduled.size).toBe(12);
    const first = mockScheduled.get('leave-by-20261102');
    expect(first.content.title).toMatch(/^Leave by \d+:\d\d AM for COMP 271$/);
    expect(first.content.data).toEqual({ kind: 'leave-by' });
    expect(first.trigger).toMatchObject({ type: 'date', channelId: 'leave-by' });
    expect(first.trigger.date).toEqual(new Date(status.nextAt));
    expect(getLeaveBy().status).toEqual(status);
  });

  test('running it again changes nothing; a changed schedule replaces what was set', async () => {
    await refresh();
    await refresh();
    expect(mockScheduled.size).toBe(12);

    // The class moves to Tuesdays and Thursdays.
    const moved = apiOf({ getSectionsByClassNumbers: jest.fn(async () => [{ ...SECTION, meeting_days: 'TuTh' }]) });
    const status = await refresh({ api: moved });
    expect(status.count).toBe(8);
    expect([...mockScheduled.keys()].every((id) => [2, 4].includes(
      new Date(2026, Number(id.slice(13, 15)) - 1, Number(id.slice(15, 17))).getDay()))).toBe(true);
  });

  test("other scheduled notifications are never touched", async () => {
    mockScheduled.set('something-else', { content: {}, trigger: {} });
    await refresh();
    await refresh({ enabled: false });
    expect([...mockScheduled.keys()]).toEqual(['something-else']);
  });

  test('turned off, signed out, or no address: everything set is cancelled', async () => {
    await refresh();
    expect(await refresh({ enabled: false })).toEqual({ state: 'off' });
    expect(mockScheduled.size).toBe(0);

    await refresh();
    await refresh({ uid: null });
    expect(mockScheduled.size).toBe(0);

    await refresh();
    expect(await refresh({ home: null })).toEqual({ state: 'none', reason: 'no-home' });
    expect(mockScheduled.size).toBe(0);
  });

  test('an empty schedule cancels and says there is nothing to remind about', async () => {
    await refresh();
    const status = await refresh({ api: apiOf({ fetchSchedule: jest.fn(async () => null) }) });
    expect(status).toEqual({ state: 'none', reason: 'no-classes', termLabel: 'Fall 2026' });
    expect(mockScheduled.size).toBe(0);
  });

  test('summer: nothing is in session', async () => {
    await refresh();
    expect(await refresh({ now: new Date(2026, 6, 1, 7, 0) })).toEqual({ state: 'none', reason: 'summer' });
    expect(mockScheduled.size).toBe(0);
  });

  test('a failed read leaves what is set alone', async () => {
    await refresh();
    const failing = [
      apiOf({ fetchSchedule: jest.fn(async () => { throw new Error('offline'); }) }),
      apiOf({ getSectionsByClassNumbers: jest.fn(async () => []) }),
      apiOf({ fetchBuildings: jest.fn(async () => []) }),
    ];
    for (const api of failing) {
      expect(await refresh({ api })).toEqual({ state: 'failed' });
      expect(mockScheduled.size).toBe(12);
    }
  });

  test('notifications turned off in Settings: says so, schedules nothing', async () => {
    mockPermission = 'denied';
    expect(await refresh()).toEqual({ state: 'blocked' });
    expect(Notifications.scheduleNotificationAsync).not.toHaveBeenCalled();
  });

  test('the phone refusing every reminder is a failure, not "nothing to set"', async () => {
    mockScheduleFails = true;
    expect(await refresh()).toEqual({ state: 'failed' });
  });

  test('syncs run in the order asked: a sign-out lands after a sync already under way', async () => {
    let release;
    const slow = apiOf({ fetchSchedule: jest.fn(() => new Promise((r) => { release = () => r({ section_ids: ['1'] }); })) });
    const first = refresh({ api: slow });
    const second = refresh({ uid: null });
    await new Promise((r) => setTimeout(r, 0));
    release();
    await Promise.all([first, second]);
    expect(mockScheduled.size).toBe(0);
  });

  test("a sync for an account that is no longer on screen does not overwrite the status", async () => {
    await hydrateLeaveBy(storageOf(), 'u2');
    await refresh(); // u1's sync finishing late
    expect(getLeaveBy()).toMatchObject({ uid: 'u2', status: { state: 'off' } });
  });

  test('web: nothing is called', async () => {
    Platform.OS = 'web';
    expect(await refresh()).toEqual({ state: 'off' });
    expect(Notifications.getAllScheduledNotificationsAsync).not.toHaveBeenCalled();
    expect(await ensureNotificationPermission()).toBe(false);
  });

  test('Android gets its channel before anything is scheduled', async () => {
    Platform.OS = 'android';
    await refresh();
    expect(Notifications.setNotificationChannelAsync).toHaveBeenCalledWith('leave-by', expect.objectContaining({ name: 'Leave-by reminders' }));
  });
});

describe('leaveByStatusLine', () => {
  const now = new Date(2026, 10, 2, 7, 0); // Monday
  test('says when the next reminder is', () => {
    const at = (d, h, m) => ({ state: 'set', count: 3, nextAt: new Date(2026, 10, d, h, m).getTime() });
    expect(leaveByStatusLine(at(2, 9, 55), now)).toBe('Next reminder today at 9:55 AM.');
    expect(leaveByStatusLine(at(3, 8, 30), now)).toBe('Next reminder tomorrow at 8:30 AM.');
    expect(leaveByStatusLine(at(6, 13, 5), now)).toBe('Next reminder on Friday at 1:05 PM.');
  });
  test('says why nothing is set', () => {
    expect(leaveByStatusLine({ state: 'none', reason: 'summer' }, now)).toMatch(/No term is in session/);
    expect(leaveByStatusLine({ state: 'none', reason: 'no-classes', termLabel: 'Fall 2026' }, now))
      .toBe('Nothing to remind you about yet. Reminders follow the classes on your Fall 2026 schedule.');
    expect(leaveByStatusLine({ state: 'blocked' }, now)).toMatch(/turned off for Rambler Registrar/);
    expect(leaveByStatusLine({ state: 'failed' }, now)).toMatch(/Could not update your reminders/);
  });
  test('off and pending say nothing', () => {
    expect(leaveByStatusLine({ state: 'off' }, now)).toBe('');
    expect(leaveByStatusLine({ state: 'pending' }, now)).toBe('');
    expect(leaveByStatusLine(null, now)).toBe('');
  });
});

describe('the tester\'s switch (test builds only)', () => {
  const { __setTestToolsForTests, setPretendTerm } = require('../test-tools');
  afterEach(() => __setTestToolsForTests({ enabled: false }));

  test('a pretend term gets reminders in the break, when the calendar has no term with classes', async () => {
    // Mon Dec 28 2026: Fall has ended and Spring has not started.
    const inBreak = new Date(2026, 11, 28, 7, 0);
    expect(await refresh({ now: inBreak })).toMatchObject({ state: 'none' }); // the real answer: nothing to set
    expect(mockScheduled.size).toBe(0);

    __setTestToolsForTests({ enabled: true });
    setPretendTerm('1272');
    const api = apiOf();
    const status = await refresh({ now: inBreak, api });
    expect(api.fetchSchedule).toHaveBeenCalledWith('u1', '1272');
    expect(status).toMatchObject({ state: 'set', termLabel: 'Spring 2027' });
    expect(mockScheduled.has('leave-by-20261228')).toBe(true);
  });
});
