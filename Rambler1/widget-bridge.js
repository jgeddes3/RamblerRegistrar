// widget-bridge.js — hands the schedule snapshot to the Home Screen widget.
//
// The native half is a small Swift module (modules/rambler-widget-bridge)
// that writes one string into the App Group the app shares with its widget
// and asks WidgetKit to redraw. This file is everything JS knows about it.
//
// On Android there is no Swift: the widget is drawn from JS, and
// widget-android.js stands in for the native module with the same calls.
//
// Same contract as push.js: nothing here throws, and where there is no
// widget (web, Expo Go, or a build made before the module existed) every
// call is a no-op that says so.
//
// The three names below are written down HERE and nowhere else in JS. The
// Swift module takes them as arguments. The widget's own copies are in
// targets/widget/_shared/WidgetConstants.swift, and app.json lists the group under
// ios.entitlements; __tests__/widget-constants.test.js fails if they drift.

import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { buildWidgetSnapshot, sameSnapshot } from './widget-snapshot';
import { sameRegistrationSnapshot } from './registration-plan';
import { countdownPlan } from './registration-activity';

export const APP_GROUP = 'group.com.johngeddes.ramblerregistrar';
export const SNAPSHOT_KEY = 'nextClassSnapshot';
export const WIDGET_KIND = 'NextClassWidget';
// The registration widget's own snapshot (registration-plan.js) and kind.
// The Swift module is the same one: it stores whatever string it is handed
// under the key it is given.
export const REGISTRATION_KEY = 'registrationSnapshot';
export const REGISTRATION_WIDGET_KIND = 'RegistrationWidget';
// Where Siri, Shortcuts and Control Center leave "open this page" for the
// app (targets/widget/_shared/PendingLink.swift), and how long such a note
// stays good: long enough for a cold start, short enough that an old one
// can't send someone to a page later.
export const PENDING_LINK_KEY = 'pendingLink';
export const PENDING_LINK_MAX_AGE_S = 120;

let _native; // undefined = not looked up yet, null = not in this build
function native() {
  if (_native === undefined) {
    try {
      if (Platform.OS === 'ios') {
        _native = requireOptionalNativeModule('RamblerWidgetBridge') || null;
      } else if (Platform.OS === 'android') {
        // Android's widget is drawn from JS (widget-android.js), which answers
        // the same three calls. Loading it throws in a build without the
        // widget library (Expo Go, an older build): then there is no widget.
        _native = require('./widget-android').androidWidgetModule || null;
      } else {
        _native = null;
      }
    } catch (e) {
      _native = null;
    }
  }
  return _native;
}

// Whether this build can hand anything to a widget at all.
export const widgetSupported = () => !!native();

async function writeTo(key, kind, snapshot) {
  const mod = native();
  if (!mod || !snapshot) return false;
  try {
    return (await mod.writeSnapshot(JSON.stringify(snapshot), APP_GROUP, key, kind)) === true;
  } catch (e) {
    console.log('[widget] snapshot not written:', e.message || String(e));
    return false;
  }
}

async function clearAt(key, kind) {
  const mod = native();
  if (!mod) return false;
  try {
    return (await mod.clearSnapshot(APP_GROUP, key, kind)) === true;
  } catch (e) {
    console.log('[widget] snapshot not cleared:', e.message || String(e));
    return false;
  }
}

// Store the snapshot and redraw the widget. Resolves true when stored; false
// when there is no widget here or the shared storage is missing (a build
// without the App Group entitlement).
export const writeWidgetSnapshot = (snapshot) => writeTo(SNAPSHOT_KEY, WIDGET_KIND, snapshot);
export const writeRegistrationSnapshot = (snapshot) => writeTo(REGISTRATION_KEY, REGISTRATION_WIDGET_KIND, snapshot);

// Remove the snapshot and redraw: nobody is signed in.
export const clearWidgetSnapshot = () => clearAt(SNAPSHOT_KEY, WIDGET_KIND);
export const clearRegistrationSnapshot = () => clearAt(REGISTRATION_KEY, REGISTRATION_WIDGET_KIND);

// What the widget would read now, parsed, or null. For checking the hand-off.
export async function readWidgetSnapshot() {
  const mod = native();
  if (!mod) return null;
  try {
    const raw = await mod.readSnapshot(APP_GROUP, SNAPSHOT_KEY);
    return raw ? JSON.parse(raw) : null;
  } catch (e) {
    return null;
  }
}

// The address an App Intent asked the app to open, or null. Taking it clears
// it, so each request is acted on once. Never throws.
export async function takePendingWidgetLink() {
  const mod = native();
  if (!mod || typeof mod.takePendingLink !== 'function') return null;
  try {
    const url = await mod.takePendingLink(APP_GROUP, PENDING_LINK_KEY, PENDING_LINK_MAX_AGE_S);
    return typeof url === 'string' && url ? url : null;
  } catch (e) {
    return null;
  }
}

