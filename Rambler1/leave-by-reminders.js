// leave-by-reminders.js — the device side of leave-by reminders: the on/off
// choice, and keeping the phone's scheduled notifications equal to the plan
// from leave-by.js.
//
// These are LOCAL notifications: the phone schedules and shows them itself.
// Nothing goes to the backend or to Expo's push service, and the home address
// never leaves where it already is.
//
// Same contract as push.js: nothing here throws, and web gets no-ops.
//
// The choice is kept on the phone only, under one key with the account's uid
// inside (the saved-events.js pattern): reminders are per device, another
// account on the same phone starts with them off, and deleting the account
// removes the key (ProfileScreen's LOCAL_ACCOUNT_KEYS).

import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import * as Notifications from 'expo-notifications';
import { planLeaveByReminders, LEAVE_BY_ID_PREFIX } from './leave-by';
import { inSessionTermFor, termDatesFor } from './term';
import { loadInSessionSchedule } from './in-session-schedule';
import { pretendTerm } from './test-tools';
import { formatMinutes } from './schedule-generator';

export const LEAVE_BY_PREF_KEY = '@rambler_leave_by';
export const LEAVE_BY_CHANNEL = 'leave-by';

// ---- the choice + what the last sync did -------------------------------------
// status.state:
//   'off'     not turned on (or signed out)
//   'pending' turned on, first sync not finished
//   'set'     count reminders scheduled; nextAt is the first one (ms)
//   'none'    on, but nothing to schedule (reason: 'summer' | 'no-home' | 'no-classes')
//   'blocked' on, but notifications are turned off for the app in Settings
//   'failed'  the schedule could not be read; whatever was set is left alone
let _state = { uid: null, enabled: false, status: { state: 'off' } };
const _listeners = new Set();
const emit = () => _listeners.forEach((l) => l());
const setState = (patch) => {
  _state = { ..._state, ...patch };
  emit();
};

export const getLeaveBy = () => _state;
export function subscribeLeaveBy(listener) {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
}
export function useLeaveBy() {
  return useSyncExternalStore(subscribeLeaveBy, getLeaveBy, getLeaveBy);
}

// Whether this account turned reminders on, on this phone. false when unset,
// another account's, or unreadable.
export async function loadLeaveByPref(storage, uid) {
  try {
    if (!uid) return false;
    const raw = await storage.getItem(LEAVE_BY_PREF_KEY);
    if (!raw) return false;
    const parsed = JSON.parse(raw);
    return !!parsed && parsed.uid === uid && parsed.enabled === true;
  } catch (e) {
    return false;
  }
}

// Read the stored choice for whoever is signed in now (uid null = nobody).
export async function hydrateLeaveBy(storage, uid) {
  const enabled = await loadLeaveByPref(storage, uid);
  setState({ uid: uid || null, enabled, status: { state: enabled ? 'pending' : 'off' } });
  return enabled;
}

// Turn reminders on or off for this account. Shows at once; resolves false if
// the choice could not be stored (it then goes back).
export async function setLeaveByEnabled(storage, uid, enabled) {
  if (!uid) return false;
  const next = enabled === true;
  const before = _state;
  setState({ uid, enabled: next, status: { state: next ? 'pending' : 'off' } });
  try {
    await storage.setItem(LEAVE_BY_PREF_KEY, JSON.stringify({ uid, enabled: next }));
    return true;
  } catch (e) {
    setState({ enabled: before.enabled, status: before.status });
    return false;
  }
}

// ---- permission -----------------------------------------------------------
export async function hasNotificationPermission() {
  if (Platform.OS === 'web') return false;
  try {
    const { status } = await Notifications.getPermissionsAsync();
    return status === 'granted';
  } catch (e) {
    return false;
  }
}

// Asks if not yet decided. true = notifications may be shown.
export async function ensureNotificationPermission() {
  if (Platform.OS === 'web') return false;
  try {
    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') ({ status } = await Notifications.requestPermissionsAsync());
    return status === 'granted';
  } catch (e) {
    return false;
  }
}

// ---- scheduled notifications ------------------------------------------------
// Ids of the leave-by reminders the phone has scheduled now. null = unknown.
async function scheduledLeaveByIds() {
  try {
    const all = await Notifications.getAllScheduledNotificationsAsync();
    return (all || [])
      .map((n) => n && n.identifier)
      .filter((id) => typeof id === 'string' && id.startsWith(LEAVE_BY_ID_PREFIX));
  } catch (e) {
    return null;
  }
}

async function cancelIds(ids) {
  for (const id of ids) {
    try {
      await Notifications.cancelScheduledNotificationAsync(id);
    } catch (e) {
      // one that won't cancel must not stop the rest
    }
  }
}

