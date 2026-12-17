// walk-times.test.js — real walking times from Apple Maps: which walks are
// asked about, what is kept, and how the commute math picks them up.
import fs from 'fs';
import path from 'path';
import { Platform } from 'react-native';

let mockModule = null;
jest.mock('expo', () => ({ requireOptionalNativeModule: () => mockModule }));

import {
  pairKey, walkPairsFor, ensureWalkTimes, getWalkMinutes, hydrateWalkTimes, initWalkTimes,
  walkRoutesSupported, subscribeWalkTimes, walkTimesVersion, __resetWalkTimesForTests,
  ROUTE_FROM_HOME, WALK_TIMES_KEY, WALK_TIME_TTL_MS, MAX_REQUESTS_PER_PASS,
} from '../walk-times';
import { dayTransitions, homeCommute, routedWalkMinutes, walkMinutesFromMeters, haversineMeters } from '../commute-utils';
import { sectionsToBlocks } from '../schedule-utils';

const CUNEO = { id: 'cuneo', name: 'Cuneo Hall', latitude: 41.9990, longitude: -87.6570, campus: 'LSC' };
const DUMBACH = { id: 'dumbach', name: 'Dumbach Hall', latitude: 41.9998, longitude: -87.6577, campus: 'LSC' };
const MUNDELEIN = { id: 'mundelein', name: 'Mundelein Center', latitude: 41.9994, longitude: -87.6600, campus: 'LSC' };
const CORBOY = { id: 'corboy', name: 'Corboy Law Center', latitude: 41.8970, longitude: -87.6260, campus: 'WTC' };
const BUILDINGS = [CUNEO, DUMBACH, MUNDELEIN, CORBOY];
const HOME = { latitude: 41.9960, longitude: -87.6570 };

const at = (n, building, days, start, end) => ({
  class_number: String(n), subject: 'T', catalog_number: String(n), meeting_days: days,
  meeting_time_start: start, meeting_time_end: end, building,
});
// Monday: Cuneo -> Dumbach -> Dumbach -> Mundelein -> Corboy. Wednesday: Cuneo -> Dumbach again.
const SECTIONS = [
  at(1, 'Cuneo Hall', 'MoWe', '9:00AM', '9:50AM'),
  at(2, 'Dumbach Hall', 'MoWe', '10:00AM', '10:50AM'),
  at(3, 'Dumbach Hall', 'Mo', '11:00AM', '11:50AM'),
  at(4, 'Mundelein Center', 'Mo', '12:00PM', '12:50PM'),
  at(5, 'Corboy Law Center', 'Mo', '2:30PM', '3:20PM'),
  at(6, 'Somewhere Unknown', 'Tu', '9:00AM', '9:50AM'),
];

const storageOf = (initial = {}) => {
  const data = new Map(Object.entries(initial));
  return {
    data,
    getItem: jest.fn(async (k) => (data.has(k) ? data.get(k) : null)),
    setItem: jest.fn(async (k, v) => { data.set(k, v); }),
  };
};
const pair = (from, to) => ({ from, to });
const eta = (minutes, meters = minutes * 70) => ({ minutes, meters });

const realOS = Platform.OS;
beforeEach(() => {
  Platform.OS = 'ios';
  mockModule = null;
  __resetWalkTimesForTests();
});
afterEach(() => { Platform.OS = realOS; });