// ---- keeping it in step ------------------------------------------------------
// What was last handed over, so an unchanged schedule doesn't redraw the
// widget every time the app comes forward.
let _last = null; // { uid, snapshot } | { uid: null } after a clear

// One at a time, in the order asked (the leave-by-reminders.js reason: a
// sign-out's clear must land after a write already under way).
let queue = Promise.resolve();
const inQueue = (fn) => {
  const run = queue.then(fn, fn);
  queue = run.then(() => {}, () => {});
  return run;
};

/**
 * Bring the widget's snapshot in line with the account.
 * uid: the signed-in account, or null. home: the primary saved location.
 * load: resolves what in-session-schedule.loadInSessionSchedule does.
 * Resolves what happened:
 *   'unsupported'  no widget in this build: nothing was read or written
 *   'cleared'      nobody signed in: the snapshot is gone
 *   'written'      a new snapshot is stored and the widget told
 *   'unchanged'    the stored one is still right
 *   'failed'       the schedule couldn't be read, or the storage isn't
 *                  there: what the widget has is left alone
 * Never throws.
 */
export function refreshWidgetSnapshot({ uid, home, load, now = new Date() } = {}) {
  if (!widgetSupported()) return Promise.resolve('unsupported');
  return inQueue(async () => {
    try {
      if (!uid) {
        if (_last && _last.uid === null) return 'cleared';
        if (!(await clearWidgetSnapshot())) return 'failed';
        _last = { uid: null };
        return 'cleared';
      }
      const loaded = await load();
      const snapshot = buildWidgetSnapshot({ loaded, home, now });
      if (!snapshot) return 'failed';
      if (_last && _last.uid === uid && sameSnapshot(_last.snapshot, snapshot)) return 'unchanged';
      if (!(await writeWidgetSnapshot(snapshot))) return 'failed';
      _last = { uid, snapshot };
      return 'written';
    } catch (e) {
      console.log('[widget] sync skipped:', e.message || String(e));
      return 'failed';
    }
  });
}

// ---- the registration widget's snapshot ------------------------------------------
let _lastRegistration = null; // { uid, snapshot } | { uid: null } after a clear

/**
 * Bring the registration widget's snapshot in line with the account.
 * load: resolves registration-plan-loader.loadRegistrationPlan's answer,
 * { state: 'ok', snapshot } or { state: 'failed' }.
 * Resolves the same words as refreshWidgetSnapshot. Never throws.
 */
export function refreshRegistrationSnapshot({ uid, load } = {}) {
  if (!widgetSupported()) return Promise.resolve('unsupported');
  return inQueue(async () => {
    try {
      if (!uid) {
        if (_lastRegistration && _lastRegistration.uid === null) return 'cleared';
        if (!(await clearRegistrationSnapshot())) return 'failed';
        _lastRegistration = { uid: null };
        return 'cleared';
      }
      const loaded = await load();
      if (!loaded || loaded.state !== 'ok' || !loaded.snapshot) return 'failed';
      const { snapshot } = loaded;
      if (_lastRegistration && _lastRegistration.uid === uid
        && sameRegistrationSnapshot(_lastRegistration.snapshot, snapshot)) return 'unchanged';
      if (!(await writeRegistrationSnapshot(snapshot))) return 'failed';
      _lastRegistration = { uid, snapshot };
      return 'written';
    } catch (e) {
      console.log('[widget] registration sync skipped:', e.message || String(e));
      return 'failed';
    }
  });
}

// ---- the registration countdown (Lock Screen / Dynamic Island) -----------------
let _countdownEnded = false; // an "end" already sent, so it isn't sent on every sync

/**
 * Ask iOS for the registration countdown, or take it down, as
 * registration-activity.countdownPlan decides for this snapshot (null =
 * nobody signed in). Resolves what happened:
 *   'unsupported'  no widget module in this build, or one from before the
 *                  countdown existed
 *   'none'         nothing to do yet (too far out, or already open)
 *   'ended'        anything showing or scheduled was taken down
 *   otherwise the native side's word: 'scheduled', 'started', 'unchanged',
 *   'later', 'disabled', 'unsupported' or 'failed'
 * Never throws.
 */
export async function syncRegistrationCountdown(snapshot, now = new Date()) {
  const mod = native();
  if (!mod || typeof mod.startRegistrationCountdown !== 'function') return 'unsupported';
  try {
    const plan = countdownPlan(snapshot, now);
    if (plan.action === 'none') return 'none';
    if (plan.action === 'end') {
      if (!_countdownEnded) {
        await mod.endRegistrationCountdown();
        _countdownEnded = true;
      }
      return 'ended';
    }
    _countdownEnded = false;
    const word = await mod.startRegistrationCountdown(JSON.stringify(plan.payload));
    return typeof word === 'string' ? word : 'failed';
  } catch (e) {
    console.log('[widget] registration countdown skipped:', e.message || String(e));
    return 'failed';
  }
}

export function __resetWidgetBridgeForTests() {
  _native = undefined;
  _last = null;
  _lastRegistration = null;
  _countdownEnded = false;
  queue = Promise.resolve();
}
