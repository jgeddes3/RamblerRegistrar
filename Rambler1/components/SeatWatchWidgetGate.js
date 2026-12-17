// SeatWatchWidgetGate — renders nothing; keeps the Android seat-watch
// widget's list in step with the account from inside the app.
//
// It syncs when who is signed in changes (signing out clears the list), when
// a watch is added or removed (firestore-data says so), and when the app
// comes back to the foreground. With the app closed the widget refreshes
// itself (seat-watch-android.js).
//
// Android only. Elsewhere, and in a build without the widget library, this
// does nothing: loading the widget code would throw there.
import { useCallback, useEffect, useRef } from 'react';
import { AppState, Platform } from 'react-native';
import { useAppContext } from '../AppContext';
import { fetchWatches, getSectionsByClassNumbers, subscribeWatchChanges } from '../firestore-data';
import { getRegistrationTerm } from '../term';
import { loadSeatWatch } from '../seat-watch-loader';

const API = { fetchWatches, getSectionsByClassNumbers };

export const FOREGROUND_RESYNC_MS = 5 * 60 * 1000;
export const WATCH_SETTLE_MS = 1500; // several quick changes make one sync

let _android; // undefined = not looked up yet, null = not in this build
function android() {
  if (_android === undefined) {
    try {
      const mod = Platform.OS === 'android' ? require('../seat-watch-android') : null;
      _android = mod && typeof mod.syncSeatWatch === 'function' ? mod : null;
    } catch (e) {
      _android = null; // Expo Go, or a build made before the widget library
    }
  }
  return _android;
}

export default function SeatWatchWidgetGate() {
  const { user, authLoading } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const supported = !!android();
  const lastSyncRef = useRef(0);

  const sync = useCallback(async () => {
    const mod = android();
    if (!mod) return;
    lastSyncRef.current = Date.now();
    const result = await mod.syncSeatWatch({
      uid,
      load: () => loadSeatWatch({ uid, api: API, fallbackTermCode: getRegistrationTerm().code }),
    });
    if (result === 'failed') lastSyncRef.current = 0; // do not hold off the next try
  }, [uid]);

  // Account changed.
  useEffect(() => {
    if (!supported || authLoading) return;
    sync();
  }, [supported, authLoading, sync]);

  // A watch was added or removed.
  useEffect(() => {
    if (!supported || !uid) return undefined;
    let timer = null;
    const stop = subscribeWatchChanges(() => {
      clearTimeout(timer);
      timer = setTimeout(sync, WATCH_SETTLE_MS);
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

export function __resetSeatWatchWidgetGateForTests() {
  _android = undefined;
}
