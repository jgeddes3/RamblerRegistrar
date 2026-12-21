// test-tools.js — a switch for testers, absent from the app people download.
//
// Much of what the phone's widgets, Siri and reminders do depends on the
// date: there has to be a term in session, and the registration countdown
// only appears in the week before a student's window. Testing those would
// mean waiting weeks or months. With test tools on, a tester can tell the
// app to behave as if:
//   - a chosen term is in session now, and
//   - their registration window opens a few hours (or minutes) from now,
// and can send themselves a seat alert without waiting for a seat to open.
//
// WHO GETS IT. Only builds made with EXPO_PUBLIC_TEST_TOOLS=1 (the
// "testflight" profile in eas.json) and development builds. In a store
// build (the "production" profile) TEST_TOOLS_BUILD is false, and then:
//   - nothing here can be turned on, and anything a test build left in
//     storage on the same phone is never read;
//   - the More tab has no Test tools row and the screen is not registered;
//   - every function below answers as if this file did not exist.
// So the store app's behaviour is exactly what it was.
//
// WHAT IT TOUCHES. Only what this phone builds from the schedule: the
// leave-by reminders, both widgets' snapshots, the countdown, the day map
// page, and Siri's answers (which read the snapshot). The app's own screens
// (Home's "today" card, Profile's registration time, the fill warnings)
// keep using the real date and the real window, so a tester sees the fake
// and the real side by side rather than a whole app lying about the date.

import { useSyncExternalStore } from 'react';
import { termLabelFor, termCodeFor } from './plan-utils';

// Expo inlines EXPO_PUBLIC_* at build time, so in a store build this is the
// constant false and the bundler can drop what it guards.
// (Off under the test runner, which is also a development environment: each
// test turns it on for itself, so no other test sees a Test tools row.)
export const TEST_TOOLS_BUILD =
  process.env.NODE_ENV !== 'test'
  && ((typeof __DEV__ !== 'undefined' && __DEV__ === true) || process.env.EXPO_PUBLIC_TEST_TOOLS === '1');

export const TEST_TOOLS_KEY = '@rambler_test_tools';

let _enabled = TEST_TOOLS_BUILD;
// { termCode: string|null, windowAt: number|null (ms) }
let _state = { termCode: null, windowAt: null };
const _listeners = new Set();
const emit = () => _listeners.forEach((l) => l());

export const testToolsEnabled = () => _enabled;
export const getTestTools = () => _state;
export function subscribeTestTools(listener) {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
}
export function useTestTools() {
  return useSyncExternalStore(subscribeTestTools, getTestTools, getTestTools);
}

// ---- what the rest of the app asks --------------------------------------------
/**
 * The term to treat as in session, or null to use the calendar.
 * -> { code, label, dates: { start, end } } with dates that span `now`, so
 * nothing downstream decides the term hasn't started or has ended.
 */
export function pretendTerm(now = new Date()) {
  if (!_enabled || !_state.termCode) return null;
  const day = (offset) => new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
  return {
    code: _state.termCode,
    label: termLabelFor(_state.termCode),
    dates: { start: day(-30), end: day(60) },
  };
}

/**
 * The registration window to pretend, shaped like
 * registration-window.resolveWindow()'s result, or null to use the real one.
 */
export function pretendWindow(termCode, now = new Date()) {
  if (!_enabled || !_state.windowAt) return null;
  const opensAt = new Date(_state.windowAt);
  return {
    termCode: String(termCode),
    opensAt,
    source: 'yours',
    basis: null,
    weekPublished: false,
    hasOpened: now >= opensAt,
  };
}

// ---- what the Test tools screen does -----------------------------------------
async function persist(storage) {
  if (!storage) return;
  try {
    await storage.setItem(TEST_TOOLS_KEY, JSON.stringify(_state));
  } catch (e) {
    // Kept for this run at least.
  }
}

function set(patch, storage) {
  if (!_enabled) return false; // a store build: there is nothing to set
  _state = { ..._state, ...patch };
  emit();
  persist(storage);
  return true;
}

/** Treat this term as in session (a term code), or null for the calendar. */
export const setPretendTerm = (termCode, storage) =>
  set({ termCode: termCode ? String(termCode) : null }, storage);

/** Pretend the registration window opens this many minutes from now; null clears. */
export function setPretendWindowIn(minutes, storage, now = new Date()) {
  const at = Number.isFinite(minutes) ? now.getTime() + Math.round(minutes * 60000) : null;
  return set({ windowAt: at }, storage);
}

/** Back to the real date and the real window. */
export const clearTestTools = (storage) => set({ termCode: null, windowAt: null }, storage);

/** Read what an earlier run of a test build chose. Does nothing in a store build. */
export async function hydrateTestTools(storage) {
  if (!_enabled || !storage) return;
  try {
    const raw = await storage.getItem(TEST_TOOLS_KEY);
    const parsed = raw ? JSON.parse(raw) : null;
    if (!parsed || typeof parsed !== 'object') return;
    const termCode = typeof parsed.termCode === 'string' && /^1\d{2}[26]$/.test(parsed.termCode) ? parsed.termCode : null;
    const windowAt = Number.isFinite(parsed.windowAt) ? parsed.windowAt : null;
    if (termCode !== _state.termCode || windowAt !== _state.windowAt) {
      _state = { termCode, windowAt };
      emit();
    }
  } catch (e) {
    // Unreadable: stay on the real date.
  }
}

/**
 * The two terms worth pretending: the Fall or Spring nearest behind `now`
 * and the one nearest ahead. -> [{ code, label }]
 */
export function pretendTermChoices(now = new Date()) {
  const year = now.getFullYear();
  const month = now.getMonth() + 1;
  // Jan-May: Spring of this year is current, Fall follows. Jun-Dec: Fall of
  // this year, then Spring of the next.
  const codes = month <= 5
    ? [termCodeFor('Spring', year), termCodeFor('Fall', year)]
    : [termCodeFor('Fall', year), termCodeFor('Spring', year + 1)];
  return codes.map((code) => ({ code, label: termLabelFor(code) }));
}

/**
 * The notification a real seat alert would be, for a section the tester
 * watches or has on their schedule: same title, body, data and buttons as
 * backend/watch-poller.js sends. -> expo-notifications request content.
 */
export function testSeatAlertContent(section, termCode) {
  const courseCode = `${section.subject || ''} ${section.catalog_number || ''}`.trim();
  const sectionNumber = section.section_number ? String(section.section_number) : '';
  const days = section.meeting_days || '';
  const time = section.meeting_time_start && section.meeting_time_end
    ? `${section.meeting_time_start}-${section.meeting_time_end}`
    : section.meeting_time_start || '';
  const meeting = [days, time].filter(Boolean).join(' ') || 'TBA';
  return {
    title: `Seat opened: ${courseCode}`,
    body: `${courseCode} Sec ${sectionNumber || '?'} (${meeting}) is now Open. Grab it in LOCUS!`,
    categoryIdentifier: 'seat-open',
    data: {
      classNumber: String(section.class_number), termCode: String(termCode), courseCode, sectionNumber,
    },
    sound: true,
  };
}

export function __setTestToolsForTests({ enabled = TEST_TOOLS_BUILD, termCode = null, windowAt = null } = {}) {
  _enabled = enabled;
  _state = { termCode, windowAt };
  _listeners.clear();
}
