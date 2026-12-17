// RegistrationWidgetGate — renders nothing; keeps the registration widget's
// snapshot (when your window opens, and the classes to sign up for) in step
// with the account. The Next Class widget's twin is DeviceScheduleGate.
//
// It syncs when what the snapshot is built from changes:
//   - who is signed in (signing out clears it),
//   - the student's own registration time, or what the estimate is made
//     from (class year, Honors, athlete),
//   - the schedule (firestore-data tells it after every schedule write),
//   - and on return to the foreground, at most every few hours: the multi-
//     year plan and fill history have no change signal of their own.
//
// The same sync asks iOS for the countdown on the Lock Screen and in the
// Dynamic Island (registration-activity.js), since it shows the same thing.
//
// With no widget in the build (Android, web) it does nothing at all.
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useAppContext } from '../AppContext';
import {
  fetchSchedule, getSectionsByClassNumbers, fetchPlans, fetchCourseDetail, subscribeScheduleChanges,
} from '../firestore-data';
import { useRegistrationWindow, loadSavedWindow } from '../registration-window-store';
import { resolveWindow, upcomingRegistrationTerm } from '../registration-window';
import { loadRegistrationPlan } from '../registration-plan-loader';
import { refreshRegistrationSnapshot, syncRegistrationCountdown, widgetSupported } from '../widget-bridge';
import { pretendWindow, useTestTools } from '../test-tools';

const API = { fetchSchedule, getSectionsByClassNumbers, fetchPlans, fetchCourseDetail };

export const FOREGROUND_RESYNC_MS = 6 * 60 * 60 * 1000;
export const SCHEDULE_SETTLE_MS = 1500; // several quick edits make one sync

export default function RegistrationWidgetGate() {
  const { user, authLoading, profileStatus, classYear, isHonors, isAthlete } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const supported = widgetSupported();

  // Read for its changes only: a new time entered in Profile must resync.
  // Each sync works the window out afresh, with its own clock reading.
  const { window: shown } = useRegistrationWindow();
  const windowKey = shown ? `${shown.termCode}|${shown.opensAt.getTime()}|${shown.source}` : '';
  // A tester changing the pretend window resyncs too (never changes in the store app).
  const testWindowAt = useTestTools().windowAt;

  const lastSyncRef = useRef(0);
  const sync = useCallback(async () => {
    lastSyncRef.current = Date.now();
    const now = new Date();
    let snapshot = null; // what this sync read, when it read anything
    const result = await refreshRegistrationSnapshot({
      uid,
      load: async () => {
        const saved = await loadSavedWindow(uid);
        const termCode = upcomingRegistrationTerm(now);
        // A test build can pretend the window is a few hours away
        // (test-tools.js); otherwise the student's own time or the estimate.
        const window = pretendWindow(termCode, now) || resolveWindow({
          termCode, saved: saved && saved.uid === uid ? saved : null, classYear, isHonors, isAthlete, now,
        });
        const loaded = await loadRegistrationPlan({ uid, termCode, window, api: API, now });
        if (loaded && loaded.state === 'ok') snapshot = loaded.snapshot;
        return loaded;
      },
    });
    // The countdown on the Lock Screen follows the same snapshot: asked for
    // in the week before the window, taken down when nobody is signed in.
    // A failed read changes nothing.
    if (!uid) await syncRegistrationCountdown(null, now);
    else if (snapshot) await syncRegistrationCountdown(snapshot, now);
    // A failed sync should not hold off the next foreground retry.
    if (result === 'failed') lastSyncRef.current = 0;
  }, [uid, classYear, isHonors, isAthlete]);

  // Account, the window, or what it is estimated from changed. Not while the
  // saved profile is loading or failed to load: the class year isn't known
  // then, and "no window" would wipe a good snapshot on an offline launch.
  const profileReady = profileStatus === 'ready';
  useEffect(() => {
    if (!supported || authLoading || !profileReady) return;
    sync();
  }, [supported, authLoading, profileReady, sync, windowKey, testWindowAt]);

  const follows = supported && !!uid;

  // The schedule changed.
  useEffect(() => {
    if (!follows) return undefined;
    let timer = null;
    const stop = subscribeScheduleChanges(() => {
      clearTimeout(timer);
      timer = setTimeout(sync, SCHEDULE_SETTLE_MS);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [follows, sync]);

  // Back in the foreground.
  useEffect(() => {
    if (!follows) return undefined;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && Date.now() - lastSyncRef.current > FOREGROUND_RESYNC_MS) sync();
    });
    return () => sub.remove();
  }, [follows, sync]);

  return null;
}
