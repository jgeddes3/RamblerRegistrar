// calendar-sync.test.js — keeping the phone's "Rambler Registrar" calendar
// equal to the account's schedules. The phone's calendar is a fake in memory.
import { Platform } from 'react-native';

// ---- the phone's calendar store ------------------------------------------------
const mockPhone = {
  permission: 'granted', askAnswer: 'granted', asked: 0,
  calendars: [], events: new Map(), nextId: 1, failCreate: null, deletes: [],
};
jest.mock('expo-calendar', () => ({
  EntityTypes: { EVENT: 'event' },
  Frequency: { WEEKLY: 'weekly' },
  CalendarAccessLevel: { OWNER: 'owner' },
  getCalendarPermissionsAsync: jest.fn(async () => ({ status: mockPhone.permission })),
  requestCalendarPermissionsAsync: jest.fn(async () => {
    mockPhone.asked += 1;
    mockPhone.permission = mockPhone.askAnswer;
    return { status: mockPhone.permission };
  }),
  getCalendarsAsync: jest.fn(async () => mockPhone.calendars.slice()),
  getDefaultCalendarAsync: jest.fn(async () => ({ id: 'default', source: { id: 'icloud', name: 'iCloud' } })),
  createCalendarAsync: jest.fn(async (details) => {
    const id = `cal${mockPhone.nextId++}`;
    mockPhone.calendars.push({ id, ...details });
    return id;
  }),
  deleteCalendarAsync: jest.fn(async (id) => {
    mockPhone.calendars = mockPhone.calendars.filter((c) => c.id !== id);
    for (const [eid, e] of mockPhone.events) if (e.calendarId === id) mockPhone.events.delete(eid);
  }),
  createEventAsync: jest.fn(async (calendarId, data) => {
    if (mockPhone.failCreate && mockPhone.failCreate(data)) throw new Error('calendar is read-only');
    const id = `ev${mockPhone.nextId++}`;
    mockPhone.events.set(id, { calendarId, ...data });
    return id;
  }),
  deleteEventAsync: jest.fn(async (id, options) => {
    mockPhone.deletes.push({ id, options });
    if (!mockPhone.events.has(id)) throw new Error('no such event');
    mockPhone.events.delete(id);
  }),
}));

import * as Calendar from 'expo-calendar';
import {
  CALENDAR_PREF_KEY, CALENDAR_TITLE, getCalendarSync, hydrateCalendarSync, setCalendarSyncEnabled,
  ensureCalendarPermission, refreshCalendar, loadCalendarSchedules, calendarStatusLine,
  __resetCalendarSyncForTests,
} from '../calendar-sync';
import { __resetTermForTests } from '../term';

const makeStorage = () => {
  const data = new Map();
  return {
    data,
    getItem: jest.fn(async (k) => (data.has(k) ? data.get(k) : null)),
    setItem: jest.fn(async (k, v) => { data.set(k, v); }),
  };
};
const stored = (storage) => JSON.parse(storage.data.get(CALENDAR_PREF_KEY));

const SPRING = { code: '1272', label: 'Spring 2027' };
const COMP170 = {
  class_number: '3119', subject: 'COMP', catalog_number: '170', section_number: '001', title: 'Intro to OOP',
  meeting_days: 'TuTh', meeting_time_start: '1:00PM', meeting_time_end: '2:15PM', room: 'Dumbach 234',
};
const MATH131 = {
  class_number: '4021', subject: 'MATH', catalog_number: '131', section_number: '002', title: 'Applied Calculus I',
  meeting_days: 'MoWeFr', meeting_time_start: '9:20AM', meeting_time_end: '10:10AM', building: 'Cuneo Hall',
};
const ok = (...sections) => async () => ({ state: 'ok', terms: [{ term: SPRING, sections }] });
const titles = () => [...mockPhone.events.values()].map((e) => e.title).sort();

let storage;
const UID = 'student-1';
const sync = (load, extra = {}) => refreshCalendar({ storage, uid: UID, enabled: true, load, ...extra });

beforeEach(async () => {
  __resetCalendarSyncForTests();
  Platform.OS = 'ios';
  Object.assign(mockPhone, {
    permission: 'granted', askAnswer: 'granted', asked: 0,
    calendars: [], events: new Map(), nextId: 1, failCreate: null, deletes: [],
  });
  jest.clearAllMocks();
  storage = makeStorage();
  await setCalendarSyncEnabled(storage, UID, true);
});

