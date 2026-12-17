// CalendarSyncGate — renders nothing; keeps the "Rambler Registrar" calendar
// on THIS PHONE in step with the account's schedules (calendar-sync.js).
//
// It syncs when what the calendar is built from changes:
//   - who is signed in,
//   - the calendar switch in Profile (turning it off takes the calendar back
//     out),
//   - the schedule (firestore-data tells it after every schedule write),
//   - and when the app comes back to the foreground, at most every few hours:
//     a section's time or room can change in LOCUS.
//
// With the switch off a sync reads nothing.
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppContext } from '../AppContext';
import { fetchSchedule, getSectionsByClassNumbers, subscribeScheduleChanges } from '../firestore-data';
import { useCalendarSync, hydrateCalendarSync, refreshCalendar, calendarSupported } from '../calendar-sync';

const API = { fetchSchedule, getSectionsByClassNumbers };

export const FOREGROUND_RESYNC_MS = 6 * 60 * 60 * 1000;
export const SCHEDULE_SETTLE_MS = 1500; // several quick edits make one sync

export default function CalendarSyncGate() {
  const { user, authLoading } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const calendar = useCalendarSync();
  // The stored choice is read per account; until it has been, `enabled`
  // still belongs to whoever was signed in before.
  const hydrated = calendar.uid === uid;
  const enabled = hydrated && calendar.enabled;
  const follows = calendarSupported() && !!uid && enabled;

  const lastSyncRef = useRef(0);
  const sync = useCallback(async () => {
    lastSyncRef.current = Date.now();
    const status = await refreshCalendar({ storage: AsyncStorage, uid, enabled, api: API });
    // A failed sync should not hold off the next foreground retry.
    if (status && status.state === 'failed') lastSyncRef.current = 0;
  }, [uid, enabled]);

  // Read this account's choice once auth has settled.
  useEffect(() => {
    if (authLoading || !calendarSupported()) return;
    hydrateCalendarSync(AsyncStorage, uid);
  }, [authLoading, uid]);

  // Account or switch changed.
  useEffect(() => {
    if (authLoading || !hydrated || !calendarSupported()) return;
    sync();
  }, [authLoading, hydrated, sync]);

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