describe('walkPairsFor', () => {
  const keys = (pairs) => pairs.map((p) => pairKey(p.from, p.to));

  test('each class to the next that day, in different buildings on one campus, once', () => {
    const pairs = walkPairsFor({ sections: SECTIONS, buildings: BUILDINGS });
    expect(keys(pairs)).toEqual([
      pairKey(CUNEO, DUMBACH),     // Monday and Wednesday: asked once
      pairKey(DUMBACH, MUNDELEIN), // Dumbach -> Dumbach is no walk; Mundelein -> Corboy is the shuttle
    ]);
  });

  test('a walk has a direction', () => {
    expect(pairKey(CUNEO, DUMBACH)).not.toBe(pairKey(DUMBACH, CUNEO));
  });

  test('home is left out unless asked for, and then only in walking range', () => {
    expect(keys(walkPairsFor({ sections: SECTIONS, buildings: BUILDINGS, home: HOME })))
      .not.toContain(pairKey(HOME, CUNEO));
    const withHome = walkPairsFor({ sections: SECTIONS, buildings: BUILDINGS, home: HOME, includeHome: true });
    expect(keys(withHome)).toContain(pairKey(HOME, CUNEO));
    const farHome = { latitude: 41.9474, longitude: -87.6536 };
    const far = walkPairsFor({ sections: SECTIONS, buildings: BUILDINGS, home: farHome, includeHome: true });
    expect(far.some((p) => p.from.latitude === farHome.latitude)).toBe(false);
  });

  test('nothing to place, nothing to ask', () => {
    expect(walkPairsFor()).toEqual([]);
    expect(walkPairsFor({ sections: SECTIONS, buildings: [] })).toEqual([]);
  });
});

describe('ensureWalkTimes', () => {
  test('asks about each pair once, keeps the answer, and tells listeners', async () => {
    const fetchEta = jest.fn(async () => eta(4, 260));
    const heard = jest.fn();
    subscribeWalkTimes(heard);
    const pairs = [pair(CUNEO, DUMBACH), pair(DUMBACH, MUNDELEIN)];
    expect(await ensureWalkTimes(pairs, { fetchEta })).toBe(2);
    expect(getWalkMinutes(CUNEO, DUMBACH)).toBe(4);
    expect(getWalkMinutes(DUMBACH, CUNEO)).toBeNull(); // the other direction was not asked
    expect(heard).toHaveBeenCalledTimes(1);

    // Known pairs are not asked again.
    expect(await ensureWalkTimes(pairs, { fetchEta })).toBe(0);
    expect(fetchEta).toHaveBeenCalledTimes(2);
    expect(heard).toHaveBeenCalledTimes(1);
  });

  test('no answer, or a throw: nothing is kept and it is not asked again this run', async () => {
    const fetchEta = jest.fn()
      .mockResolvedValueOnce(null)
      .mockRejectedValueOnce(new Error('throttled'));
    const pairs = [pair(CUNEO, DUMBACH), pair(DUMBACH, MUNDELEIN)];
    expect(await ensureWalkTimes(pairs, { fetchEta })).toBe(0);
    expect(getWalkMinutes(CUNEO, DUMBACH)).toBeNull();
    await ensureWalkTimes(pairs, { fetchEta });
    expect(fetchEta).toHaveBeenCalledTimes(2);
  });

  test('a route far longer than the straight line is not believed', async () => {
    const straight = haversineMeters(CUNEO.latitude, CUNEO.longitude, DUMBACH.latitude, DUMBACH.longitude);
    const fetchEta = jest.fn(async () => ({ minutes: 45, meters: Math.max(6 * straight, 400) + 50 }));
    expect(await ensureWalkTimes([pair(CUNEO, DUMBACH)], { fetchEta })).toBe(0);
    expect(getWalkMinutes(CUNEO, DUMBACH)).toBeNull();
  });

  test('a pass asks about a limited number, and a later pass takes the rest', async () => {
    const many = Array.from({ length: MAX_REQUESTS_PER_PASS + 5 }, (_, i) =>
      pair(CUNEO, { latitude: 42 + i * 0.0001, longitude: -87.657 }));
    const fetchEta = jest.fn(async () => eta(1, 20));
    expect(await ensureWalkTimes(many, { fetchEta })).toBe(MAX_REQUESTS_PER_PASS);
    expect(await ensureWalkTimes(many, { fetchEta })).toBe(5);
  });

  test('answers survive a restart, and age out', async () => {
    const storage = storageOf();
    let clock = 1_800_000_000_000;
    await ensureWalkTimes([pair(CUNEO, DUMBACH)], { storage, fetchEta: async () => eta(4, 260), now: () => clock });
    expect(JSON.parse(storage.data.get(WALK_TIMES_KEY)).times[pairKey(CUNEO, DUMBACH)]).toMatchObject({ minutes: 4 });

    __resetWalkTimesForTests(); // a new launch
    expect(getWalkMinutes(CUNEO, DUMBACH, clock)).toBeNull();
    await hydrateWalkTimes(storage);
    expect(getWalkMinutes(CUNEO, DUMBACH, clock)).toBe(4);

    // Two months on it is asked again.
    clock += WALK_TIME_TTL_MS + 1;
    expect(getWalkMinutes(CUNEO, DUMBACH, clock)).toBeNull();
    const fetchEta = jest.fn(async () => eta(5, 300));
    await ensureWalkTimes([pair(CUNEO, DUMBACH)], { storage, fetchEta, now: () => clock });
    expect(fetchEta).toHaveBeenCalledTimes(1);
    expect(getWalkMinutes(CUNEO, DUMBACH, clock)).toBe(5);
  });

  test('unreadable storage is an empty cache, and a failed save keeps the answer in memory', async () => {
    await hydrateWalkTimes(storageOf({ [WALK_TIMES_KEY]: 'not json' }));
    expect(walkTimesVersion()).toBe(0);
    __resetWalkTimesForTests();
    const storage = storageOf();
    storage.setItem.mockRejectedValue(new Error('disk full'));
    expect(await ensureWalkTimes([pair(CUNEO, DUMBACH)], { storage, fetchEta: async () => eta(4, 260) })).toBe(1);
    expect(getWalkMinutes(CUNEO, DUMBACH)).toBe(4);
  });

  test('places without coordinates are skipped', async () => {
    const fetchEta = jest.fn();
    expect(await ensureWalkTimes([pair({}, CUNEO), pair(CUNEO, null), null], { fetchEta })).toBe(0);
    expect(fetchEta).not.toHaveBeenCalled();
    expect(getWalkMinutes(null, CUNEO)).toBeNull();
  });
});

