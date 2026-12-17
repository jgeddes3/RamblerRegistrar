// widget-bridge.test.js — handing the snapshot to the widget: nothing throws,
// no widget means no-ops, and an unchanged schedule isn't written twice.
import { Platform } from 'react-native';

// A stand-in for the Swift module: one string per (group, key).
const mockStore = new Map();
let mockModule = null;
let mockStorageMissing = false; // a build without the App Group entitlement
const mockReloads = [];
const makeModule = () => ({
  writeSnapshot: jest.fn(async (json, group, key, kind) => {
    if (mockStorageMissing) return false;
    mockStore.set(`${group}|${key}`, json);
    mockReloads.push(kind);
    return true;
  }),
  clearSnapshot: jest.fn(async (group, key, kind) => {
    if (mockStorageMissing) return false;
    mockStore.delete(`${group}|${key}`);
    mockReloads.push(kind);
    return true;
  }),
  readSnapshot: jest.fn(async (group, key) => mockStore.get(`${group}|${key}`) ?? null),
});
const mockRequire = jest.fn(() => mockModule);
jest.mock('expo', () => ({ requireOptionalNativeModule: (...a) => mockRequire(...a) }));
// Android's stand-in for the Swift module (widget-android.js). Loading it
// throws in a build without the widget library.
let mockAndroidModule = null;
let mockAndroidMissing = false;
jest.mock('../widget-android', () => ({
  get androidWidgetModule() {
    if (mockAndroidMissing) throw new Error("'AndroidWidget' could not be found");
    return mockAndroidModule;
  },
}));

import {
  APP_GROUP, SNAPSHOT_KEY, WIDGET_KIND, widgetSupported, writeWidgetSnapshot, clearWidgetSnapshot,
  readWidgetSnapshot, refreshWidgetSnapshot, __resetWidgetBridgeForTests,
  REGISTRATION_KEY, REGISTRATION_WIDGET_KIND, refreshRegistrationSnapshot,
  takePendingWidgetLink, PENDING_LINK_KEY, PENDING_LINK_MAX_AGE_S,
} from '../widget-bridge';

const TERM = { code: '1266', label: 'Fall 2026' };
const SECTION = {
  class_number: '1', subject: 'COMP', catalog_number: '271', title: 'Data Structures', meeting_days: 'MoWeFr',
  meeting_time_start: '10:25AM', meeting_time_end: '11:15AM', building: 'Cuneo Hall', room: '109',
};
const BUILDINGS = [{ id: 'cuneo', name: 'Cuneo Hall', latitude: 41.9990, longitude: -87.6570, campus: 'LSC' }];
const HOME = { latitude: 41.9960, longitude: -87.6570 };
const ok = (sections = [SECTION]) => ({ state: 'ok', term: TERM, sections, buildings: BUILDINGS });
const stored = () => JSON.parse(mockStore.get(`${APP_GROUP}|${SNAPSHOT_KEY}`) || 'null');
const refresh = (over = {}) => refreshWidgetSnapshot({ uid: 'u1', home: HOME, load: async () => ok(), ...over });

const realOS = Platform.OS;
beforeEach(() => {
  Platform.OS = 'ios';
  mockStore.clear();
  mockReloads.length = 0;
  mockStorageMissing = false;
  mockModule = makeModule();
  mockRequire.mockClear();
  __resetWidgetBridgeForTests();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  Platform.OS = realOS;
  console.log.mockRestore();
});

describe('the native module', () => {
  test('is looked up once, by name, on iOS only', () => {
    expect(widgetSupported()).toBe(true);
    expect(widgetSupported()).toBe(true);
    expect(mockRequire).toHaveBeenCalledTimes(1);
    expect(mockRequire).toHaveBeenCalledWith('RamblerWidgetBridge');
  });

  test('on Android the JS widget store answers the same calls', async () => {
    Platform.OS = 'android';
    mockAndroidMissing = false;
    mockAndroidModule = makeModule();
    __resetWidgetBridgeForTests();
    expect(widgetSupported()).toBe(true);
    expect(mockRequire).not.toHaveBeenCalled(); // no Swift module is looked up
    expect(await refresh()).toBe('written');
    expect(mockAndroidModule.writeSnapshot).toHaveBeenCalledTimes(1);
    expect(stored().blocks.map((b) => b.code)).toEqual(['COMP 271', 'COMP 271', 'COMP 271']);
    expect(await refresh()).toBe('unchanged');
    expect(await refresh({ uid: null })).toBe('cleared');
    expect(stored()).toBeNull();
  });

  test('an Android build without the widget library: unsupported', () => {
    Platform.OS = 'android';
    mockAndroidMissing = true;
    __resetWidgetBridgeForTests();
    expect(widgetSupported()).toBe(false);
    mockAndroidMissing = false;
  });

  test('web, or a build without it: unsupported, and every call is a quiet no-op', async () => {
    __resetWidgetBridgeForTests();
    Platform.OS = 'web';
    expect(widgetSupported()).toBe(false);
    expect(mockRequire).not.toHaveBeenCalled();

    __resetWidgetBridgeForTests();
    Platform.OS = 'ios';
    mockModule = null; // Expo Go, or a build made before the module existed
    expect(widgetSupported()).toBe(false);
    expect(await writeWidgetSnapshot({ v: 1 })).toBe(false);
    expect(await clearWidgetSnapshot()).toBe(false);
    expect(await readWidgetSnapshot()).toBeNull();
    const load = jest.fn();
    expect(await refresh({ load })).toBe('unsupported');
    expect(load).not.toHaveBeenCalled(); // nothing is read for a widget that isn't there
  });

  test('a lookup that throws counts as not there', () => {
    mockRequire.mockImplementationOnce(() => { throw new Error('no native modules'); });
    expect(widgetSupported()).toBe(false);
  });
});