describe('the choice', () => {
  test('is off until turned on, and is remembered per account', async () => {
    const fresh = makeStorage();
    expect(await hydrateCalendarSync(fresh, UID)).toBe(false);
    expect(getCalendarSync()).toEqual({ uid: UID, enabled: false, status: { state: 'off' } });
    expect(await setCalendarSyncEnabled(fresh, UID, true)).toBe(true);
    expect(await hydrateCalendarSync(fresh, UID)).toBe(true);
    expect(getCalendarSync().status).toEqual({ state: 'pending' });
    expect(await hydrateCalendarSync(fresh, 'someone-else')).toBe(false); // another account on this phone
  });

  test('goes back when it cannot be stored', async () => {
    const broken = makeStorage();
    broken.setItem.mockRejectedValue(new Error('disk full'));
    await hydrateCalendarSync(broken, UID);
    expect(await setCalendarSyncEnabled(broken, UID, true)).toBe(false);
    expect(getCalendarSync().enabled).toBe(false);
  });

  test('unreadable storage reads as off', async () => {
    storage.data.set(CALENDAR_PREF_KEY, '{not json');
    expect(await hydrateCalendarSync(storage, UID)).toBe(false);
  });
});

describe('permission', () => {
  test('asks only when not yet granted', async () => {
    expect(await ensureCalendarPermission()).toBe(true);
    expect(mockPhone.asked).toBe(0);
    mockPhone.permission = 'undetermined';
    expect(await ensureCalendarPermission()).toBe(true);
    expect(mockPhone.asked).toBe(1);
  });
  test('a refusal is false', async () => {
    mockPhone.permission = 'undetermined';
    mockPhone.askAnswer = 'denied';
    expect(await ensureCalendarPermission()).toBe(false);
  });
  test('web has no calendar', async () => {
    Platform.OS = 'web';
    expect(await ensureCalendarPermission()).toBe(false);
    expect(await sync(ok(COMP170))).toEqual({ state: 'off' });
    expect(Calendar.createCalendarAsync).not.toHaveBeenCalled();
  });
});

