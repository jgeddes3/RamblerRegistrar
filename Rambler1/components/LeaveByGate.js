// LeaveByGate — renders nothing; keeps the phone's leave-by reminders in step
// with the account (leave-by-reminders.js does the work).
//
// It syncs when any of what the reminders are built from changes:
//   - who is signed in (signing out cancels them),
//   - the switch in Profile,
//   - the home address,
//   - the schedule (firestore-data tells it after every schedule write),
//   - and when the app comes back to the foreground, at most every few hours:
//     reminders are only set a few weeks ahead, so they need topping up, and
//     a section's time can change in LOCUS.
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppContext } from '../AppContext';
import {
  fetchSchedule, getSectionsByClassNumbers, fetchBuildings, subscribeScheduleChanges,
} from '../firestore-data';
import { useLeaveBy, hydrateLeaveBy, refreshLeaveByReminders } from '../leave-by-reminders';

const API = { fetchSchedule, getSectionsByClassNumbers, fetchBuildings };

export const FOREGROUND_RESYNC_MS = 6 * 60 * 60 * 1000;
export const SCHEDULE_SETTLE_MS = 1500; // several quick edits make one sync

export default function LeaveByGate() {
  const { user, authLoading, userLocations, profileStatus } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const leaveBy = useLeaveBy();
  // The stored choice is read per account; until it has been, `enabled`
  // still belongs to whoever was signed in before.
  const enabled = leaveBy.uid === uid && leaveBy.enabled;
  const hydrated = leaveBy.uid === uid;

  const home = (userLocations || []).find((l) => l.is_primary) || null;
  const homeKey = home ? `${home.latitude},${home.longitude}` : '';
  const homeRef = useRef(home);
  homeRef.current = home;

  const lastSyncRef = useRef(0);
  const sync = useCallback(async () => {
    lastSyncRef.current = Date.now();
    const status = await refreshLeaveByReminders({ uid, enabled, home: homeRef.current, api: API });
    // A failed sync should not hold off the next foreground retry.
    if (status && status.state === 'failed') lastSyncRef.current = 0;
  }, [uid, enabled]);

  // Read this account's choice once auth has settled.
  useEffect(() => {
    if (authLoading) return;
    hydrateLeaveBy(AsyncStorage, uid);
  }, [authLoading, uid]);

  // Account, switch or address changed. Not while the saved profile is still
  // loading or failed to load: the address isn't known then, and "no address"
  // would cancel every reminder on an offline launch.
  const profileReady = profileStatus === 'ready';
  useEffect(() => {
    if (authLoading || !hydrated || !profileReady) return;
    sync();
  }, [authLoading, hydrated, profileReady, sync, homeKey]);

  // The schedule changed.
  useEffect(() => {
    if (!enabled) return undefined;
    let timer = null;
    const stop = subscribeScheduleChanges(() => {
      clearTimeout(timer);
      timer = setTimeout(sync, SCHEDULE_SETTLE_MS);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, [enabled, sync]);

  // Back in the foreground.
  useEffect(() => {
    if (!enabled) return undefined;
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active' && Date.now() - lastSyncRef.current > FOREGROUND_RESYNC_MS) sync();
    });
    return () => sub.remove();
  }, [enabled, sync]);

  return null;
}
