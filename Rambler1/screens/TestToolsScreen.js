// screens/TestToolsScreen.js — the tester's switches (More > Test tools).
//
// Only reachable in a test build: the More row and this screen's route exist
// only when test-tools.js says so. See that file for what each switch does
// and, as importantly, what it leaves alone.
import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import * as Notifications from 'expo-notifications';
import { useAppContext } from '../AppContext';
import { fetchSchedule, getSectionsByClassNumbers } from '../firestore-data';
import { getRegistrationTerm, inSessionTermFor } from '../term';
import { ensureNotificationPermission } from '../leave-by-reminders';
import {
  useTestTools, setPretendTerm, setPretendWindowIn, clearTestTools, pretendTermChoices, testSeatAlertContent,
} from '../test-tools';
import Tappable from '../components/ui/Tappable';
import { FONT, FONT_SEMI, MAROON, INK, STONE, PARCHMENT, SURFACE, HAIRLINE, MAROON_WASH } from '../theme';

// The countdown starts 2 hours before the window. "2 hours 3 minutes" makes
// it start by itself 3 minutes from now, which is the case worth watching.
const WINDOW_CHOICES = [
  { minutes: 123, label: 'In 2 hours 3 minutes', hint: 'The countdown should appear by itself in about 3 minutes (iOS 26).' },
  { minutes: 10, label: 'In 10 minutes', hint: 'The countdown starts straight away, then reads "Open now" in 10 minutes.' },
  { minutes: 26 * 60, label: 'Tomorrow', hint: 'The widget counts days; the last-day clock starts in about 2 hours.' },
];

const clock = (ms) => {
  const d = new Date(ms);
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

const Choice = ({ label, selected, onPress }) => (
  <Tappable role="radio" checked={selected} style={[s.choice, selected && s.choiceOn]} onPress={onPress}>
    <Text style={[s.choiceText, selected && s.choiceTextOn]}>{label}</Text>
  </Tappable>
);

export default function TestToolsScreen() {
  const { user } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const tools = useTestTools();
  const [alertNote, setAlertNote] = useState('');
  const [windowHint, setWindowHint] = useState('');
  const terms = pretendTermChoices();

  const sendSeatAlert = async () => {
    setAlertNote('');
    if (Platform.OS === 'web') { setAlertNote('Notifications are not available in the web app.'); return; }
    if (!uid) { setAlertNote('Sign in first.'); return; }
    if (!(await ensureNotificationPermission())) {
      setAlertNote('Notifications are turned off for Rambler Registrar in Settings.');
      return;
    }
    // A class from the schedule being registered for, else the term in session.
    const candidates = [getRegistrationTerm(), inSessionTermFor()].filter(Boolean);
    let found = null;
    for (const term of candidates) {
      try {
        const saved = await fetchSchedule(uid, term.code);
        const ids = (saved && saved.section_ids) || [];
        const rows = ids.length ? await getSectionsByClassNumbers(term.code, ids) : [];
        if (rows && rows.length) { found = { section: rows[0], termCode: term.code }; break; }
      } catch (e) {
        // try the next term
      }
    }
    if (!found) { setAlertNote('Add a class to your schedule first: the alert is about one of your classes.'); return; }
    try {
      await Notifications.scheduleNotificationAsync({
        content: testSeatAlertContent(found.section, found.termCode),
        trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: 5 },
      });
      setAlertNote('Sent. It arrives in 5 seconds: lock the phone or go to the Home Screen to see it as an alert.');
    } catch (e) {
      setAlertNote('The phone refused the notification.');
    }
  };

  return (
    <ScrollView style={s.page} contentContainerStyle={s.content}>
      <Text style={s.intro}>
        For testing only. These change what this phone's widgets, reminders, countdown and Siri
        are told. Home, Profile and the fill warnings keep the real date. This screen is not in
        the app people download.
      </Text>

      <Text accessibilityRole="header" style={s.heading}>Term in session</Text>
      <Text style={s.help}>Treat a term as running now, so the Next Class widget and Siri have classes to show.</Text>
      <View style={s.choices} accessibilityRole="radiogroup">
        <Choice label="The real date" selected={!tools.termCode} onPress={() => setPretendTerm(null, AsyncStorage)} />
        {terms.map((t) => (
          <Choice
            key={t.code}
            label={t.label}
            selected={tools.termCode === t.code}
            onPress={() => setPretendTerm(t.code, AsyncStorage)}
          />
        ))}
      </View>

      <Text accessibilityRole="header" style={s.heading}>Registration opens</Text>
      <Text style={s.help}>Pretend your window opens soon, to see the Registration widget and the Lock Screen countdown.</Text>
      <View style={s.choices} accessibilityRole="radiogroup">
        <Choice
          label="The real time"
          selected={!tools.windowAt}
          onPress={() => { setPretendWindowIn(null, AsyncStorage); setWindowHint(''); }}
        />
        {WINDOW_CHOICES.map((c) => (
          <Choice
            key={c.minutes}
            label={c.label}
            selected={false}
            onPress={() => { setPretendWindowIn(c.minutes, AsyncStorage); setWindowHint(c.hint); }}
          />
        ))}
      </View>
      {tools.windowAt ? (
        <Text style={s.status} accessibilityLiveRegion="polite">
          Pretending the window opens at {clock(tools.windowAt)}. {windowHint}
        </Text>
      ) : null}

      <Text accessibilityRole="header" style={s.heading}>Seat alert</Text>
      <Text style={s.help}>Send this phone the alert a real open seat would, for a class on your schedule, with its two buttons.</Text>
      <Tappable style={s.button} onPress={sendSeatAlert} accessibilityLabel="Send a test seat alert in 5 seconds">
        <Text style={s.buttonText}>Send a test seat alert</Text>
      </Tappable>
      {alertNote ? <Text style={s.status} accessibilityLiveRegion="polite">{alertNote}</Text> : null}

      <Tappable style={s.reset} onPress={() => { clearTestTools(AsyncStorage); setWindowHint(''); }} accessibilityLabel="Turn all test tools off">
        <Text style={s.resetText}>Turn everything off</Text>
      </Tappable>
    </ScrollView>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: PARCHMENT },
  content: { padding: 16, paddingBottom: 40 },
  intro: { fontSize: 14, color: STONE, lineHeight: 20 },
  heading: { fontFamily: FONT_SEMI, fontSize: 20, color: MAROON, marginTop: 22 },
  help: { fontSize: 13, color: STONE, marginTop: 2, lineHeight: 18 },
  choices: { marginTop: 10, gap: 8 },
  choice: {
    minHeight: 44, justifyContent: 'center', paddingHorizontal: 14,
    backgroundColor: SURFACE, borderWidth: 1, borderColor: HAIRLINE, borderRadius: 8,
  },
  choiceOn: { borderColor: MAROON, backgroundColor: MAROON_WASH },
  choiceText: { fontFamily: FONT, fontSize: 17, color: INK },
  choiceTextOn: { fontFamily: FONT_SEMI, color: MAROON },
  status: { fontSize: 13, color: INK, marginTop: 10, lineHeight: 18 },
  button: {
    marginTop: 10, minHeight: 44, alignItems: 'center', justifyContent: 'center',
    backgroundColor: MAROON, borderRadius: 8,
  },
  buttonText: { fontFamily: FONT_SEMI, fontSize: 17, color: SURFACE },
  reset: { marginTop: 28, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  resetText: { fontFamily: FONT_SEMI, fontSize: 16, color: MAROON },
});