describe('a sync', () => {
  test('the first one makes our calendar and puts one weekly event per class day in it', async () => {
    const status = await sync(ok(COMP170, MATH131));
    expect(status).toEqual({ state: 'set', count: 5, classes: 2 });
    expect(mockPhone.calendars).toHaveLength(1);
    expect(mockPhone.calendars[0]).toMatchObject({ title: CALENDAR_TITLE, entityType: 'event', sourceId: 'icloud' });
    expect(mockPhone.events.size).toBe(5);
    const tue = [...mockPhone.events.values()].find((e) => e.startDate.getDay() === 2);
    expect(tue).toMatchObject({
      calendarId: mockPhone.calendars[0].id,
      title: 'COMP 170 Intro to OOP',
      location: 'Dumbach 234',
      startDate: new Date(2027, 0, 19, 13, 0),
      endDate: new Date(2027, 0, 19, 14, 15),
      recurrenceRule: { frequency: 'weekly', interval: 1, endDate: new Date(2027, 4, 8, 23, 59, 59) },
    });
    expect(stored(storage).calendarId).toBe(mockPhone.calendars[0].id);
    expect(Object.keys(stored(storage).events)).toHaveLength(5);
  });

  test('Android keeps the calendar on the phone', async () => {
    Platform.OS = 'android';
    await sync(ok(COMP170));
    expect(mockPhone.calendars[0].source).toEqual({ isLocalAccount: true, name: CALENDAR_TITLE });
    expect(Calendar.getDefaultCalendarAsync).not.toHaveBeenCalled();
  });

  test('a second sync with nothing changed writes nothing', async () => {
    await sync(ok(COMP170, MATH131));
    jest.clearAllMocks();
    expect(await sync(ok(COMP170, MATH131))).toEqual({ state: 'set', count: 5, classes: 2 });
    expect(Calendar.createEventAsync).not.toHaveBeenCalled();
    expect(Calendar.deleteEventAsync).not.toHaveBeenCalled();
    expect(Calendar.createCalendarAsync).not.toHaveBeenCalled();
  });

  test('dropping a class takes its events out and leaves the rest', async () => {
    await sync(ok(COMP170, MATH131));
    jest.clearAllMocks();
    expect(await sync(ok(COMP170))).toEqual({ state: 'set', count: 2, classes: 1 });
    expect(titles()).toEqual(['COMP 170 Intro to OOP', 'COMP 170 Intro to OOP']);
    expect(Calendar.createEventAsync).not.toHaveBeenCalled();
    // the whole weekly run, not one meeting
    for (const d of mockPhone.deletes) expect(d.options).toEqual({ futureEvents: true });
  });

  test('a class that moved rooms is rewritten, and only that class', async () => {
    await sync(ok(COMP170, MATH131));
    jest.clearAllMocks();
    mockPhone.deletes = [];
    await sync(ok({ ...COMP170, room: 'Cuneo 101' }, MATH131));
    expect(mockPhone.deletes).toHaveLength(2);
    expect(Calendar.createEventAsync).toHaveBeenCalledTimes(2);
    expect(mockPhone.events.size).toBe(5);
    expect([...mockPhone.events.values()].filter((e) => e.location === 'Cuneo 101')).toHaveLength(2);
  });

  test('an empty schedule empties the calendar and says there is nothing to add', async () => {
    await sync(ok(COMP170));
    expect(await sync(ok())).toEqual({ state: 'none' });
    expect(mockPhone.events.size).toBe(0);
  });

  test('with nothing to add, no calendar is made', async () => {
    expect(await sync(ok({ ...COMP170, meeting_days: 'TBA' }))).toEqual({ state: 'none' });
    expect(Calendar.createCalendarAsync).not.toHaveBeenCalled();
  });

  test('a calendar the student deleted is made again with everything in it', async () => {
    await sync(ok(COMP170));
    await Calendar.deleteCalendarAsync(mockPhone.calendars[0].id);
    expect(await sync(ok(COMP170))).toEqual({ state: 'set', count: 2, classes: 1 });
    expect(mockPhone.calendars).toHaveLength(1);
    expect(mockPhone.events.size).toBe(2);
  });

  test('an event the student deleted themselves is not a failure when its class is dropped', async () => {
    await sync(ok(COMP170, MATH131));
    for (const [id, e] of mockPhone.events) if (e.title.startsWith('MATH')) mockPhone.events.delete(id);
    expect(await sync(ok(COMP170))).toEqual({ state: 'set', count: 2, classes: 1 });
  });

  test('a schedule that could not be read leaves the calendar alone', async () => {
    await sync(ok(COMP170, MATH131));
    jest.clearAllMocks();
    expect(await sync(async () => ({ state: 'failed' }))).toEqual({ state: 'failed' });
    expect(mockPhone.events.size).toBe(5);
    expect(Calendar.deleteEventAsync).not.toHaveBeenCalled();
  });

  test('without calendar access nothing is read or written', async () => {
    mockPhone.permission = 'denied';
    const load = jest.fn(ok(COMP170));
    expect(await sync(load)).toEqual({ state: 'blocked' });
    expect(load).not.toHaveBeenCalled();
    expect(mockPhone.calendars).toHaveLength(0);
  });

  test('an event the phone refuses is reported, and what was written is remembered', async () => {
    mockPhone.failCreate = (data) => data.title.startsWith('MATH');
    expect(await sync(ok(COMP170, MATH131))).toEqual({ state: 'failed' });
    expect(Object.keys(stored(storage).events)).toHaveLength(2);
    // next time only the missing ones are tried
    mockPhone.failCreate = null;
    jest.clearAllMocks();
    expect(await sync(ok(COMP170, MATH131))).toEqual({ state: 'set', count: 5, classes: 2 });
    expect(Calendar.createEventAsync).toHaveBeenCalledTimes(3);
  });

  test('never throws, whatever the phone does', async () => {
    await sync(ok(COMP170)); // so the next one has a calendar to look for
    Calendar.getCalendarsAsync.mockRejectedValueOnce(new Error('calendar database is locked'));
    await expect(sync(ok(COMP170))).resolves.toEqual({ state: 'failed' });
    expect(mockPhone.events.size).toBe(2); // and what was there is still there
  });
});

describe('turning it off', () => {
  test('takes our calendar, and every event in it, back out', async () => {
    await sync(ok(COMP170, MATH131));
    await setCalendarSyncEnabled(storage, UID, false);
    expect(await refreshCalendar({ storage, uid: UID, enabled: false })).toEqual({ state: 'off' });
    expect(mockPhone.calendars).toHaveLength(0);
    expect(mockPhone.events.size).toBe(0);
    expect(stored(storage)).toEqual({ uid: UID, enabled: false, calendarId: null, events: {} });
  });

  test('leaves the student\'s other calendars alone', async () => {
    mockPhone.calendars.push({ id: 'personal', title: 'Home' });
    mockPhone.events.set('dentist', { calendarId: 'personal', title: 'Dentist' });
    await sync(ok(COMP170));
    await setCalendarSyncEnabled(storage, UID, false);
    await refreshCalendar({ storage, uid: UID, enabled: false });
    expect(mockPhone.calendars.map((c) => c.id)).toEqual(['personal']);
    expect([...mockPhone.events.keys()]).toEqual(['dentist']);
  });

  test('signing out leaves the calendar on the phone', async () => {
    await sync(ok(COMP170));
    expect(await refreshCalendar({ storage, uid: null, enabled: false })).toEqual({ state: 'off' });
    expect(mockPhone.events.size).toBe(2);
  });
});

