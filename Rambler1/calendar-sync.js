// calendar-sync.js — the device side of "classes in my calendar": the on/off
// choice, and keeping the phone's calendar equal to the plan from
// calendar-plan.js.
//
// The classes go into the phone's own calendar store, which is what Apple
// Calendar and Google Calendar both show, in a calendar of their own named
// "Rambler Registrar". The student can hide it, recolour it or delete it like
// any other calendar, and nothing of theirs is ever edited: every event this
// writes is in that one calendar.
//
// What is synced: the schedule of every term the Schedule tab offers (the
// term in session and the one being registered for).
//
// Same contract as push.js and leave-by-reminders.js: nothing here throws,
// and web gets no-ops.
//
// The choice is kept on the phone only, under one key with the account's uid
// inside (the leave-by-reminders.js pattern), together with which calendar is
// ours and which events are in it. Deleting the account removes the key
// (ProfileScreen's LOCAL_ACCOUNT_KEYS).

import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import * as Calendar from 'expo-calendar';
import { planCalendarEvents, diffCalendar } from './calendar-plan';
import { getRegistrationTerm, scheduleTermOptions } from './term';
import { MAROON } from './theme';

export const CALENDAR_PREF_KEY = '@rambler_calendar_sync';
export const CALENDAR_TITLE = 'Rambler Registrar';

// ---- the choice + what the last sync did -------------------------------------
// status.state:
//   'off'      not turned on (or signed out)
//   'pending'  turned on, first sync not finished
//   'set'      count events are in the calendar (classes: how many classes)
//   'none'     on, but no class on the schedule has a meeting time
//   'blocked'  on, but the app may not use the calendar (phone Settings)
//   'failed'   the schedule could not be read or the calendar not written;
//              whatever is in the calendar is left alone
let _state = { uid: null, enabled: false, status: { state: 'off' } };
const _listeners = new Set();
const emit = () => _listeners.forEach((l) => l());
const setState = (patch) => {
  _state = { ..._state, ...patch };
  emit();
};

export const getCalendarSync = () => _state;
export function subscribeCalendarSync(listener) {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
}
export function useCalendarSync() {
  return useSyncExternalStore(subscribeCalendarSync, getCalendarSync, getCalendarSync);
}

export const calendarSupported = () => Platform.OS === 'ios' || Platform.OS === 'android';

// ---- what is stored ------------------------------------------------------------
// { uid, enabled, calendarId, events: { [key]: { id, fingerprint } } }
// Anything unreadable, or another account's, reads as "nothing stored".
async function readStored(storage, uid) {
  try {
    if (!uid) return null;
    const raw = await storage.getItem(CALENDAR_PREF_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || parsed.uid !== uid) return null;
    return {
      uid,
      enabled: parsed.enabled === true,
      calendarId: typeof parsed.calendarId === 'string' ? parsed.calendarId : null,
      events: parsed.events && typeof parsed.events === 'object' ? parsed.events : {},
    };
  } catch (e) {
    return null;
  }
}

async function writeStored(storage, value) {
  await storage.setItem(CALENDAR_PREF_KEY, JSON.stringify(value));
}

// Read the stored choice for whoever is signed in now (uid null = nobody).
export async function hydrateCalendarSync(storage, uid) {
  const stored = await readStored(storage, uid);
  const enabled = !!stored && stored.enabled;
  setState({ uid: uid || null, enabled, status: { state: enabled ? 'pending' : 'off' } });
  return enabled;
}

// Turn the calendar on or off for this account. Shows at once; resolves false
// if the choice could not be stored (it then goes back). Turning it off keeps
// what is known about the calendar, so the sync that follows can remove it.
export async function setCalendarSyncEnabled(storage, uid, enabled) {
  if (!uid) return false;
  const next = enabled === true;
  const before = _state;
  setState({ uid, enabled: next, status: { state: next ? 'pending' : 'off' } });
  try {
    const stored = (await readStored(storage, uid)) || { uid, calendarId: null, events: {} };
    await writeStored(storage, { ...stored, uid, enabled: next });
    return true;
  } catch (e) {
    setState({ enabled: before.enabled, status: before.status });
    return false;
  }
}