describe('the native module', () => {
  test('asked with the four coordinates; seconds are rounded up to whole minutes', async () => {
    mockModule = { walkingEta: jest.fn(async () => ({ seconds: 361, meters: 430 })) };
    expect(walkRoutesSupported()).toBe(true);
    expect(await ensureWalkTimes([pair(CUNEO, DUMBACH)])).toBe(1);
    expect(mockModule.walkingEta).toHaveBeenCalledWith(41.999, -87.657, 41.9998, -87.6577);
    expect(getWalkMinutes(CUNEO, DUMBACH)).toBe(7); // 6 min 1 s
  });

  test('no answer from Apple Maps keeps the estimate', async () => {
    mockModule = { walkingEta: jest.fn(async () => null) };
    expect(await ensureWalkTimes([pair(CUNEO, DUMBACH)])).toBe(0);
  });

  test('Android, web, or a build without the module: nothing is asked', async () => {
    for (const os of ['android', 'web', 'ios']) {
      __resetWalkTimesForTests();
      Platform.OS = os;
      mockModule = os === 'ios' ? null : { walkingEta: jest.fn() };
      expect(walkRoutesSupported()).toBe(false);
      expect(await ensureWalkTimes([pair(CUNEO, DUMBACH)])).toBe(0);
    }
  });
});

