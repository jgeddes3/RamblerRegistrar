// test-tools.test.js — the tester's switch: what it changes when on, and
// that it changes nothing in the app people download.
import fs from 'fs';
import path from 'path';
import {
  TEST_TOOLS_KEY, testToolsEnabled, getTestTools, pretendTerm, pretendWindow, setPretendTerm,
  setPretendWindowIn, clearTestTools, hydrateTestTools, pretendTermChoices, testSeatAlertContent,
  subscribeTestTools, __setTestToolsForTests,
} from '../test-tools';
import { loadInSessionSchedule } from '../in-session-schedule';
import { buildWidgetSnapshot } from '../widget-snapshot';

const ROOT = path.join(__dirname, '..');
const storageOf = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: jest.fn(async (k) => (data.has(k) ? data.get(k) : null)),
    setItem: jest.fn(async (k, v) => { data.set(k, v); }),
  };
};
const DEC_28 = new Date(2026, 11, 28, 9, 0); // a Monday in the break: no term has classes
const SECTION = {
  class_number: '4821', subject: 'COMP', catalog_number: '271', section_number: '002', title: 'Data Structures',
  meeting_days: 'MoWeFr', meeting_time_start: '10:25AM', meeting_time_end: '11:15AM', building: 'Cuneo Hall',
};
const BUILDINGS = [{ id: 'cuneo', name: 'Cuneo Hall', latitude: 41.999, longitude: -87.657, campus: 'LSC' }];
const apiOf = () => ({
  fetchSchedule: jest.fn(async () => ({ section_ids: ['4821'] })),
  getSectionsByClassNumbers: jest.fn(async () => [SECTION]),
  fetchBuildings: jest.fn(async () => BUILDINGS),
});

afterEach(() => __setTestToolsForTests({ enabled: false }));

