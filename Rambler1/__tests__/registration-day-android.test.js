// registration-day-android.test.js — the registration-day notification on
// Android: the classes it is built from, and the hand-off to native code.
import { Platform } from 'react-native';

let mockModule = null;
const mockRequire = jest.fn(() => mockModule);
jest.mock('expo', () => ({ requireOptionalNativeModule: (...a) => mockRequire(...a) }));

import {
  registrationDaySupported, refreshRegistrationDay, cancelRegistrationDay,
  __resetRegistrationDayAndroidForTests,
} from '../registration-day-android';
import { loadRegistrationDay } from '../registration-day-data';
import { resolveWindow } from '../registration-window';

const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
// A sophomore registering for Fall 2027: Wed Apr 14, 2027 at 4:00 PM.
const windowAt = (now) => resolveWindow({ termCode: '1276', classYear: 'Sophomore', now });
const OPENS = at(2027, 4, 14, 16, 0);

const makeModule = () => ({
  scheduleRegistrationCountdown: jest.fn(async (opensAtMs, showAtMs) =>
    (Date.now() >= showAtMs ? 'shown' : 'scheduled')),
  cancelRegistrationCountdown: jest.fn(async () => true),
});
// In the order to register, as registration-plan.js lists them.
const CLASSES = [
  { code: 'COMP 271', classNumber: '4127', risk: 'full', enrollmentCap: 30, enrollmentTotal: 27, status: 'Open' },
  { code: 'HIST 101', classNumber: '2203', risk: 'open', enrollmentCap: 30, enrollmentTotal: 5, status: 'Open' },
];

const realOS = Platform.OS;
beforeEach(() => {
  Platform.OS = 'android';
  mockModule = makeModule();
  mockRequire.mockClear();
  __resetRegistrationDayAndroidForTests();
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  Platform.OS = realOS;
  console.log.mockRestore();
  jest.useRealTimers();
});

describe('the hand-off to Android', () => {
  it('a week out: scheduled to appear a day before, with the classes in order', async () => {
    const now = at(2027, 4, 8, 9, 0);
    jest.setSystemTime(now);
    const result = await refreshRegistrationDay({
      window: windowAt(now), termLabel: 'Fall 2027', classes: CLASSES, seatsAsOf: now, now,
    });
    expect(result).toBe('scheduled');
    expect(mockModule.scheduleRegistrationCountdown).toHaveBeenCalledWith(
      OPENS.getTime(),
      at(2027, 4, 13, 16, 0).getTime(), // 24 hours before
      'Fall 2027 registration opens at 4:00 PM',
      'Fall 2027 registration is open for you',
      'Register COMP 271 first. COMP 271: 3 seats, HIST 101: 25 seats. Seats as of 9:00 AM.',
      ['COMP 271 #4127: 3 seats', 'HIST 101 #2203: 25 seats'],
      'https://locus.luc.edu'
    );
  });

  it('on the day: shown now', async () => {
    const now = at(2027, 4, 14, 10, 0);
    jest.setSystemTime(now);
    expect(await refreshRegistrationDay({ window: windowAt(now), termLabel: 'Fall 2027', classes: CLASSES, now }))
      .toBe('shown');
  });

  it('with no window, or once it is long over, it is taken down', async () => {
    expect(await refreshRegistrationDay({ window: null, classes: CLASSES })).toBe('cancelled');
    const late = at(2027, 4, 14, 20, 0);
    // The window object still says Apr 14: it is the phase that is over.
    const win = { ...windowAt(at(2027, 4, 14, 10, 0)), hasOpened: true };
    expect(await refreshRegistrationDay({ window: win, classes: CLASSES, now: late })).toBe('cancelled');
    expect(mockModule.cancelRegistrationCountdown).toHaveBeenCalledTimes(2);
    expect(mockModule.scheduleRegistrationCountdown).not.toHaveBeenCalled();
  });

  it('a native failure is reported, never thrown', async () => {
    const now = at(2027, 4, 14, 10, 0);
    mockModule.scheduleRegistrationCountdown.mockRejectedValueOnce(new Error('boom'));
    expect(await refreshRegistrationDay({ window: windowAt(now), classes: CLASSES, now })).toBe('failed');
    mockModule.cancelRegistrationCountdown.mockRejectedValueOnce(new Error('boom'));
    expect(await cancelRegistrationDay()).toBe(false);
  });

  it('iOS, web, or a build without the module: unsupported, and nothing is called', async () => {
    for (const os of ['ios', 'web']) {
      __resetRegistrationDayAndroidForTests();
      Platform.OS = os;
      expect(registrationDaySupported()).toBe(false);
    }
    expect(mockRequire).not.toHaveBeenCalled();

    __resetRegistrationDayAndroidForTests();
    Platform.OS = 'android';
    mockModule = null;
    expect(registrationDaySupported()).toBe(false);
    expect(await refreshRegistrationDay({ window: windowAt(at(2027, 4, 14, 10)), classes: CLASSES })).toBe('unsupported');
    expect(await cancelRegistrationDay()).toBe(false);
  });

  it('the module is looked up once, by name', () => {
    expect(registrationDaySupported()).toBe(true);
    expect(registrationDaySupported()).toBe(true);
    expect(mockRequire).toHaveBeenCalledTimes(1);
    expect(mockRequire).toHaveBeenCalledWith('RamblerAndroid');
  });
});