describe('the commute math picks them up', () => {
  const dayBlocks = (day) => sectionsToBlocks(SECTIONS).filter((b) => b.day === day);

  test('until initWalkTimes, and without an answer, everything is the estimate', async () => {
    await ensureWalkTimes([pair(CUNEO, DUMBACH)], { fetchEta: async () => eta(9, 600) });
    expect(routedWalkMinutes(CUNEO, DUMBACH)).toBeNull(); // not wired in yet
    const first = dayTransitions(dayBlocks('We'), BUILDINGS)[0];
    expect(first.routed).toBeUndefined();
    expect(first.neededMin).toBe(walkMinutesFromMeters(
      haversineMeters(CUNEO.latitude, CUNEO.longitude, DUMBACH.latitude, DUMBACH.longitude)));
  });

  test('a routed walk replaces the estimate, and can turn an ok gap tight', async () => {
    initWalkTimes();
    const before = dayTransitions(dayBlocks('We'), BUILDINGS)[0];
    expect(before).toMatchObject({ gapMin: 10, status: 'ok' });

    // A real route can be several times the straight line (about 106 m here).
    await ensureWalkTimes([pair(CUNEO, DUMBACH)], { fetchEta: async () => eta(12, 600) });
    const after = dayTransitions(dayBlocks('We'), BUILDINGS)[0];
    expect(after).toMatchObject({ neededMin: 12, gapMin: 10, status: 'tight', routed: true });
  });

  test('same building and other-campus transfers are untouched', async () => {
    initWalkTimes();
    await ensureWalkTimes(
      [pair(DUMBACH, DUMBACH), pair(MUNDELEIN, CORBOY)], { fetchEta: async () => eta(3, 10) });
    const monday = dayTransitions(dayBlocks('Mo'), BUILDINGS);
    expect(monday[1]).toMatchObject({ neededMin: 0, mode: 'walk' }); // Dumbach -> Dumbach
    expect(monday[1].routed).toBeUndefined();
    expect(monday[3]).toMatchObject({ mode: 'shuttle', neededMin: 60 }); // Mundelein -> Corboy
  });

  test('home to the first class uses a routed time when there is one', async () => {
    initWalkTimes();
    const estimate = homeCommute(HOME, dayBlocks('We'), BUILDINGS);
    expect(estimate.routed).toBeUndefined();
    await ensureWalkTimes([pair(HOME, CUNEO)], { fetchEta: async () => eta(8, 520) });
    const routed = homeCommute(HOME, dayBlocks('We'), BUILDINGS);
    expect(routed).toMatchObject({ minutes: 8, routed: true });
    expect(routed.leaveByMin).toBe(540 - 8 - 5);
  });
});

describe('what is sent where', () => {
  test('the home address is not routed until the Privacy Policy names Apple Maps', () => {
    // The policy lists each service the home address goes to. Turning this
    // on sends home's coordinates to Apple, so the policy changes first.
    const policy = fs.readFileSync(path.join(__dirname, '..', 'privacy-policy-content.js'), 'utf8');
    if (ROUTE_FROM_HOME) expect(policy).toMatch(/Apple Maps/);
    else expect(ROUTE_FROM_HOME).toBe(false);
  });

  test('the cache is on the list of what is removed with the account', () => {
    const profile = fs.readFileSync(path.join(__dirname, '..', 'screens', 'ProfileScreen.js'), 'utf8');
    expect(profile).toMatch(/LOCAL_ACCOUNT_KEYS = \[[^\]]*WALK_TIMES_KEY[^\]]*\]/);
  });

  test('the Swift module is declared under the name and function JS calls', () => {
    const root = path.join(__dirname, '..', 'modules', 'rambler-walk-routes');
    const swift = fs.readFileSync(path.join(root, 'ios', 'RamblerWalkRoutesModule.swift'), 'utf8');
    expect(swift).toContain('Name("RamblerWalkRoutes")');
    expect(swift).toContain('AsyncFunction("walkingEta")');
    expect(swift).toContain('.walking');
    const config = JSON.parse(fs.readFileSync(path.join(root, 'expo-module.config.json'), 'utf8'));
    expect(config.apple.modules).toEqual(['RamblerWalkRoutesModule']);
  });
});
