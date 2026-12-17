// RegistrationDayGate — renders nothing; keeps Android's registration-day
// notification in step with the account: the student's window
// (registration-window-store) and the classes on that term's schedule and
// watch list.
//
// It syncs when the account, the window or the schedule changes, and when the
// app comes back to the foreground (seat counts move all day on registration
// day). It only reads anything inside the last LOOK_AHEAD_DAYS before the
// window; the rest of the year a sync just makes sure nothing is left up.
//
// The list and its order are the shared registration plan's
// (registration-plan.js), the same one the iOS registration widget shows.
//
// The notification's alarm does not survive a reboot, and its seat counts are
// as of the last sync, so both are refreshed here every time the app opens.
// On iOS, web and builds without the native module this does nothing at all.
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useAppContext } from '../AppContext';
import {
  fetchSchedule, getSectionsByClassNumbers, fetchPlans, fetchWatches, fetchCourseDetail,
  subscribeScheduleChanges,
} from '../firestore-data';
import { useRegistrationWindow } from '../registration-window-store';
import { registrationTermLabel } from '../registration-window';
import { loadRegistrationDay } from '../registration-day-data';
import {
  registrationDaySupported, refreshRegistrationDay, cancelRegistrationDay,
} from '../registration-day-android';

const API = { fetchSchedule, getSectionsByClassNumbers, fetchPlans, fetchWatches, fetchCourseDetail };

export const LOOK_AHEAD_DAYS = 7;
export const KEEP_AFTER_HOURS = 3; // registration-day.js keeps it up this long
export const FOREGROUND_RESYNC_MS = 5 * 60 * 1000;
export const SCHEDULE_SETTLE_MS = 1500;
const DAY_MS = 86400000;
const HOUR_MS = 3600000;

export default function RegistrationDayGate() {
  const { user, authLoading, profileStatus } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const { window, termCode } = useRegistrationWindow();
  const supported = registrationDaySupported();

  const windowRef = useRef(window);
  windowRef.current = window;
  const opensAtMs = window ? window.opensAt.getTime() : 0;
  const lastSyncRef = useRef(0);

  const sync = useCallback(async () => {
    if (!supported) return;
    lastSyncRef.current = Date.now();
    const win = windowRef.current;
    const now = new Date();
    const untilOpen = win ? win.opensAt - now : null;
    // Signed out, no window, more than a week away, or long over: nothing
    // should be up, and nothing needs reading.
    if (!uid || !win || untilOpen > LOOK_AHEAD_DAYS * DAY_MS || untilOpen < -KEEP_AFTER_HOURS * HOUR_MS) {
      await cancelRegistrationDay();
      return;
    }
    const loaded = await loadRegistrationDay({ uid, window: win, api: API, now });
    if (loaded.state !== 'ok') {
      lastSyncRef.current = 0; // a failed read should not hold off the next try
      return;
    }
    await refreshRegistrationDay({
      window: win,
      termLabel: registrationTermLabel(termCode),
      classes: loaded.classes,
      watching: loaded.watching,
      seatsAsOf: loaded.seatsAsOf,
      now,
    });
  }, [supported, uid, termCode]);

  // Account or window changed. Not while the saved profile is loading or
  // failed to load: the class year isn't known then, and "no window" would
  // take a good notification down on an offline launch
  // (RegistrationWidgetGate holds off for the same reason).
  const profileReady = profileStatus === 'ready';
  useEffect(() => {
    if (!supported || authLoading || (uid && !profileReady)) return;
    sync();
  }, [supported, authLoading, uid, profileReady, sync, opensAtMs]);

  // The schedule changed.
  useEffect(() => {
    if (!supported || !uid) return undefined;
    let timer = null;
    const stop = subscribeScheduleChanges(() => {
      clearTimeout(timer);
      timer = setTimeout(sync, SCHEDULE_SETTLE_MS);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [supported, uid, sync]);

  // Back in the foreground.
  useEffect(() => {
    if (!supported || !uid) return undefined;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && Date.now() - lastSyncRef.current > FOREGROUND_RESYNC_MS) sync();
    });
    return () => sub.remove();
  }, [supported, uid, sync]);

  return null;
}