// ---- permission -----------------------------------------------------------
export async function hasCalendarPermission() {
  if (!calendarSupported()) return false;
  try {
    const { status } = await Calendar.getCalendarPermissionsAsync();
    return status === 'granted';
  } catch (e) {
    return false;
  }
}

// Asks if not yet decided. true = the app may use the calendar.
export async function ensureCalendarPermission() {
  if (!calendarSupported()) return false;
  try {
    let { status } = await Calendar.getCalendarPermissionsAsync();
    if (status !== 'granted') ({ status } = await Calendar.requestCalendarPermissionsAsync());
    return status === 'granted';
  } catch (e) {
    return false;
  }
}

// ---- our calendar ---------------------------------------------------------------
async function calendarExists(id) {
  if (!id) return false;
  const all = await Calendar.getCalendarsAsync(Calendar.EntityTypes.EVENT);
  return (all || []).some((c) => c && String(c.id) === String(id));
}

async function createOurCalendar() {
  // iOS: next to the student's own calendars (iCloud if they use it, so it
  // reaches their other Apple devices). Android: a calendar kept on the phone.
  const source = Platform.OS === 'ios'
    ? (await Calendar.getDefaultCalendarAsync()).source
    : { isLocalAccount: true, name: CALENDAR_TITLE };
  return Calendar.createCalendarAsync({
    title: CALENDAR_TITLE,
    name: 'rambler-registrar',
    color: MAROON,
    entityType: Calendar.EntityTypes.EVENT,
    sourceId: source && source.id,
    source,
    ownerAccount: 'personal',
    accessLevel: Calendar.CalendarAccessLevel.OWNER,
  });
}

async function removeEvent(id) {
  try {
    // futureEvents from the first one: the whole weekly run.
    await Calendar.deleteEventAsync(id, { futureEvents: true });
  } catch (e) {
    // already gone (the student deleted it): nothing left to remove
  }
}

const addEvent = (calendarId, e) => Calendar.createEventAsync(calendarId, {
  title: e.title,
  location: e.location || undefined,
  notes: e.notes,
  startDate: e.start,
  endDate: e.end,
  recurrenceRule: { frequency: Calendar.Frequency.WEEKLY, interval: 1, endDate: e.until },
  // A Rome Center class keeps its Rome hour when the clocks change there and
  // when the phone crosses the Atlantic. Other classes use the phone's zone.
  ...(e.timeZone ? { timeZone: e.timeZone, endTimeZone: e.timeZone } : {}),
});

// ---- the schedules to put in the calendar ------------------------------------
/**
 * api: { fetchSchedule, getSectionsByClassNumbers } from firestore-data.
 * -> { state: 'ok', terms: [{ term, sections }] } | { state: 'failed' }
 * A failed read is not an empty schedule. Never throws.
 */
export async function loadCalendarSchedules({ uid, api, now = new Date() } = {}) {
  if (!uid || !api) return { state: 'failed' };
  try {
    const terms = [];
    for (const term of scheduleTermOptions(getRegistrationTerm(), now)) {
      const sched = await api.fetchSchedule(uid, term.code); // throws on read error
      const ids = (sched && sched.section_ids) || [];
      if (ids.length === 0) {
        terms.push({ term, sections: [] });
        continue;
      }
      // Resolves [] when the read fails, and a schedule with ids has rows.
      const sections = await api.getSectionsByClassNumbers(term.code, ids);
      if (!sections || sections.length === 0) return { state: 'failed' };
      terms.push({ term, sections });
    }
    return { state: 'ok', terms };
  } catch (e) {
    return { state: 'failed' };
  }
}

// Syncs run one at a time, in the order asked for (see leave-by-reminders.js).
let queue = Promise.resolve();
const inQueue = (fn) => {
  const run = queue.then(fn, fn);
  queue = run.then(() => {}, () => {});
  return run;
};

/**
 * Bring the phone's calendar in line with the account's schedules.
 * storage: AsyncStorage. uid: the signed-in account, or null. enabled: the
 * choice. api: firestore-data's { fetchSchedule, getSectionsByClassNumbers };
 * or load: a function resolving what loadCalendarSchedules does.
 * Resolves the status it set (see the top of the file). Never throws.
 */