describe('write, read, clear', () => {
  test('the snapshot goes in as one JSON string under the shared names, and the widget is told', async () => {
    expect(await writeWidgetSnapshot({ v: 1, blocks: [] })).toBe(true);
    expect(mockModule.writeSnapshot).toHaveBeenCalledWith(
      '{"v":1,"blocks":[]}', 'group.com.johngeddes.ramblerregistrar', 'nextClassSnapshot', 'NextClassWidget');
    expect(mockReloads).toEqual([WIDGET_KIND]);
    expect(await readWidgetSnapshot()).toEqual({ v: 1, blocks: [] });
    expect(await clearWidgetSnapshot()).toBe(true);
    expect(await readWidgetSnapshot()).toBeNull();
  });

  test('a native call that throws is false, not a crash', async () => {
    mockModule.writeSnapshot.mockRejectedValue(new Error('boom'));
    mockModule.clearSnapshot.mockRejectedValue(new Error('boom'));
    mockModule.readSnapshot.mockRejectedValue(new Error('boom'));
    expect(await writeWidgetSnapshot({ v: 1 })).toBe(false);
    expect(await clearWidgetSnapshot()).toBe(false);
    expect(await readWidgetSnapshot()).toBeNull();
  });

  test('nothing to write is false without calling native', async () => {
    expect(await writeWidgetSnapshot(null)).toBe(false);
    expect(mockModule.writeSnapshot).not.toHaveBeenCalled();
  });
});

describe('refreshWidgetSnapshot', () => {
  test('signed in: builds the snapshot from the schedule and stores it', async () => {
    expect(await refresh()).toBe('written');
    const snapshot = stored();
    expect(snapshot).toMatchObject({ v: 1, term: { code: '1266', label: 'Fall 2026' } });
    expect(snapshot.blocks.map((b) => b.weekday)).toEqual([2, 4, 6]);
    expect(Object.keys(snapshot.leaveBy)).toEqual(['2', '4', '6']);
  });

  test('an unchanged schedule is not written or redrawn again; a changed one is', async () => {
    await refresh();
    expect(await refresh()).toBe('unchanged');
    expect(mockModule.writeSnapshot).toHaveBeenCalledTimes(1);

    const moved = { ...SECTION, meeting_days: 'TuTh' };
    expect(await refresh({ load: async () => ok([moved]) })).toBe('written');
    expect(stored().blocks.map((b) => b.weekday)).toEqual([3, 5]);
    // Moving house changes the leave-by times, so that is a change too.
    expect(await refresh({ load: async () => ok([moved]), home: null })).toBe('written');
    expect(stored().leaveBy).toEqual({});
  });

  test('summer and an empty schedule are written: the widget should say so, not show last term', async () => {
    await refresh();
    expect(await refresh({ load: async () => ({ state: 'summer' }) })).toBe('written');
    expect(stored()).toMatchObject({ term: null, blocks: [] });
    expect(await refresh({ load: async () => ok([]) })).toBe('written');
    expect(stored()).toMatchObject({ term: { code: '1266' }, blocks: [] });
  });

  test('a failed read leaves what the widget has alone', async () => {
    await refresh();
    const before = mockStore.get(`${APP_GROUP}|${SNAPSHOT_KEY}`);
    expect(await refresh({ load: async () => ({ state: 'failed' }) })).toBe('failed');
    expect(await refresh({ load: async () => { throw new Error('offline'); } })).toBe('failed');
    expect(mockStore.get(`${APP_GROUP}|${SNAPSHOT_KEY}`)).toBe(before);
  });

  test('nobody signed in: the snapshot is cleared, once, without reading anything', async () => {
    await refresh();
    const load = jest.fn();
    expect(await refresh({ uid: null, load })).toBe('cleared');
    expect(stored()).toBeNull();
    expect(await refresh({ uid: null, load })).toBe('cleared');
    expect(mockModule.clearSnapshot).toHaveBeenCalledTimes(1);
    expect(load).not.toHaveBeenCalled();
  });

  test("the next account's schedule is written even if it matches the last one's", async () => {
    await refresh();
    expect(await refresh({ uid: null })).toBe('cleared');
    expect(await refresh({ uid: 'u2' })).toBe('written');
    expect(stored()).not.toBeNull();
  });

  test('a build without the App Group: failed, and tried again next time', async () => {
    mockStorageMissing = true;
    expect(await refresh()).toBe('failed');
    expect(await refresh({ uid: null })).toBe('failed');
    mockStorageMissing = false;
    expect(await refresh()).toBe('written');
  });

  test('syncs run in the order asked: a sign-out lands after a write already under way', async () => {
    let release;
    const slow = () => new Promise((r) => { release = () => r(ok()); });
    const first = refresh({ load: slow });
    const second = refresh({ uid: null });
    await new Promise((r) => setTimeout(r, 0));
    release();
    expect(await Promise.all([first, second])).toEqual(['written', 'cleared']);
    expect(stored()).toBeNull();
  });
});