describe('loadCalendarSchedules', () => {
  // Dec 17 2026: Fall 2026 is in session and Spring 2027 is being registered for.
  const NOW = new Date(2026, 11, 17);
  beforeEach(() => __resetTermForTests(NOW));

  test('reads the schedule of every term the Schedule tab offers', async () => {
    const api = {
      fetchSchedule: jest.fn(async (uid, code) => ({ section_ids: code === '1272' ? ['3119'] : [] })),
      getSectionsByClassNumbers: jest.fn(async () => [COMP170]),
    };
    const loaded = await loadCalendarSchedules({ uid: UID, api, now: NOW });
    expect(loaded.state).toBe('ok');
    expect(loaded.terms.map((t) => [t.term.code, t.sections.length])).toEqual([['1266', 0], ['1272', 1]]);
    expect(api.getSectionsByClassNumbers).toHaveBeenCalledTimes(1);
    expect(api.getSectionsByClassNumbers).toHaveBeenCalledWith('1272', ['3119']);
  });

  test('a failed read is failed, not an empty schedule', async () => {
    const throws = { fetchSchedule: jest.fn(async () => { throw new Error('offline'); }), getSectionsByClassNumbers: jest.fn() };
    expect(await loadCalendarSchedules({ uid: UID, api: throws, now: NOW })).toEqual({ state: 'failed' });
    const noRows = {
      fetchSchedule: jest.fn(async () => ({ section_ids: ['3119'] })),
      getSectionsByClassNumbers: jest.fn(async () => []),
    };
    expect(await loadCalendarSchedules({ uid: UID, api: noRows, now: NOW })).toEqual({ state: 'failed' });
    expect(await loadCalendarSchedules({ uid: null, api: noRows, now: NOW })).toEqual({ state: 'failed' });
  });
});

describe('the line under the switch', () => {
  test('says what is in the calendar', () => {
    expect(calendarStatusLine({ state: 'set', count: 5, classes: 2 }))
      .toBe('2 classes are in the "Rambler Registrar" calendar on this phone. It updates when your schedule changes.');
    expect(calendarStatusLine({ state: 'set', count: 2, classes: 1 })).toMatch(/^1 class is in/);
  });
  test('says why nothing is', () => {
    expect(calendarStatusLine({ state: 'none' })).toMatch(/nothing to add/);
    expect(calendarStatusLine({ state: 'blocked' })).toMatch(/not allowed to use your calendar/);
    expect(calendarStatusLine({ state: 'failed' })).toMatch(/Could not update your calendar/);
  });
  test('says nothing while off or still syncing', () => {
    expect(calendarStatusLine({ state: 'off' })).toBe('');
    expect(calendarStatusLine({ state: 'pending' })).toBe('');
    expect(calendarStatusLine(null)).toBe('');
  });
  test('has no em dash (the app shows it as is)', () => {
    for (const state of ['set', 'none', 'blocked', 'failed']) {
      expect(calendarStatusLine({ state, classes: 2 })).not.toMatch(/—/);
    }
  });
});

describe('a Rome Center class', () => {
  const ROME = {
    class_number: '5002', term_code: '1272', subject: 'FNAR', catalog_number: '342', section_number: '03',
    title: 'Art in Rome', meeting_days: 'We', meeting_time_start: '9:00AM', meeting_time_end: '12:00PM',
    room: 'TBA', building: 'TBA',
  };
  test('is written with the Rome time zone; a Chicago class has none', async () => {
    await sync(ok(ROME, COMP170));
    const calls = Calendar.createEventAsync.mock.calls.map(([, data]) => data);
    const rome = calls.find((d) => d.title.startsWith('FNAR 342'));
    expect(rome.timeZone).toBe('Europe/Rome');
    expect(rome.endTimeZone).toBe('Europe/Rome');
    expect(rome.startDate.toISOString()).toBe('2027-01-20T08:00:00.000Z'); // Wed 9:00 in Rome
    const chicago = calls.find((d) => d.title.startsWith('COMP 170'));
    expect('timeZone' in chicago).toBe(false);
  });
});