export function refreshCalendar({ storage, uid, enabled, api, load, now = new Date() } = {}) {
  if (!calendarSupported()) return Promise.resolve({ state: 'off' });
  return inQueue(async () => {
    // The status belongs to whoever the store is showing now.
    const report = (status) => {
      if (_state.uid === (uid || null)) setState({ status });
      return status;
    };
    try {
      // Signed out: the calendar stays as it is on the phone. It is the
      // student's, and they are still taking the classes.
      if (!uid) return report({ state: 'off' });
      const stored = (await readStored(storage, uid)) || { uid, enabled: !!enabled, calendarId: null, events: {} };

      if (!enabled) {
        // Turned off: take our calendar, and with it every event, back out.
        if (stored.calendarId && (await hasCalendarPermission())) {
          try {
            if (await calendarExists(stored.calendarId)) await Calendar.deleteCalendarAsync(stored.calendarId);
          } catch (e) {
            return report({ state: 'failed' }); // still there: try again next sync
          }
        }
        if (stored.calendarId || Object.keys(stored.events).length) {
          await writeStored(storage, { uid, enabled: false, calendarId: null, events: {} });
        }
        return report({ state: 'off' });
      }

      if (!(await hasCalendarPermission())) return report({ state: 'blocked' });

      // A failed read is not an empty schedule: leave the calendar alone.
      const loaded = await (load ? load() : loadCalendarSchedules({ uid, api, now }));
      if (!loaded || loaded.state !== 'ok') return report({ state: 'failed' });
      const plan = loaded.terms.flatMap(({ term, sections }) => planCalendarEvents(sections, term));

      // Our calendar: the one from last time if the student has not deleted
      // it, else a new one (and then nothing in it is known).
      let { calendarId, events } = stored;
      if (!(await calendarExists(calendarId))) {
        if (plan.length === 0) {
          await writeStored(storage, { uid, enabled: true, calendarId: null, events: {} });
          return report({ state: 'none' });
        }
        calendarId = await createOurCalendar();
        events = {};
      }

      const { remove, add } = diffCalendar(events, plan);
      const next = { ...events };
      let failed = 0;
      for (const { key, id } of remove) {
        await removeEvent(id);
        delete next[key];
      }
      for (const event of add) {
        try {
          const id = await addEvent(calendarId, event);
          if (id) next[event.key] = { id: String(id), fingerprint: event.fingerprint };
          else failed += 1;
        } catch (e) {
          failed += 1;
          console.log('[calendar] event not added:', e.message || String(e));
        }
      }
      // Stored even when some failed: what did get written must be known, or
      // the next sync would write it twice.
      await writeStored(storage, { uid, enabled: true, calendarId, events: next });

      const count = Object.keys(next).length;
      if (failed > 0) return report({ state: 'failed' });
      if (count === 0) return report({ state: 'none' });
      const classes = new Set(Object.keys(next).map((key) => key.split(':').slice(0, 2).join(':'))).size;
      return report({ state: 'set', count, classes });
    } catch (e) {
      console.log('[calendar] sync skipped:', e.message || String(e));
      return report({ state: 'failed' });
    }
  });
}

// ---- words for Profile ---------------------------------------------------------
// One line under the switch saying what the phone has actually done, or ''.
export function calendarStatusLine(status) {
  if (!status) return '';
  if (status.state === 'set') {
    const n = status.classes || 0;
    return `${n} ${n === 1 ? 'class is' : 'classes are'} in the "${CALENDAR_TITLE}" calendar on this phone. It updates when your schedule changes.`;
  }
  if (status.state === 'none') return 'No class on your schedule has a meeting time yet, so there is nothing to add.';
  if (status.state === 'blocked') {
    return 'Rambler Registrar is not allowed to use your calendar. Allow it in your phone’s Settings.';
  }
  if (status.state === 'failed') return 'Could not update your calendar. It will update when you are back online.';
  return '';
}

export function __resetCalendarSyncForTests() {
  _state = { uid: null, enabled: false, status: { state: 'off' } };
  _listeners.clear();
  queue = Promise.resolve();
}