// ---- the registration widget's snapshot ------------------------------------------
describe('refreshRegistrationSnapshot', () => {
  const SNAP = (over = {}) => ({
    v: 1, generatedAt: '2027-03-01T15:00:00.000Z', term: { code: '1276', label: 'Fall 2027' },
    opensAt: '2027-04-14T15:00:00.000Z', source: 'yours',
    classes: [{ code: 'COMP 271', title: '', section: '002', classNumber: '4821', risk: 'full' }], ...over,
  });
  const storedReg = () => JSON.parse(mockStore.get(`${APP_GROUP}|${REGISTRATION_KEY}`) || 'null');
  const refreshReg = (over = {}) =>
    refreshRegistrationSnapshot({ uid: 'u1', load: async () => ({ state: 'ok', snapshot: SNAP() }), ...over });

  test('written under its own key, and only its own widget is told', async () => {
    expect(await refreshReg()).toBe('written');
    expect(storedReg()).toEqual(SNAP());
    expect(mockReloads).toEqual([REGISTRATION_WIDGET_KIND]);
    expect(REGISTRATION_KEY).not.toBe(SNAPSHOT_KEY);
    expect(REGISTRATION_WIDGET_KIND).not.toBe(WIDGET_KIND);
    // The Next Class snapshot is untouched.
    expect(stored()).toBeNull();
  });

  test('unchanged apart from when it was made: not written again', async () => {
    await refreshReg();
    const later = async () => ({ state: 'ok', snapshot: SNAP({ generatedAt: '2027-03-02T15:00:00.000Z' }) });
    expect(await refreshReg({ load: later })).toBe('unchanged');
    const moved = async () => ({ state: 'ok', snapshot: SNAP({ opensAt: '2027-04-13T15:00:00.000Z' }) });
    expect(await refreshReg({ load: moved })).toBe('written');
    expect(storedReg().opensAt).toBe('2027-04-13T15:00:00.000Z');
  });

  test('a failed read leaves the snapshot alone', async () => {
    await refreshReg();
    for (const load of [async () => ({ state: 'failed' }), async () => null, async () => { throw new Error('x'); }]) {
      expect(await refreshReg({ load })).toBe('failed');
    }
    expect(storedReg()).toEqual(SNAP());
  });

  test('nobody signed in: cleared, once, without reading anything', async () => {
    await refreshReg();
    const load = jest.fn();
    expect(await refreshReg({ uid: null, load })).toBe('cleared');
    expect(storedReg()).toBeNull();
    expect(await refreshReg({ uid: null, load })).toBe('cleared');
    expect(mockModule.clearSnapshot).toHaveBeenCalledTimes(1);
    expect(load).not.toHaveBeenCalled();
  });

  test('no widget in the build: nothing is read', async () => {
    __resetWidgetBridgeForTests();
    mockModule = null;
    const load = jest.fn();
    expect(await refreshReg({ load })).toBe('unsupported');
    expect(load).not.toHaveBeenCalled();
  });

  test('clearing one widget\'s snapshot leaves the other\'s', async () => {
    await refresh();
    await refreshReg();
    await refreshReg({ uid: null });
    expect(stored()).not.toBeNull();
    expect(storedReg()).toBeNull();
  });
});

// ---- the note an App Intent leaves ("Open today's map") ----------------------------
describe('takePendingWidgetLink', () => {
  test('asks the native side for the note under the shared names, with its shelf life', async () => {
    mockModule.takePendingLink = jest.fn(async () => 'ramblerregistrar://day-map');
    expect(await takePendingWidgetLink()).toBe('ramblerregistrar://day-map');
    expect(mockModule.takePendingLink).toHaveBeenCalledWith(APP_GROUP, PENDING_LINK_KEY, PENDING_LINK_MAX_AGE_S);
    expect(PENDING_LINK_KEY).toBe('pendingLink');
  });

  test('no note, an odd answer, a throw, or an older native build: null', async () => {
    mockModule.takePendingLink = jest.fn(async () => null);
    expect(await takePendingWidgetLink()).toBeNull();
    mockModule.takePendingLink = jest.fn(async () => 42);
    expect(await takePendingWidgetLink()).toBeNull();
    mockModule.takePendingLink = jest.fn(async () => { throw new Error('boom'); });
    expect(await takePendingWidgetLink()).toBeNull();
    delete mockModule.takePendingLink; // a build from before Siri support
    expect(await takePendingWidgetLink()).toBeNull();
  });

  test('no widget module at all: null', async () => {
    __resetWidgetBridgeForTests();
    mockModule = null;
    expect(await takePendingWidgetLink()).toBeNull();
  });
});
