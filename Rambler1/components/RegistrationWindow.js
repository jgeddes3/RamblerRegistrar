// RegistrationWindow — "My registration opens" in Profile.
//
// RegistrationWindowBlock is the row in the profile list: the time the app is
// planning against, where it came from, and the way to correct it.
// RegistrationWindowPanel is the full-screen picker behind "Set my time".
//
// The app starts from an estimate (class year + Loyola's posted schedule) and
// the student replaces it with the real time once LOCUS shows it. Fill
// warnings everywhere else compare courses against this one time.

import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, ScrollView, StyleSheet, Platform, StatusBar } from 'react-native';
import { useAppContext } from '../AppContext';
import showAlert from '../alert';
import { saveWindow, clearSavedWindow, useRegistrationWindow } from '../registration-window-store';
import {
  formatWindow,
  windowNotes,
  windowDayOptions,
  WINDOW_TIME_OPTIONS,
  registrationTermLabel,
} from '../registration-window';
import { STONE, INK, HAIRLINE, SURFACE, PARCHMENT, FONT, FONT_SEMI, MAROON, MAROON_WASH } from '../theme';
import { slopTo } from './ui/hitSlop';

const STATUSBAR_HEIGHT = Platform.OS === 'ios' ? 50 : StatusBar.currentHeight || 24;

const LOCUS_HINT =
  'LOCUS shows your exact time under Manage Classes, Enrollment Dates, about two weeks before registration.';

const sameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

