// SeatAlertsPauseGate — the in-app half of pausing seat alerts
// (seat-alerts-pause.js).
//
//  - Applies what the Android Quick Settings tile asked for: a tap on the
//    tile opens the app with an address, and this turns it into the pause or
//    the resume, then says what happened.
//  - Keeps the tile showing the truth: paused or on, and how many classes
//    are being watched.
//  - While alerts are paused, shows a notice under the top bar on every tab
//    with the way back. A pause that nothing on screen mentions is a missed
//    seat waiting to happen.
//
// Mounted inside the tabs, so it only exists for a signed-in student.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AppState, Linking, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useAppContext } from '../AppContext';
import { saveUserProfile, fetchWatches, subscribeWatchChanges } from '../firestore-data';
import { registerAndSaveToken } from '../push';
import {
  parseSeatAlertsLink, useSeatAlertsPause, hydrateSeatAlertsPause, setSeatAlertsPaused, syncSeatAlertsTile,
} from '../seat-alerts-pause';
import { useToast } from './ui/Toast';
import { FONT, FONT_MED, WARN } from '../theme';

const API = { saveUserProfile, registerAndSaveToken };

// What to say after a change, by setSeatAlertsPaused's result.
export const PAUSE_MESSAGES = {
  paused: 'Seat alerts are paused. A seat that opens while they are paused will not be announced.',
  resumed: 'Seat alerts are back on.',
  'no-token': 'Seat alerts are on, but this phone could not be registered. Check that notifications are allowed for Rambler Registrar.',
  failed: "Couldn't change seat alerts. Check your connection and try again.",
};

// The address that launched the app stays readable for the life of the
// process; act on it once, not on every sign-out and back in.
let launchHandled = false;

export default function SeatAlertsPauseGate() {
  const { user } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const pause = useSeatAlertsPause();
  const paused = pause.uid === uid && pause.paused;
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [watching, setWatching] = useState(0);
  const uidRef = useRef(uid);
  uidRef.current = uid;

  const apply = useCallback(async (wantPaused) => {
    const who = uidRef.current;
    if (!who) return;
    setBusy(true);
    const result = await setSeatAlertsPaused({ uid: who, paused: wantPaused, api: API, storage: AsyncStorage });
    setBusy(false);
    toast.show({ message: PAUSE_MESSAGES[result] || PAUSE_MESSAGES.failed });
  }, [toast]);
  // The link listener below is set up once; it reaches the current `apply`
  // through this, so a re-render cannot drop a request that is in flight.
  const applyRef = useRef(apply);
  applyRef.current = apply;

  // This account's saved choice.
  useEffect(() => {
    hydrateSeatAlertsPause(AsyncStorage, uid);
  }, [uid]);

  // What the tile asked for.
  useEffect(() => {
    let active = true;
    const open = (url) => {
      const link = parseSeatAlertsLink(url);
      if (!link || link.pause === null) return; // not ours, or just "open the app"
      // Wait for the saved choice, so asking for what is already so says nothing.
      hydrateSeatAlertsPause(AsyncStorage, uidRef.current).then((isPaused) => {
        if (active && isPaused !== link.pause) applyRef.current(link.pause);
      });
    };
    if (!launchHandled) {
      launchHandled = true;
      Promise.resolve()
        .then(() => Linking.getInitialURL())
        .then((url) => { if (active && url) open(url); })
        .catch(() => {});
    }
    const sub = Linking.addEventListener('url', (event) => open(event && event.url));
    return () => {
      active = false;
      sub.remove();
    };
  }, []);

  // How many classes are watched, for the tile: on arrival, on return, and
  // whenever a watch is added or removed.
  useEffect(() => {
    if (!uid) return undefined;
    let active = true;
    const count = () => {
      fetchWatches(uid) // [] on failure
        .then((rows) => { if (active) setWatching((rows || []).length); })
        .catch(() => {});
    };
    count();
    const sub = AppState.addEventListener('change', (next) => { if (next === 'active') count(); });
    const stop = subscribeWatchChanges(count);
    return () => {
      active = false;
      sub.remove();
      stop();
    };
  }, [uid]);

  // Keep the tile showing the truth.
  const hydrated = pause.uid === uid;
  useEffect(() => {
    if (!hydrated) return;
    syncSeatAlertsTile({ signedIn: !!uid, paused, watching });
  }, [hydrated, uid, paused, watching]);

  if (!paused) return null;
  return (
    <View style={s.banner} accessibilityLiveRegion="polite">
      <Ionicons name="notifications-off" size={18} color={WARN.fg} style={s.icon} />
      <View style={s.text}>
        <Text accessibilityRole="header" style={s.title}>Seat alerts are paused</Text>
        <Text style={s.body}>A seat that opens now will not be announced.</Text>
        <TouchableOpacity
          style={s.link}
          onPress={() => apply(false)}
          disabled={busy}
          accessibilityRole="button"
          accessibilityState={{ disabled: busy }}
        >
          <Text style={s.linkText}>Turn alerts back on</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

export function __resetSeatAlertsPauseGateForTests() {
  launchHandled = false;
}

// The same shape as SeatAlertBanner, in the warning tone.
const s = StyleSheet.create({
  banner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    backgroundColor: WARN.bg, borderRadius: 8,
    paddingVertical: 10, paddingHorizontal: 14, marginHorizontal: 16, marginTop: 10,
  },
  icon: { marginTop: 2 },
  text: { flex: 1 },
  title: { fontFamily: FONT_MED, fontSize: 17, color: WARN.fg },
  body: { fontFamily: FONT, fontSize: 15, color: WARN.fg, marginTop: 2, lineHeight: 20 },
  link: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start' },
  linkText: { fontSize: 15, fontWeight: '600', color: WARN.fg, textDecorationLine: 'underline' },
});
