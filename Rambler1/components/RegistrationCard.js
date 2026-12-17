// RegistrationCard — Home, in the weeks before registration: when this
// student's window opens, and how many of the classes they are planning may
// be full by then.
//
// Shown from REGISTRATION_CARD_LEAD_DAYS before the window until it opens.
// Outside that stretch, or with no window to show, it renders nothing and
// reads nothing.
//
// "The classes they are planning" is the saved schedule for that term when
// it has classes, otherwise the term's entry in the multi-year plan.

import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import { useAppContext } from '../AppContext';
import { fetchSchedule, getSectionsByClassNumbers, fetchPlans } from '../firestore-data';
import { useRegistrationWindow } from '../registration-window-store';
import { formatWindow, registrationTermLabel } from '../registration-window';
import { normCode } from '../plan-utils';
import WindowRiskList from './WindowRiskList';
import BackupsPanel from './BackupsPanel';
import { registrationAlarm, setClockAlarm, clockAlarmSupported } from '../registration-alarm';
import { useToast } from './ui/Toast';
import { FONT, FONT_SEMI, INK, STONE, MAROON } from '../theme';

export const REGISTRATION_CARD_LEAD_DAYS = 30;

// What to say after asking the clock app for an alarm, by setClockAlarm's result.
export const ALARM_MESSAGES = {
  set: (time) => `Alarm set for ${time} in your clock app.`,
  'no-clock-app': () => 'No clock app on this phone takes alarms.',
  failed: () => "Couldn't set the alarm. Set one in your clock app instead.",
  unsupported: () => "Couldn't set the alarm. Set one in your clock app instead.",
};
const DAY_MS = 86400000;

/** "Today", "Tomorrow", or "In 12 days", by calendar day. */
export function daysUntilLine(opensAt, now = new Date()) {
  const startOf = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((startOf(opensAt) - startOf(now)) / DAY_MS);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}

export default function RegistrationCard({ eyebrowStyle, cardStyle }) {
  const { user } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const { window, termCode, isYours } = useRegistrationWindow();
  const [now] = useState(() => new Date());
  const [codes, setCodes] = useState(null); // null = not loaded yet
  const [backupCode, setBackupCode] = useState(null);
  const toast = useToast();

  const show =
    !!window && !window.hasOpened && window.opensAt - now <= REGISTRATION_CARD_LEAD_DAYS * DAY_MS;

  useFocusEffect(
    useCallback(() => {
      if (!show || !uid) return undefined;
      let active = true;
      (async () => {
        let next = [];
        try {
          const saved = await fetchSchedule(uid, termCode); // throws on a failed read
          const ids = saved ? saved.section_ids : [];
          const rows = ids.length ? await getSectionsByClassNumbers(termCode, ids) : [];
          next = rows.map((r) => normCode(`${r.subject || ''} ${r.catalog_number || ''}`)).filter(Boolean);
          if (next.length === 0) {
            const plans = await fetchPlans(uid); // {} on a failed read
            next = (plans[termCode] || []).map(normCode).filter(Boolean);
          }
        } catch (e) {
          next = []; // the date still shows; the class count just stays off
        }
        if (active) setCodes([...new Set(next)]);
      })();
      return () => { active = false; };
    }, [show, uid, termCode])
  );

  if (!show) return null;
  const term = registrationTermLabel(termCode);

  // Android, the last day before the window: a real alarm in the clock app,
  // ten minutes ahead. Worked out afresh each render, because it stops being
  // offered once that time has passed (registration-alarm.js says why).
  const alarm = clockAlarmSupported()
    ? registrationAlarm({ opensAt: window.opensAt, termLabel: term, now: new Date() })
    : null;
  const onSetAlarm = async () => {
    const result = await setClockAlarm(alarm);
    toast.show({ message: (ALARM_MESSAGES[result] || ALARM_MESSAGES.failed)(alarm.timeText) });
  };

  return (
    <>
      <Text accessibilityRole="header" style={eyebrowStyle}>Registration</Text>
      <View style={[cardStyle, s.card]}>
        <Text style={s.title}>{term} registration opens for you</Text>
        <Text style={s.when}>{formatWindow(window.opensAt)}</Text>
        <Text style={s.meta}>
          {daysUntilLine(window.opensAt, now)}
          {isYours ? '' : '. An estimate: enter your time from LOCUS in Profile.'}
        </Text>
        <WindowRiskList
          style={s.risk}
          codes={codes || []}
          forTerm={termCode}
          onOpenCourse={setBackupCode}
        />
        {codes && codes.length === 0 ? (
          <Text style={s.meta}>Nothing on your {term} schedule or plan yet.</Text>
        ) : null}
        {alarm ? (
          <TouchableOpacity style={s.alarm} onPress={onSetAlarm} accessibilityRole="button">
            <Text style={s.alarmText}>Set a phone alarm for {alarm.timeText}</Text>
          </TouchableOpacity>
        ) : null}
      </View>
      {backupCode ? (
        <BackupsPanel
          visible
          course={{ code: backupCode }}
          sections={null}
          term={{ code: termCode, label: term }}
          onClose={() => setBackupCode(null)}
        />
      ) : null}
    </>
  );
}

const s = StyleSheet.create({
  card: { paddingVertical: 12 },
  title: { fontFamily: FONT, fontSize: 16, color: STONE },
  when: { fontFamily: FONT_SEMI, fontSize: 22, color: INK, marginTop: 2 },
  meta: { fontSize: 13, color: STONE, marginTop: 4, lineHeight: 18 },
  risk: { marginTop: 10 },
  alarm: { minHeight: 44, justifyContent: 'center', alignSelf: 'flex-start', marginTop: 6 },
  alarmText: { fontSize: 15, fontWeight: '600', color: MAROON, textDecorationLine: 'underline' },
});
