// seat-alert-background.js — "Stop watching" on a seat alert, done without
// opening the app. Android only.
//
// Android runs the task below when a button on a notification is pressed with
// the app closed or out of sight (seat-alert-task.js registers it). With the
// app in front, the press reaches SeatAlertGate as before.
//
//   Stop watching  removes the watch, takes the alert out of the shade and
//                  posts "Stopped watching COMP 271 Sec 002" with an Undo
//                  button. The two buttons on an alert sit side by side, and a
//                  watch lost to a slip is a seat missed.
//   Undo           puts the watch back and says so in the same notice.
//
// If the change can't be made (no connection, nobody signed in), a notice says
// what is still true and where to change it, and the button works again.
//
// Nothing here throws: a task that throws is reported to Android as a failure
// and tells the user nothing.
import { Platform } from 'react-native';
import {
  seatAlertFromResponse, claimResponse, releaseResponse, seatAlertLabel,
  ACTION_STOP_WATCHING, ACTION_UNDO_STOP, SEAT_WATCH_NOTICE_CATEGORY,
} from './seat-alert';
import { dismissNotification, postSeatWatchNotice, forgetLastNotificationResponse } from './push';

export const SEAT_ALERT_TASK = 'rambler-seat-alert-actions';

// A write with no connection never settles. The task gets a short life, so
// give up and say so.
export const WRITE_TIMEOUT_MS = 20000;

const capitalized = (text) => text.charAt(0).toUpperCase() + text.slice(1);

// True for the buttons that work without the app in front.
export const isBackgroundAction = (alert) =>
  !!alert && (alert.action === ACTION_STOP_WATCHING || alert.action === ACTION_UNDO_STOP);

/**
 * The words of one of the app's own notices.
 * kind: 'stopped' | 'rewatched' | 'stop-failed' | 'undo-failed'
 */
export function seatWatchNotice(kind, alert) {
  const label = seatAlertLabel(alert);
  switch (kind) {
    case 'stopped':
      return {
        title: `Stopped watching ${label}`,
        body: "You won't get seat alerts for it.",
        categoryIdentifier: SEAT_WATCH_NOTICE_CATEGORY,
      };
    case 'rewatched':
      return { title: `Watching ${label} again`, body: "You'll get an alert when a seat opens." };
    case 'stop-failed':
      return {
        title: "Couldn't stop watching",
        body: `${capitalized(label)} is still watched. You can stop watching it on the Schedule tab.`,
      };
    case 'undo-failed':
      return {
        title: "Couldn't undo",
        body: `${capitalized(label)} is no longer watched. You can watch it again from Search.`,
      };
    default:
      return null;
  }
}

const within = (promise, ms) => {
  let timer;
  const gaveUp = new Promise((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  return Promise.race([Promise.resolve(promise).catch(() => null), gaveUp]).finally(() => clearTimeout(timer));
};

// The signed-in account. With the app closed the sign-in is read back from
// storage first.
async function signedInUid() {
  const { auth } = require('./firebaseConfig');
  if (auth && typeof auth.authStateReady === 'function') await auth.authStateReady();
  const user = auth && auth.currentUser;
  return user && !user.isAnonymous ? user.uid : null;
}

// The seat-watch widget lists the watches. With the app closed nothing else
// would bring it up to date.
async function refreshWidget() {
  if (Platform.OS !== 'android') return;
  try {
    await require('./seat-watch-android').refreshSeatWatchFromAccount();
  } catch (e) {
    // A build without the widget library.
  }
}

const defaultDeps = () => {
  const { addWatch, removeWatch } = require('./firestore-data');
  return { getUid: signedInUid, addWatch, removeWatch, refreshWidget, timeoutMs: WRITE_TIMEOUT_MS };
};

/**
 * Do what a "Stop watching" or "Undo" press asks, and answer in the shade.
 * response: a notification response, as the task or a listener receives it.
 * Resolves 'ignored' (not one of these presses, or already handled) |
 * 'stopped' | 'undone' | 'failed'. Never throws.
 */
export async function runSeatAlertAction(response, overrides = {}) {
  let alert = null;
  try {
    alert = seatAlertFromResponse(response);
    if (!isBackgroundAction(alert)) return 'ignored';
    // The task and the app's own listener can both be handed the same press.
    if (!claimResponse(alert)) return 'ignored';
    forgetLastNotificationResponse();

    const deps = { ...defaultDeps(), ...overrides };
    const stopping = alert.action === ACTION_STOP_WATCHING;
    const data = {
      classNumber: alert.classNumber,
      termCode: alert.termCode,
      courseCode: alert.courseCode,
      sectionNumber: alert.sectionNumber,
    };
    // Undo is pressed on the "Stopped watching" notice, so its id is that
    // notice's: the answer replaces it. A stop gets a notice of its own.
    const noticeId = stopping ? `seat-watch-${alert.termCode}-${alert.classNumber}-${alert.id}` : alert.id;
    const failedId = `${noticeId}-failed`;
    // A notice that can't be posted changes nothing about what was done.
    const post = (kind, identifier) =>
      Promise.resolve()
        .then(() => postSeatWatchNotice({ identifier, data: { ...data, kind }, ...seatWatchNotice(kind, alert) }))
        .catch(() => false);

    const uid = await within(deps.getUid(), deps.timeoutMs);
    const done = uid
      ? await within(
        stopping ? deps.removeWatch(uid, alert.classNumber) : deps.addWatch(uid, alert.termCode, alert.classNumber),
        deps.timeoutMs
      )
      : null;

    if (!done) {
      // The alert (or the notice) stays up, and its button works again.
      releaseResponse(alert);
      await post(stopping ? 'stop-failed' : 'undo-failed', failedId);
      return 'failed';
    }

    await dismissNotification(failedId);
    if (stopping) {
      await dismissNotification(alert.id);
      await post('stopped', noticeId);
    } else {
      await post('rewatched', noticeId);
    }
    await deps.refreshWidget();
    return stopping ? 'stopped' : 'undone';
  } catch (e) {
    console.log('[seat-alert] background button skipped:', e.message || String(e));
    if (alert) releaseResponse(alert);
    return 'failed';
  }
}

// The press inside what the task is handed, or null. The notification
// library's types say the press is the payload itself; its Android code
// (0.32) puts the payload under `notification`. Both are read.
export function pressFromTaskData(data) {
  if (!data || typeof data !== 'object') return null;
  if (typeof data.actionIdentifier === 'string') return data;
  const inner = data.notification;
  return inner && typeof inner === 'object' && typeof inner.actionIdentifier === 'string' ? inner : null;
}

// What Android runs. The same task is also started for every push that
// arrives; those carry no button press and are ignored.
export async function seatAlertTask({ data, error } = {}) {
  if (error) return;
  const press = pressFromTaskData(data);
  if (press) await runSeatAlertAction(press);
}