describe('what it is built from', () => {
  const section = (subject, catalog_number, class_number, total, over = {}) => ({
    subject, catalog_number, class_number, section_number: '001', title: `${subject} ${catalog_number}`,
    status: 'Open', enrollment_cap: 30, enrollment_total: total, ...over,
  });
  // Fall 2026 history: COMP 271 was 90% full before a sophomore's slot;
  // HIST 101 took another ten days.
  const FILL = {
    'COMP 271': { term_code: '1266', class: 'day1-2', date_at_90: '2026-04-14', final_pct: 99, cap_changed: false },
    'HIST 101': { term_code: '1266', class: 'steady', date_at_90: '2026-04-24', final_pct: 92, cap_changed: false },
  };
  const ROWS = {
    2203: section('HIST', '101', '2203', 5),
    4127: section('COMP', '271', '4127', 27),
    6001: section('MATH', '162', '6001', 30, { status: 'Closed' }),
  };
  const api = () => ({
    // Saved in schedule order: HIST first.
    fetchSchedule: jest.fn(async () => ({ section_ids: ['2203', '4127'] })),
    fetchPlans: jest.fn(async () => ({})),
    fetchWatches: jest.fn(async () => [{ class_number: '6001', term_code: '1276' }, { class_number: '4127', term_code: '1276' }]),
    getSectionsByClassNumbers: jest.fn(async (_term, ids) => ids.map((id) => ROWS[id]).filter(Boolean)),
    fetchCourseDetail: jest.fn(async (code) => ({ code, fill_stats: FILL[code] ?? null })),
  });
  const now = at(2027, 4, 14, 10, 0);

  it('takes the list and its order from the shared registration plan, and adds seats', async () => {
    const a = api();
    const got = await loadRegistrationDay({ uid: 'u1', window: windowAt(now), api: a, now });
    expect(got.state).toBe('ok');
    expect(got.seatsAsOf).toBe(now);
    expect(a.fetchSchedule).toHaveBeenCalledWith('u1', '1276');
    // Likely full first, whatever order the schedule was saved in.
    expect(got.classes.map((c) => [c.code, c.classNumber, c.risk, c.enrollmentTotal, c.status])).toEqual([
      ['COMP 271', '4127', 'full', 27, 'Open'],
      ['HIST 101', '2203', 'open', 5, 'Open'],
    ]);
  });

  it('lists watched sections that are not on the schedule separately', async () => {
    const got = await loadRegistrationDay({ uid: 'u1', window: windowAt(now), api: api(), now });
    // 4127 is watched too, but it is already on the schedule.
    expect(got.watching).toEqual([{
      code: 'MATH 162', section: '001', classNumber: '6001', risk: null,
      enrollmentCap: 30, enrollmentTotal: 30, status: 'Closed',
    }]);
  });

  it('with no sections saved, falls back to the planned courses, without class numbers or seats', async () => {
    const a = api();
    a.fetchSchedule.mockResolvedValue(null);
    a.fetchWatches.mockResolvedValue([]);
    a.fetchPlans.mockResolvedValue({ '1276': ['HIST 101', 'COMP 271'] });
    const got = await loadRegistrationDay({ uid: 'u1', window: windowAt(now), api: a, now });
    expect(got.classes.map((c) => [c.code, c.classNumber, c.risk])).toEqual([
      ['COMP 271', '', 'full'], ['HIST 101', '', 'open'],
    ]);
    expect(got.seatsAsOf).toBeNull();
    expect(a.getSectionsByClassNumbers).not.toHaveBeenCalled();
  });

  it('nothing planned is ok, with no classes', async () => {
    const a = api();
    a.fetchSchedule.mockResolvedValue(null);
    a.fetchWatches.mockResolvedValue([]);
    expect(await loadRegistrationDay({ uid: 'u1', window: windowAt(now), api: a, now })).toEqual({
      state: 'ok', classes: [], watching: [], seatsAsOf: null,
    });
  });

  it('a failed schedule read is failed, not empty', async () => {
    const a = api();
    a.fetchSchedule.mockRejectedValue(new Error('offline'));
    expect(await loadRegistrationDay({ uid: 'u1', window: windowAt(now), api: a, now })).toEqual({ state: 'failed' });
    expect(await loadRegistrationDay({ uid: null, window: windowAt(now), api: api(), now })).toEqual({ state: 'failed' });
    expect(await loadRegistrationDay({ uid: 'u1', window: null, api: api(), now })).toEqual({ state: 'failed' });
  });
});
