// seat-watch-android.js — the Android seat-watch widget: its stored
// snapshot, drawing it, refreshing it from the account, and what Android's
// widget task does for it.
//
// Two ways the list gets fresh:
//   - the app writes it (components/SeatWatchWidgetGate.js) when the account
//     or the watch list changes, and when the app comes forward;
//   - the widget asks, with the app closed: its Refresh button, and Android's
//     half-hourly refresh. That runs here, headless: it waits for the saved
//     sign-in, reads the watch list and its sections, stores and redraws.
//
// "Fresh" means what the backend last read from LOCUS; the widget says when
// that was ("LOCUS read 10:00 AM"). It does not read LOCUS itself.
//
// Nothing here throws. firestore-data and firebaseConfig are required inside
// the functions that need them, so loading this file stays cheap and the
// widget library's Android-only native module is the only hard dependency.

import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { seatWatchDisplay, sameSeatWatchSnapshot } from './seat-watch';
import { loadSeatWatch } from './seat-watch-loader';
import { SeatWatchWidget } from './components/SeatWatchWidget';
import { SEAT_WATCH_WIDGET_NAME, SEAT_WATCH_SNAPSHOT_KEY, REFRESH_SEAT_WATCH } from './widget-android-names';

export const NOTE_CHECKING = { text: 'Checking…', warning: false };
export const NOTE_FAILED = { text: "Couldn't refresh. Showing the last reading.", warning: true };

function parse(raw) {
  if (raw == null || raw === '') return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : 'unreadable';
  } catch (e) {
    return 'unreadable';
  }
}

/** The stored snapshot, null (nothing stored) or 'unreadable'. */
export async function readSeatWatch(storage = AsyncStorage) {
  try {
    return parse(await storage.getItem(SEAT_WATCH_SNAPSHOT_KEY));
  } catch (e) {
    return 'unreadable';
  }
}

const element = (read, note, now) => <SeatWatchWidget display={seatWatchDisplay(read, now)} note={note} />;

/** Redraw every seat-watch widget on the home screen. False when there is none. */
export async function redrawSeatWatchWidget({ note = null, now = new Date(), storage = AsyncStorage } = {}) {
  try {
    const read = await readSeatWatch(storage);
    let found = true;
    await requestWidgetUpdate({
      widgetName: SEAT_WATCH_WIDGET_NAME,
      renderWidget: () => element(read, note, now),
      widgetNotFound: () => { found = false; },
    });
    return found;
  } catch (e) {
    console.log('[seat-watch] redraw skipped:', e.message || String(e));
    return false;
  }
}

// One at a time, in the order asked: a sign-out's clear must land after a
// write already under way.
let queue = Promise.resolve();
const inQueue = (fn) => {
  const run = queue.then(fn, fn);
  queue = run.then(() => {}, () => {});
  return run;
};

/**
 * Bring the stored snapshot in line with the account, and redraw.
 * uid: the signed-in account, or null. load: resolves loadSeatWatch's answer.
 * Resolves 'cleared' | 'written' | 'unchanged' | 'failed'. Never throws.
 */
export function syncSeatWatch({ uid, load, storage = AsyncStorage, now = new Date() } = {}) {
  return inQueue(async () => {
    try {
      if (!uid) {
        await storage.removeItem(SEAT_WATCH_SNAPSHOT_KEY);
        await redrawSeatWatchWidget({ now, storage });
        return 'cleared';
      }
      const loaded = await load();
      if (!loaded || loaded.state !== 'ok') return 'failed';
      const before = await readSeatWatch(storage);
      const unchanged = before && before !== 'unreadable' && sameSeatWatchSnapshot(before, loaded.snapshot);
      // Stored either way: an unchanged list still has a newer "checked" time.
      await storage.setItem(SEAT_WATCH_SNAPSHOT_KEY, JSON.stringify(loaded.snapshot));
      await redrawSeatWatchWidget({ now, storage });
      return unchanged ? 'unchanged' : 'written';
    } catch (e) {
      console.log('[seat-watch] sync skipped:', e.message || String(e));
      return 'failed';
    }
  });
}

/**
 * Refresh from the account with the app closed: wait for the saved sign-in,
 * then read and store. Used by the widget's own task.
 */
export async function refreshSeatWatchFromAccount({ now = new Date(), storage = AsyncStorage } = {}) {
  try {
    const { auth } = require('./firebaseConfig');
    const { fetchWatches, getSectionsByClassNumbers } = require('./firestore-data');
    const { getRegistrationTerm } = require('./term');
    // The sign-in is restored from storage asynchronously after start-up.
    if (auth && typeof auth.authStateReady === 'function') await auth.authStateReady();
    const user = auth && auth.currentUser;
    const uid = user && !user.isAnonymous ? user.uid : null;
    return await syncSeatWatch({
      uid,
      storage,
      now,
      load: () => loadSeatWatch({
        uid,
        api: { fetchWatches, getSectionsByClassNumbers },
        fallbackTermCode: getRegistrationTerm().code,
        now,
      }),
    });
  } catch (e) {
    console.log('[seat-watch] refresh skipped:', e.message || String(e));
    return 'failed';
  }
}

/**
 * What Android's widget task does for the seat-watch widget.
 *   added / resized    draw what is stored
 *   periodic update    refresh from the account, then draw
 *   Refresh pressed    say "Checking…", refresh, draw; on failure say so
 */
export async function seatWatchTaskHandler(props) {
  const draw = async (note) => props.renderWidget(element(await readSeatWatch(), note, new Date()));
  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_RESIZED':
      await draw(null);
      break;
    case 'WIDGET_UPDATE': {
      await refreshSeatWatchFromAccount();
      await draw(null);
      break;
    }
    case 'WIDGET_CLICK': {
      if (props.clickAction !== REFRESH_SEAT_WATCH) break;
      await draw(NOTE_CHECKING);
      const result = await refreshSeatWatchFromAccount();
      await draw(result === 'failed' ? NOTE_FAILED : null);
      break;
    }
    default:
      break;
  }
}

export function __resetSeatWatchAndroidForTests() {
  queue = Promise.resolve();
}