describe('in the app people download (test tools off)', () => {
  beforeEach(() => __setTestToolsForTests({ enabled: false }));

  test('nothing can be turned on', () => {
    expect(testToolsEnabled()).toBe(false);
    expect(setPretendTerm('1272')).toBe(false);
    expect(setPretendWindowIn(10)).toBe(false);
    expect(getTestTools()).toEqual({ termCode: null, windowAt: null });
    expect(pretendTerm(DEC_28)).toBeNull();
    expect(pretendWindow('1276', DEC_28)).toBeNull();
  });

  test('what a test build left in storage on the same phone is never read', async () => {
    const storage = storageOf({ [TEST_TOOLS_KEY]: JSON.stringify({ termCode: '1272', windowAt: Date.now() + 60000 }) });
    await hydrateTestTools(storage);
    expect(storage.getItem).not.toHaveBeenCalled();
    expect(pretendTerm(DEC_28)).toBeNull();
    expect(pretendWindow('1276', DEC_28)).toBeNull();
  });

  test('even with values somehow set, the answers are the real ones', async () => {
    __setTestToolsForTests({ enabled: false, termCode: '1272', windowAt: DEC_28.getTime() + 60000 });
    expect(pretendTerm(DEC_28)).toBeNull();
    expect(pretendWindow('1276', DEC_28)).toBeNull();
    // The schedule is read for the calendar's term (Fall 2026 in December), with its real dates.
    const api = apiOf();
    const loaded = await loadInSessionSchedule({ uid: 'u1', api, now: DEC_28 });
    expect(api.fetchSchedule).toHaveBeenCalledWith('u1', '1266');
    expect(loaded.dates).toEqual({ start: new Date(2026, 7, 21), end: new Date(2026, 11, 20) });
  });

  test('the build flag is off under the test runner and comes only from the test profile', () => {
    const source = fs.readFileSync(path.join(ROOT, 'test-tools.js'), 'utf8');
    expect(source).toContain("process.env.EXPO_PUBLIC_TEST_TOOLS === '1'");
    const eas = JSON.parse(fs.readFileSync(path.join(ROOT, 'eas.json'), 'utf8'));
    expect(eas.build.testflight.env.EXPO_PUBLIC_TEST_TOOLS).toBe('1');
    // The store profile must not carry it, by itself or by inheritance.
    expect(eas.build.production.env).toBeUndefined();
    expect(eas.build.production.extends).toBeUndefined();
    // Same server settings as the store build, or a test build has no Firebase keys.
    expect(eas.build.testflight).toMatchObject({ extends: 'production', environment: 'production' });
    expect(eas.submit.testflight).toBeDefined();
  });

  test('the screen and its row exist only behind the switch', () => {
    const app = fs.readFileSync(path.join(ROOT, 'App.js'), 'utf8');
    expect(app).toMatch(/\{TEST_TOOLS_BUILD \? \(\s*<Stack\.Screen name="TestTools"/);
    const more = fs.readFileSync(path.join(ROOT, 'screens', 'MoreScreen.js'), 'utf8');
    expect(more).toContain('testToolsEnabled() ? [...MENU_ROWS, TEST_TOOLS_ROW] : MENU_ROWS');
  });
});

describe('in a test build (test tools on)', () => {
  beforeEach(() => __setTestToolsForTests({ enabled: true }));

  test('a pretend term is treated as in session, with dates that span today', async () => {
    const heard = jest.fn();
    subscribeTestTools(heard);
    expect(setPretendTerm('1272')).toBe(true);
    expect(heard).toHaveBeenCalledTimes(1);
    const term = pretendTerm(DEC_28);
    expect(term).toMatchObject({ code: '1272', label: 'Spring 2027' });
    expect(term.dates.start < DEC_28 && DEC_28 < term.dates.end).toBe(true);

    // The loader follows it: Spring's schedule is read in December.
    const api = apiOf();
    const loaded = await loadInSessionSchedule({ uid: 'u1', api, now: DEC_28 });
    expect(api.fetchSchedule).toHaveBeenCalledWith('u1', '1272');
    expect(loaded).toMatchObject({ state: 'ok', term: { code: '1272', label: 'Spring 2027' }, dates: term.dates });

    // And the widget's snapshot carries those dates, so the widget has classes today.
    const snapshot = buildWidgetSnapshot({ loaded, home: null, now: DEC_28 });
    expect(snapshot.term.code).toBe('1272');
    expect(snapshot.term.start <= '2026-12-28' && snapshot.term.end >= '2026-12-28').toBe(true);
    expect(snapshot.blocks.length).toBeGreaterThan(0);
  });

  test('summer with a pretend term is not summer', async () => {
    const july = new Date(2026, 6, 1);
    expect((await loadInSessionSchedule({ uid: 'u1', api: apiOf(), now: july })).state).toBe('summer');
    setPretendTerm('1266');
    expect((await loadInSessionSchedule({ uid: 'u1', api: apiOf(), now: july })).state).toBe('ok');
  });

  test('a pretend window is "yours", minutes from now, and opens on time', () => {
    setPretendWindowIn(123, undefined, DEC_28);
    const window = pretendWindow('1276', DEC_28);
    expect(window).toMatchObject({ termCode: '1276', source: 'yours', hasOpened: false });
    expect(window.opensAt.getTime() - DEC_28.getTime()).toBe(123 * 60000);
    const later = new Date(DEC_28.getTime() + 124 * 60000);
    expect(pretendWindow('1276', later).hasOpened).toBe(true);
  });

  test('clearing goes back to the real date and window', () => {
    setPretendTerm('1272');
    setPretendWindowIn(10);
    clearTestTools();
    expect(getTestTools()).toEqual({ termCode: null, windowAt: null });
    expect(pretendTerm(DEC_28)).toBeNull();
    setPretendWindowIn(10);
    setPretendWindowIn(null);
    expect(pretendWindow('1276', DEC_28)).toBeNull();
  });

  test('choices survive a restart; odd stored values are dropped', async () => {
    const storage = storageOf();
    setPretendTerm('1272', storage);
    setPretendWindowIn(10, storage, DEC_28);
    await new Promise((r) => setTimeout(r, 0));
    const saved = JSON.parse(storage.data.get(TEST_TOOLS_KEY));
    expect(saved).toEqual({ termCode: '1272', windowAt: DEC_28.getTime() + 600000 });

    __setTestToolsForTests({ enabled: true }); // a new launch
    await hydrateTestTools(storage);
    expect(getTestTools()).toEqual(saved);

    __setTestToolsForTests({ enabled: true });
    await hydrateTestTools(storageOf({ [TEST_TOOLS_KEY]: JSON.stringify({ termCode: 'DROP TABLE', windowAt: 'soon' }) }));
    expect(getTestTools()).toEqual({ termCode: null, windowAt: null });
    await hydrateTestTools(storageOf({ [TEST_TOOLS_KEY]: 'not json' }));
    expect(getTestTools()).toEqual({ termCode: null, windowAt: null });
  });

  test('the two terms offered are the one behind and the one ahead', () => {
    expect(pretendTermChoices(new Date(2026, 11, 28))).toEqual([
      { code: '1266', label: 'Fall 2026' }, { code: '1272', label: 'Spring 2027' },
    ]);
    expect(pretendTermChoices(new Date(2027, 2, 1))).toEqual([
      { code: '1272', label: 'Spring 2027' }, { code: '1276', label: 'Fall 2027' },
    ]);
  });
});

describe('the test seat alert', () => {
  test('is the notification the backend would send for that section', () => {
    const content = testSeatAlertContent(SECTION, '1272');
    expect(content).toEqual({
      title: 'Seat opened: COMP 271',
      body: 'COMP 271 Sec 002 (MoWeFr 10:25AM-11:15AM) is now Open. Grab it in LOCUS!',
      categoryIdentifier: 'seat-open',
      data: { classNumber: '4821', termCode: '1272', courseCode: 'COMP 271', sectionNumber: '002' },
      sound: true,
    });
  });

  test('the app reads it exactly as it reads a real one', () => {
    const { seatAlertFromResponse, SEAT_OPEN_CATEGORY } = require('../seat-alert');
    const content = testSeatAlertContent(SECTION, '1272');
    expect(content.categoryIdentifier).toBe(SEAT_OPEN_CATEGORY);
    const alert = seatAlertFromResponse({
      actionIdentifier: 'stop-watching',
      notification: { date: 1797430440, request: { identifier: 'local-1', content } },
    });
    expect(alert).toMatchObject({
      classNumber: '4821', termCode: '1272', courseCode: 'COMP 271', sectionNumber: '002',
      title: 'Seat opened: COMP 271', action: 'stop-watching',
    });
  });

  test('its wording matches the backend line for line', () => {
    const poller = fs.readFileSync(path.join(ROOT, '..', 'backend', 'watch-poller.js'), 'utf8');
    expect(poller).toContain('title: `Seat opened: ${courseCode}`');
    expect(poller).toContain("is now Open. Grab it in LOCUS!`");
    expect(poller).toContain("const SEAT_OPEN_CATEGORY = 'seat-open'");
  });
});
