/**
 * registration-window-store.js
 *
 * Where the student's own "My registration opens" time lives, and the hook
 * screens use to read the window they should plan against.
 *
 * The time is kept on this phone only (AsyncStorage), tagged with the account
 * it belongs to. It is not written to the Firestore profile: that document's
 * rules list every allowed field, so a new field there needs a rules release
 * first. Deleting the account removes it (ProfileScreen's LOCAL_ACCOUNT_KEYS).
 */

import { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppContext } from './AppContext';
import { resolveWindow, upcomingRegistrationTerm } from './registration-window';

export const REGISTRATION_WINDOW_KEY = '@rambler_registration_window';

let _saved = null; // { uid, termCode, opensAt } | null
const _listeners = new Set();

const emit = () => _listeners.forEach((l) => l());
const subscribe = (listener) => {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
};
export const getSavedWindow = () => _saved;

const setSaved = (next) => {
  const same =
    (next === null && _saved === null) ||
    (next && _saved && next.uid === _saved.uid && next.termCode === _saved.termCode && next.opensAt === _saved.opensAt);
  if (same) return;
  _saved = next;
  emit();
};

function parseStored(raw, uid) {
  if (typeof raw !== 'string' || !raw) return null;
  let v;
  try {
    v = JSON.parse(raw);
  } catch (e) {
    return null;
  }
  if (!v || typeof v !== 'object') return null;
  if (typeof v.termCode !== 'string' || typeof v.opensAt !== 'string') return null;
  if (Number.isNaN(new Date(v.opensAt).getTime())) return null;
  // A time saved under another account on this phone is not this student's.
  if (!uid || v.uid !== uid) return null;
  return { uid: v.uid, termCode: v.termCode, opensAt: v.opensAt };
}

/** Read the saved time for this account. A failed read counts as "none saved". */
export async function loadSavedWindow(uid, storage = AsyncStorage) {
  let next = null;
  try {
    next = parseStored(await storage.getItem(REGISTRATION_WINDOW_KEY), uid);
  } catch (e) {
    next = null;
  }
  setSaved(next);
  return next;
}

/**
 * Save the student's own time for a term. The screen updates at once; the
 * return value says whether it also reached storage.
 */
export async function saveWindow({ uid, termCode, opensAt }, storage = AsyncStorage) {
  const date = opensAt instanceof Date ? opensAt : new Date(opensAt);
  if (!uid || !termCode || Number.isNaN(date.getTime())) return false;
  const value = { uid, termCode: String(termCode), opensAt: date.toISOString() };
  setSaved(value);
  try {
    await storage.setItem(REGISTRATION_WINDOW_KEY, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}

/** Forget the student's own time, going back to the estimate. */
export async function clearSavedWindow(storage = AsyncStorage) {
  setSaved(null);
  try {
    await storage.removeItem(REGISTRATION_WINDOW_KEY);
    return true;
  } catch (e) {
    return false;
  }
}

/**
 * The registration window to plan against, for the next registration week.
 *
 * @returns {{ termCode: string, window: object|null, isYours: boolean }}
 *   window is resolveWindow()'s result: null when there is no saved time and
 *   nothing to estimate from (no class year on the profile).
 */
export function useRegistrationWindow() {
  const { user, classYear, isHonors, isAthlete } = useAppContext();
  const uid = user ? user.uid : null;
  const saved = useSyncExternalStore(subscribe, getSavedWindow, getSavedWindow);
  // One clock reading per mount: the window's "has it opened" answer should
  // not flip between two renders of the same screen.
  const [now] = useState(() => new Date());

  useEffect(() => {
    loadSavedWindow(uid);
  }, [uid]);

  const termCode = upcomingRegistrationTerm(now);
  const window = useMemo(
    () => resolveWindow({
      termCode,
      saved: saved && saved.uid === uid ? saved : null,
      classYear,
      isHonors,
      isAthlete,
      now,
    }),
    [termCode, saved, uid, classYear, isHonors, isAthlete, now]
  );

  return { termCode, window, isYours: !!window && window.source === 'yours' };
}

export function __resetWindowStoreForTests() {
  _saved = null;
  _listeners.clear();
}