export function RegistrationWindowBlock({ onEdit }) {
  const { window, termCode, isYours } = useRegistrationWindow();
  const term = registrationTermLabel(termCode);
  const notes = windowNotes(window);

  return (
    <View style={s.block}>
      <Text accessibilityRole="header" style={s.title}>My registration opens</Text>
      {window ? (
        <Text style={s.value}>{formatWindow(window.opensAt)}</Text>
      ) : (
        <Text style={s.valueEmpty}>Not set for {term}</Text>
      )}
      {notes.map((line) => (
        <Text key={line} style={s.hint}>{line}</Text>
      ))}
      {!isYours ? <Text style={s.hint}>{LOCUS_HINT}</Text> : null}
      <View style={s.actions}>
        <TouchableOpacity
          onPress={onEdit}
          accessibilityRole="button"
          hitSlop={slopTo(120, 20)}
          style={s.action}
        >
          <Text style={s.actionText}>{isYours ? 'Change my time' : 'Set my time'}</Text>
        </TouchableOpacity>
        {isYours ? (
          <TouchableOpacity
            onPress={() => { clearSavedWindow(); }}
            accessibilityRole="button"
            hitSlop={slopTo(120, 20)}
            style={s.action}
          >
            <Text style={s.actionText}>Use the estimate</Text>
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

export function RegistrationWindowPanel({ visible, onBack }) {
  const { user } = useAppContext();
  const { window, termCode } = useRegistrationWindow();
  const term = registrationTermLabel(termCode);
  const days = useMemo(() => windowDayOptions(termCode), [termCode]);

  const [dayIndex, setDayIndex] = useState(-1);
  const [timeIndex, setTimeIndex] = useState(-1);
  const [saving, setSaving] = useState(false);

  // Start on the time the app is already using, when it is one of the options.
  useEffect(() => {
    if (!visible) return;
    const opensAt = window ? window.opensAt : null;
    setDayIndex(opensAt ? days.findIndex((d) => sameDay(d.date, opensAt)) : -1);
    setTimeIndex(
      opensAt
        ? WINDOW_TIME_OPTIONS.findIndex(
            (t) => t.hour === opensAt.getHours() && t.minute === opensAt.getMinutes()
          )
        : -1
    );
    // Only when the panel opens: later edits belong to the student.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const ready = dayIndex >= 0 && timeIndex >= 0;

  const handleSave = async () => {
    if (!ready || saving || !user) return;
    const day = days[dayIndex].date;
    const time = WINDOW_TIME_OPTIONS[timeIndex];
    const opensAt = new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.hour, time.minute);
    setSaving(true);
    const stored = await saveWindow({ uid: user.uid, termCode, opensAt });
    setSaving(false);
    if (!stored) {
      showAlert(
        "Couldn't save your time",
        'It will be used until you close the app. Set it again later to keep it.'
      );
    }
    onBack();
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onBack}>
      <View accessibilityViewIsModal style={s.overlay}>
        <View style={s.panel}>
          <View style={s.headerRow}>
            <TouchableOpacity onPress={onBack} hitSlop={slopTo(40, 20)} accessibilityRole="button">
              <Text style={s.backText}>Back</Text>
            </TouchableOpacity>
            <Text accessibilityRole="header" style={s.headerTitle}>My registration opens</Text>
            <View style={s.headerSpacer} />
          </View>
          <ScrollView contentContainerStyle={s.panelContent}>
            <Text style={s.lead}>
              {term} registration. Copy the date and time from LOCUS: Manage Classes, then Enrollment Dates.
            </Text>

            <Text accessibilityRole="header" style={s.groupLabel}>Day</Text>
            <View accessibilityRole="radiogroup">
              {days.map((d, i) => {
                const selected = i === dayIndex;
                return (
                  <TouchableOpacity
                    key={d.label}
                    style={[s.dayRow, selected && s.optionSelected]}
                    onPress={() => setDayIndex(i)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[s.dayText, selected && s.optionTextSelected]}>{d.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text accessibilityRole="header" style={s.groupLabel}>Time</Text>
            <View style={s.timeGrid} accessibilityRole="radiogroup">
              {WINDOW_TIME_OPTIONS.map((t, i) => {
                const selected = i === timeIndex;
                return (
                  <TouchableOpacity
                    key={t.label}
                    style={[s.timeChip, selected && s.optionSelected]}
                    onPress={() => setTimeIndex(i)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                  >
                    <Text style={[s.timeText, selected && s.optionTextSelected]}>{t.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <TouchableOpacity
              style={[s.saveButton, (!ready || saving) && s.saveButtonDisabled]}
              onPress={handleSave}
              disabled={!ready || saving}
              accessibilityRole="button"
              accessibilityState={{ disabled: !ready || saving }}
            >
              <Text style={[s.saveText, !ready && s.saveTextDisabled]}>
                {ready
                  ? `Save ${days[dayIndex].label} at ${WINDOW_TIME_OPTIONS[timeIndex].label}`
                  : 'Pick a day and a time'}
              </Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
  // ---- profile row (matches ProfileScreen's priority section) ----
  block: { width: '100%', marginBottom: 16 },
  title: { fontFamily: FONT_SEMI, fontSize: 20, color: MAROON, marginBottom: 6 },
  value: { fontFamily: FONT, fontSize: 20, color: INK, marginBottom: 2 },
  valueEmpty: { fontFamily: FONT, fontSize: 18, color: STONE, marginBottom: 2 },
  hint: { fontSize: 12, color: STONE, marginTop: 2, paddingRight: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  action: { marginRight: 24, paddingVertical: 4 },
  actionText: { fontFamily: FONT_SEMI, fontSize: 16, color: MAROON },

  // ---- picker panel (matches ProfileScreen's full-screen panels) ----
  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  panel: { flex: 1, backgroundColor: SURFACE, paddingTop: STATUSBAR_HEIGHT },
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: HAIRLINE,
  },
  backText: { fontFamily: FONT_SEMI, fontSize: 18, color: MAROON },
  headerTitle: { fontFamily: FONT_SEMI, fontSize: 20, color: INK },
  headerSpacer: { width: 40 },
  panelContent: { paddingHorizontal: 20, paddingTop: 16, paddingBottom: 48 },
  lead: { fontFamily: FONT, fontSize: 17, color: INK, lineHeight: 23 },
  groupLabel: { fontFamily: FONT_SEMI, fontSize: 18, color: MAROON, marginTop: 22, marginBottom: 8 },
  dayRow: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 14,
    backgroundColor: PARCHMENT,
    borderRadius: 8,
    marginBottom: 6,
  },
  dayText: { fontSize: 16, color: INK },
  timeGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -4 },
  timeChip: {
    minHeight: 44,
    minWidth: 92,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 10,
    margin: 4,
    backgroundColor: PARCHMENT,
    borderRadius: 8,
  },
  timeText: { fontSize: 15, color: INK },
  optionSelected: { backgroundColor: MAROON },
  optionTextSelected: { color: SURFACE, fontWeight: '600' },
  saveButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: MAROON,
    borderRadius: 8,
    marginTop: 28,
    paddingHorizontal: 16,
  },
  saveButtonDisabled: { backgroundColor: MAROON_WASH, borderWidth: 1, borderColor: HAIRLINE },
  saveText: { fontFamily: FONT_SEMI, fontSize: 18, color: SURFACE },
  saveTextDisabled: { color: STONE },
});
