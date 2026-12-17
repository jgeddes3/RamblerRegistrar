/**
 * student-kind.js
 *
 * Which classes this student can take: an ordinary Chicago undergraduate, a
 * student spending a term at the Rome Center, or a student in the adult
 * program (School of Continuing & Professional Studies). Search, Add a class,
 * the course pop-up and the schedule generator show only the sections that
 * kind of student may register for (section-place.js canTake).
 *
 * The choice is kept on this phone only (AsyncStorage), tagged with the
 * account it belongs to, like the registration time: the Firestore profile's
 * rules list every allowed field, so a new field there needs a rules release
 * first. Deleting the account removes it (ProfileScreen's LOCAL_ACCOUNT_KEYS).
 *
 * Rome is for one term. The saved choice carries the term it was made for, and
 * for any other term the student counts as a Chicago undergraduate again.
 */

import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppContext } from './AppContext';

export const STUDENT_KIND_KEY = '@rambler_student_kind';

/** The kinds a student can pick in Profile, in the order shown. */
export const KIND_CHOICES = ['chicago', 'rome', 'adult'];
const KNOWN_KINDS = ['chicago', 'rome', 'adult', 'dual-credit'];

let _saved = null; // { uid, kind, termCode } | null
const _listeners = new Set();

const emit = () => _listeners.forEach((l) => l());
const subscribe = (listener) => {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
};
export const getSavedKind = () => _saved;

const setSaved = (next) => {
  const same =
    (next === null && _saved === null) ||
    (next && _saved && next.uid === _saved.uid && next.kind === _saved.kind && next.termCode === _saved.termCode);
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
  if (!KNOWN_KINDS.includes(v.kind)) return null;
  // A choice saved under another account on this phone is not this student's.
  if (!uid || v.uid !== uid) return null;
  return { uid: v.uid, kind: v.kind, termCode: typeof v.termCode === 'string' ? v.termCode : '' };
}

/**
 * The kind to plan `termCode` as. PURE.
 * Nothing saved, another account's choice, or a Rome term other than this one
 * all come back as 'chicago'.
 */
export function effectiveKind(saved, uid, termCode) {
  if (!saved || !uid || saved.uid !== uid) return 'chicago';
  if (saved.kind === 'rome') {
    return termCode && saved.termCode === String(termCode) ? 'rome' : 'chicago';
  }
  return KNOWN_KINDS.includes(saved.kind) ? saved.kind : 'chicago';
}

/** Read the saved choice for this account. A failed read counts as none. */
export async function loadStudentKind(uid, storage = AsyncStorage) {
  let next = null;
  try {
    next = parseStored(await storage.getItem(STUDENT_KIND_KEY), uid);
  } catch (e) {
    next = null;
  }
  setSaved(next);
  return next;
}

/**
 * Save the student's choice. The screens update at once; the return value says
 * whether it also reached storage. 'chicago' is the default, so it is stored
 * as nothing saved.
 */
export async function saveStudentKind({ uid, kind, termCode }, storage = AsyncStorage) {
  if (!uid || !KNOWN_KINDS.includes(kind)) return false;
  if (kind === 'chicago') {
    setSaved(null);
    try {
      await storage.removeItem(STUDENT_KIND_KEY);
      return true;
    } catch (e) {
      return false;
    }
  }
  const value = { uid, kind, termCode: kind === 'rome' ? String(termCode || '') : '' };
  if (kind === 'rome' && !value.termCode) return false;
  setSaved(value);
  try {
    await storage.setItem(STUDENT_KIND_KEY, JSON.stringify(value));
    return true;
  } catch (e) {
    return false;
  }
}

/** Hook: the kind of student to plan `termCode` as. */
export function useStudentKind(termCode) {
  const { user } = useAppContext();
  const uid = user ? user.uid : null;
  const saved = useSyncExternalStore(subscribe, getSavedKind, getSavedKind);

  useEffect(() => {
    loadStudentKind(uid);
  }, [uid]);

  return effectiveKind(saved, uid, termCode);
}

export function __resetStudentKindForTests() {
  _saved = null;
  _listeners.clear();
}
