// DeviceScheduleGate — renders nothing; keeps what THIS PHONE holds about the
// schedule in step with the account:
//   - the leave-by reminders it has scheduled (leave-by-reminders.js), and
//   - the snapshot its Home Screen widget draws from (widget-bridge.js).
// Both are built from the same thing, the schedule for the term in session,
// so one sync reads it once and feeds both.
//
// It syncs when any of what they are built from changes:
//   - who is signed in (signing out cancels the reminders and clears the
//     snapshot),
//   - the reminders switch in Profile,
//   - the home address,
//   - the schedule (firestore-data tells it after every schedule write),
//   - real walking times arriving from Apple Maps (walk-times.js),
//   - and when the app comes back to the foreground, at most every few hours:
//     reminders are only set a few weeks ahead, so they need topping up, and
//     a section's time can change in LOCUS.
//
// With reminders off and no widget in the build (web, Expo Go) a sync reads
// nothing: it only makes sure no reminders are left scheduled.
import { useCallback, useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppContext } from '../AppContext';
import {
  fetchSchedule, getSectionsByClassNumbers, fetchBuildings, subscribeScheduleChanges,
} from '../firestore-data';
import { useLeaveBy, hydrateLeaveBy, refreshLeaveByReminders } from '../leave-by-reminders';
import { loadInSessionSchedule, once } from '../in-session-schedule';
import { refreshWidgetSnapshot, widgetSupported } from '../widget-bridge';
import { ensureWalkTimes, walkPairsFor, subscribeWalkTimes } from '../walk-times';
import { useTestTools } from '../test-tools';

const API = { fetchSchedule, getSectionsByClassNumbers, fetchBuildings };

export const FOREGROUND_RESYNC_MS = 6 * 60 * 60 * 1000;
export const SCHEDULE_SETTLE_MS = 1500; // several quick edits make one sync
// How long a sync waits for Apple Maps' walking times before going ahead
// with estimates. Answers that arrive later trigger another sync.
export const WALK_TIMES_WAIT_MS = 6000;

const settleWithin = (promise, ms) =>
  Promise.race([promise, new Promise((resolve) => setTimeout(resolve, ms))]).catch(() => {});

export default function DeviceScheduleGate() {
  const { user, authLoading, userLocations, profileStatus } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const leaveBy = useLeaveBy();
  // The stored choice is read per account; until it has been, `enabled`
  // still belongs to whoever was signed in before.
  const enabled = leaveBy.uid === uid && leaveBy.enabled;
  const hydrated = leaveBy.uid === uid;
  // Whether anything here follows the schedule at all.
  const follows = !!uid && (enabled || widgetSupported());

  const home = (userLocations || []).find((l) => l.is_primary) || null;
  const homeKey = home ? `${home.latitude},${home.longitude}` : '';
  const homeRef = useRef(home);
  homeRef.current = home;

  const lastSyncRef = useRef(0);
  const syncingRef = useRef(false);
  const sync = useCallback(async () => {
    lastSyncRef.current = Date.now();
    syncingRef.current = true;
    try {
      // One read, shared; never started if neither side asks for it. Once
      // the schedule is in, its walks are looked up in Apple Maps (iPhone
      // only) so the reminders and the widget are built on real times.
      const load = once(async () => {
        const loaded = await loadInSessionSchedule({ uid, api: API });
        if (loaded && loaded.state === 'ok' && loaded.sections.length > 0) {
          const pairs = walkPairsFor({
            sections: loaded.sections, buildings: loaded.buildings, home: homeRef.current,
          });
          await settleWithin(ensureWalkTimes(pairs, { storage: AsyncStorage }), WALK_TIMES_WAIT_MS);
        }
        return loaded;
      });
      const [reminders, widget] = await Promise.all([
        refreshLeaveByReminders({ uid, enabled, home: homeRef.current, load }),
        refreshWidgetSnapshot({ uid, home: homeRef.current, load }),
      ]);
      // A failed sync should not hold off the next foreground retry.
      if ((reminders && reminders.state === 'failed') || widget === 'failed') lastSyncRef.current = 0;
    } finally {
      syncingRef.current = false;
    }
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
  // A tester choosing a term to pretend is in session resyncs too
  // (test-tools.js; never changes in the store app).
  const testTerm = useTestTools().termCode;
  useEffect(() => {
    if (authLoading || !hydrated || !profileReady) return;
    sync();
  }, [authLoading, hydrated, profileReady, sync, homeKey, testTerm]);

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

  // Walking times arrived after a sync had already gone ahead without them
  // (or from another screen): build the reminders and the widget again.
  // Ones that arrive during a sync are already part of it.
  useEffect(() => {
    if (!follows) return undefined;
    let timer = null;
    const stop = subscribeWalkTimes(() => {
      if (syncingRef.current) return;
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
