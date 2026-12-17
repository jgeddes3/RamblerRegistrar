// walk-times.js — real walking times between places, from Apple Maps, kept
// on the phone.
//
// The app's own walk times are a straight line stretched by 30%
// (commute-utils.js). On iPhone a small Swift module
// (modules/rambler-walk-routes) can ask Apple Maps how long the walk really
// is. This file asks once for each pair of places a schedule needs, keeps
// the answers, and hands them to commute-utils, so everything built on it
// (the day map's transfer check, leave-by, the reminders, the widget's walk
// line) uses the real number when there is one and the estimate when not.
//
// Same contract as push.js: nothing here throws, and where the module isn't
// there (Android, web, Expo Go, older builds) every call is a quiet no-op,
// so the app behaves exactly as it did.
//
// WHICH PLACES ARE SENT TO APPLE: campus buildings, always. The student's
// home, only when ROUTE_FROM_HOME is true. It is false, because the Privacy
// Policy lists every service the home address goes to and Apple Maps is not
// on it. Turning it on is a policy change first, then this one constant.
// (Home's walk therefore stays an estimate; the walks between classes are
// routed.)

import { useEffect, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { sectionsToBlocks } from './schedule-utils';
import { matchBuilding, haversineMeters, setWalkMinutesLookup, WALKABLE_METERS } from './commute-utils';

export const ROUTE_FROM_HOME = false;

export const WALK_TIMES_KEY = '@rambler_walk_times';
export const WALK_TIME_TTL_MS = 60 * 24 * 60 * 60 * 1000; // buildings don't move; paths rarely do
export const MAX_REQUESTS_PER_PASS = 20; // Apple Maps throttles bursts
const MAX_STORED = 400;

// ---- keys --------------------------------------------------------------------
const coord = (n) => Number(n).toFixed(5); // about a metre
const usable = (p) =>
  !!p && p.latitude != null && p.longitude != null
  && Number.isFinite(Number(p.latitude)) && Number.isFinite(Number(p.longitude));

// A walk has a direction: stairs and one-way crossings make A to B and B to
// A different answers.
export function pairKey(from, to) {
  return `${coord(from.latitude)},${coord(from.longitude)}>${coord(to.latitude)},${coord(to.longitude)}`;
}

// ---- the cache ---------------------------------------------------------------
let _times = new Map(); // pairKey -> { minutes, meters, at }
let _version = 0;
const _listeners = new Set();
const _failed = new Set(); // pairs with no answer this session: not asked again until restart
let _hydrated = null; // the one load from storage

const emit = () => {
  _version += 1;
  _listeners.forEach((l) => l());
};
export const subscribeWalkTimes = (listener) => {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
};
export const walkTimesVersion = () => _version;

// Routed minutes for a pair, or null when there is no answer (yet), or the
// one there is has aged out.
export function getWalkMinutes(from, to, now = Date.now()) {
  if (!usable(from) || !usable(to)) return null;
  const hit = _times.get(pairKey(from, to));
  if (!hit || now - hit.at > WALK_TIME_TTL_MS) return null;
  return hit.minutes;
}

// ---- native ------------------------------------------------------------------
let _native; // undefined = not looked up yet, null = not in this build
function native() {
  if (_native === undefined) {
    try {
      _native = Platform.OS === 'ios' ? requireOptionalNativeModule('RamblerWalkRoutes') || null : null;
    } catch (e) {
      _native = null;
    }
  }
  return _native;
}
export const walkRoutesSupported = () => !!native();

// Apple Maps' answer for one pair -> { minutes, meters } or null.
// Minutes are rounded up: being told 7 for a 6.4-minute walk costs nothing,
// the other way round costs the start of a class.
async function defaultFetchEta(from, to) {
  const mod = native();
  if (!mod) return null;
  const eta = await mod.walkingEta(
    Number(from.latitude), Number(from.longitude), Number(to.latitude), Number(to.longitude));
  if (!eta || !Number.isFinite(eta.seconds) || eta.seconds <= 0) return null;
  return { minutes: Math.ceil(eta.seconds / 60), meters: Number(eta.meters) || 0 };
}

// A route is believed only if it is a plausible walk for the two points: at
// most six times the straight line (or 400 m for near neighbours). Anything
// longer is Maps routing around something a student would not, or a bad pin.
function plausible(from, to, eta) {
  const straight = haversineMeters(
    Number(from.latitude), Number(from.longitude), Number(to.latitude), Number(to.longitude));
  if (!(eta.minutes >= 0) || !(eta.meters >= 0)) return false;
  return eta.meters <= Math.max(6 * straight, 400);
}

// ---- storage -----------------------------------------------------------------
async function save(storage) {
  try {
    // Newest kept if the cache ever outgrows its cap.
    const entries = [..._times.entries()].sort((a, b) => b[1].at - a[1].at).slice(0, MAX_STORED);
    await storage.setItem(WALK_TIMES_KEY, JSON.stringify({ v: 1, times: Object.fromEntries(entries) }));
  } catch (e) {
    // The answers are still in memory for this run.
  }
}

// Load what earlier runs learned. Safe to call often: it reads once.
export function hydrateWalkTimes(storage) {
  if (!_hydrated) {
    _hydrated = (async () => {
      try {
        const raw = await storage.getItem(WALK_TIMES_KEY);
        const parsed = raw ? JSON.parse(raw) : null;
        const stored = parsed && parsed.v === 1 && parsed.times && typeof parsed.times === 'object' ? parsed.times : {};
        let added = false;
        for (const [key, value] of Object.entries(stored)) {
          if (!value || !Number.isFinite(value.minutes) || !Number.isFinite(value.at)) continue;
          if (_times.has(key)) continue; // something newer was learned while loading
          _times.set(key, { minutes: value.minutes, meters: Number(value.meters) || 0, at: value.at });
          added = true;
        }
        if (added) emit();
      } catch (e) {
        // Unreadable storage is an empty cache.
      }
    })();
  }
  return _hydrated;
}

// ---- which pairs a schedule needs ----------------------------------------------
/**
 * The walks worth asking about for a schedule: each class to the next one
 * that day when they are in different buildings on the same campus, and
 * (only with includeHome) home to each day's first class when it is in
 * walking range. -> [{ from, to }], each pair once.
 */
export function walkPairsFor({ sections, buildings, home, includeHome = ROUTE_FROM_HOME } = {}) {
  const blocks = sectionsToBlocks(sections || []);
  const byDay = {};
  for (const b of blocks) (byDay[b.day] = byDay[b.day] || []).push(b);
  const out = new Map();
  const add = (from, to) => {
    if (!usable(from) || !usable(to)) return;
    const key = pairKey(from, to);
    if (!out.has(key)) {
      out.set(key, {
        from: { latitude: Number(from.latitude), longitude: Number(from.longitude) },
        to: { latitude: Number(to.latitude), longitude: Number(to.longitude) },
      });
    }
  };
  for (const day of Object.keys(byDay)) {
    const sorted = byDay[day].sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
    const places = sorted.map((b) => matchBuilding(buildings, b.section && b.section.building));
    if (includeHome && usable(home) && usable(places[0])) {
      const meters = haversineMeters(
        Number(home.latitude), Number(home.longitude), places[0].latitude, places[0].longitude);
      if (meters <= WALKABLE_METERS) add(home, places[0]);
    }
    for (let i = 1; i < places.length; i++) {
      const a = places[i - 1];
      const b = places[i];
      if (!a || !b || a.id === b.id) continue;
      // Another campus is the shuttle, not a walk.
      if (a.campus && b.campus && a.campus !== b.campus) continue;
      add(a, b);
    }
  }
  return [...out.values()];
}

// ---- asking -------------------------------------------------------------------
let queue = Promise.resolve();
const inQueue = (fn) => {
  const run = queue.then(fn, fn);
  queue = run.then(() => {}, () => {});
  return run;
};

/**
 * Ask Apple Maps about the pairs that have no answer yet (or an aged one),
 * one at a time, and keep what comes back. Resolves how many answers were
 * added. Never throws.
 * fetchEta and now are for tests.
 */
export function ensureWalkTimes(pairs, { storage, fetchEta = defaultFetchEta, now = () => Date.now() } = {}) {
  if (fetchEta === defaultFetchEta && !walkRoutesSupported()) return Promise.resolve(0);
  return inQueue(async () => {
    if (storage) await hydrateWalkTimes(storage);
    let asked = 0;
    let added = 0;
    for (const pair of pairs || []) {
      if (!pair || !usable(pair.from) || !usable(pair.to)) continue;
      const key = pairKey(pair.from, pair.to);
      if (getWalkMinutes(pair.from, pair.to, now()) != null || _failed.has(key)) continue;
      if (asked >= MAX_REQUESTS_PER_PASS) break; // the rest on a later pass
      asked += 1;
      try {
        const eta = await fetchEta(pair.from, pair.to);
        if (eta && plausible(pair.from, pair.to, eta)) {
          _times.set(key, { minutes: eta.minutes, meters: eta.meters, at: now() });
          added += 1;
        } else {
          _failed.add(key);
        }
      } catch (e) {
        _failed.add(key);
      }
    }
    if (added > 0) {
      emit();
      if (storage) await save(storage);
    }
    return added;
  });
}

// ---- wiring -------------------------------------------------------------------
// Call ONCE at app startup: from then on commute-utils uses routed minutes
// wherever this cache has them.
export function initWalkTimes(storage) {
  setWalkMinutesLookup((from, to) => getWalkMinutes(from, to));
  if (storage) hydrateWalkTimes(storage);
}

/**
 * For a screen that shows walk times: asks about its pairs and re-renders
 * when answers arrive. Returns a number that changes whenever the cache
 * does; put it in the dependency list of whatever computes the times.
 */
export function useWalkTimes(pairs, storage) {
  const version = useSyncExternalStore(subscribeWalkTimes, walkTimesVersion, walkTimesVersion);
  const key = (pairs || []).map((p) => pairKey(p.from, p.to)).join('|');
  useEffect(() => {
    if (key) ensureWalkTimes(pairs, { storage });
    // `key` stands for the pairs: a new array with the same pairs asks nothing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, storage]);
  return version;
}

export function __resetWalkTimesForTests() {
  _times = new Map();
  _version = 0;
  _listeners.clear();
  _failed.clear();
  _hydrated = null;
  _native = undefined;
  queue = Promise.resolve();
  setWalkMinutesLookup(null);
}