// Make the phone's leave-by reminders equal to `plan`. Scheduling with an id
// that is already scheduled replaces it, so this is safe to repeat.
// Resolves how many are now scheduled.
async function applyPlan(plan) {
  if (Platform.OS === 'android') {
    try {
      await Notifications.setNotificationChannelAsync(LEAVE_BY_CHANNEL, {
        name: 'Leave-by reminders',
        importance: Notifications.AndroidImportance.DEFAULT,
      });
    } catch (e) {
      // without the channel Android falls back to its default one
    }
  }
  const wanted = new Set(plan.map((r) => r.id));
  const existing = await scheduledLeaveByIds();
  if (existing) await cancelIds(existing.filter((id) => !wanted.has(id)));

  let count = 0;
  for (const r of plan) {
    try {
      await Notifications.scheduleNotificationAsync({
        identifier: r.id,
        content: { title: r.title, body: r.body, data: r.data, sound: true },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.DATE,
          date: r.fireAt,
          channelId: LEAVE_BY_CHANNEL,
        },
      });
      count += 1;
    } catch (e) {
      console.log('[leave-by] reminder not scheduled:', e.message || String(e));
    }
  }
  return count;
}

async function cancelAll() {
  const existing = await scheduledLeaveByIds();
  if (existing && existing.length) await cancelIds(existing);
}

// Syncs run one at a time, in the order asked for: a sign-out's "cancel
// everything" must land after a sync that was already under way, not before.
let queue = Promise.resolve();
const inQueue = (fn) => {
  const run = queue.then(fn, fn);
  queue = run.then(() => {}, () => {});
  return run;
};

const primaryHome = (home) =>
  home && Number.isFinite(Number(home.latitude)) && Number.isFinite(Number(home.longitude)) ? home : null;

/**
 * Bring the phone's reminders in line with the account's schedule.
 * uid: the signed-in account, or null. enabled: the choice. home: the primary
 * saved location. api: { fetchSchedule, getSectionsByClassNumbers,
 * fetchBuildings } from firestore-data; or load: a function resolving what
 * in-session-schedule.loadInSessionSchedule does, when the caller already
 * has it (DeviceScheduleGate reads once for the reminders and the widget).
 * Resolves the status it set (see the top of the file). Never throws.
 */
export function refreshLeaveByReminders({ uid, enabled, home, api, load, now = new Date() } = {}) {
  if (Platform.OS === 'web') return Promise.resolve({ state: 'off' });
  return inQueue(async () => {
    // The status belongs to whoever the store is showing now.
    const report = (status) => {
      if (_state.uid === (uid || null)) setState({ status });
      return status;
    };
    try {
      if (!uid || !enabled) {
        await cancelAll();
        return report({ state: 'off' });
      }
      const place = primaryHome(home);
      if (!place) {
        await cancelAll();
        return report({ state: 'none', reason: 'no-home' });
      }
      // (A test build may be pretending a term is in session: test-tools.js.)
      const pretend = pretendTerm(now);
      const term = pretend ? { code: pretend.code, label: pretend.label } : inSessionTermFor(now);
      if (!term) {
        await cancelAll();
        return report({ state: 'none', reason: 'summer' });
      }
      if (!(await hasNotificationPermission())) {
        return report({ state: 'blocked' });
      }

      // A failed read is not an empty schedule: leave what is set alone.
      const loaded = await (load ? load() : loadInSessionSchedule({ uid, api, now }));
      if (!loaded || loaded.state !== 'ok') return report({ state: 'failed' });
      const { sections, buildings } = loaded;

      const dates = (loaded.dates !== undefined ? loaded.dates : termDatesFor(term)) || {};
      const plan = planLeaveByReminders({
        sections, home: place, buildings, termStart: dates.start, termEnd: dates.end, now,
      });
      const count = await applyPlan(plan);
      if (plan.length === 0) return report({ state: 'none', reason: 'no-classes', termLabel: term.label });
      if (count === 0) return report({ state: 'failed' }); // the phone refused every one
      return report({ state: 'set', count, nextAt: plan[0].fireAt.getTime(), termLabel: term.label });
    } catch (e) {
      console.log('[leave-by] sync skipped:', e.message || String(e));
      return report({ state: 'failed' });
    }
  });
}

// ---- words for Profile ---------------------------------------------------------
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const sameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// One line under the switch saying what the phone will actually do, or ''.
export function leaveByStatusLine(status, now = new Date()) {
  if (!status) return '';
  if (status.state === 'set' && status.nextAt) {
    const d = new Date(status.nextAt);
    const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    const day = sameDay(d, now) ? 'today' : sameDay(d, tomorrow) ? 'tomorrow' : `on ${DAYS[d.getDay()]}`;
    return `Next reminder ${day} at ${formatMinutes(d.getHours() * 60 + d.getMinutes())}.`;
  }
  if (status.state === 'none') {
    if (status.reason === 'summer') return 'No term is in session, so there is nothing to remind you about.';
    if (status.reason === 'no-home') return 'Save a home address to get reminders.';
    return `Nothing to remind you about yet. Reminders follow the classes on your ${status.termLabel || 'current'} schedule.`;
  }
  if (status.state === 'blocked') {
    return 'Notifications are turned off for Rambler Registrar in your phone’s Settings.';
  }
  if (status.state === 'failed') return 'Could not update your reminders. They will update when you are back online.';
  return '';
}

export function __resetLeaveByForTests() {
  _state = { uid: null, enabled: false, status: { state: 'off' } };
  _listeners.clear();
  queue = Promise.resolve();
}
