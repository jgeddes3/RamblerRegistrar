// WindowRisk — how a class's fill history compares with the student's own
// registration window, in the three places it is shown:
//   WindowRiskBanner  the course pop-up: level, the fact behind it, and a slot
//                     for "See backups"
//   WindowRiskChip    one class in a list (Schedule, Planning, generator)
//   WindowRiskLine    a whole schedule in one line ("2 of 5 classes may be
//                     full by your window")
//
// Tone follows the app's status colours: red for likely full, amber for
// tight, green for likely open. The flash icon is the app's existing mark for
// fill speed (Search, Fills Fast), kept so the same idea looks the same.

import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { FONT, FONT_SEMI, OK, WARN, DANGER } from '../theme';

const TONE = { full: DANGER, tight: WARN, open: OK };
const ICON = { full: 'flash', tight: 'flash', open: 'checkmark-circle-outline' };

const HEADLINE = {
  full: (term) => `Likely full by your ${term} window`,
  tight: (term) => `Tight for your ${term} window`,
  open: (term) => `Likely open at your ${term} window`,
};

export function WindowRiskBanner({ risk, termLabel, children }) {
  if (!risk) return null;
  const tone = TONE[risk.level];
  return (
    <View style={[s.banner, { backgroundColor: tone.bg }]}>
      <View style={s.bannerHead}>
        <Ionicons name={ICON[risk.level]} size={15} color={tone.fg} />
        <Text accessibilityRole="header" style={[s.bannerTitle, { color: tone.fg }]}>
          {HEADLINE[risk.level](termLabel)}
        </Text>
      </View>
      <Text style={[s.bannerText, { color: tone.fg }]}>{risk.text}</Text>
      {children}
    </View>
  );
}

export function WindowRiskChip({ risk, style }) {
  if (!risk) return null;
  const tone = TONE[risk.level];
  return (
    <View
      style={[s.chip, { backgroundColor: tone.bg }, style]}
      accessible
      accessibilityLabel={`${risk.label} by your registration window`}
    >
      <Ionicons name={ICON[risk.level]} size={11} color={tone.fg} />
      <Text style={[s.chipText, { color: tone.fg }]}>{risk.label}</Text>
    </View>
  );
}

// `level` colours the line by the worst class in the schedule.
export function WindowRiskLine({ line, level = 'tight', onPress, actionLabel }) {
  if (!line) return null;
  const tone = TONE[level] || WARN;
  const body = (
    <View style={[s.line, { backgroundColor: tone.bg }]}>
      <Ionicons name="flash" size={14} color={tone.fg} />
      <Text style={[s.lineText, { color: tone.fg }]}>{line}</Text>
      {onPress && actionLabel ? (
        <Text style={[s.lineAction, { color: tone.fg }]}>{actionLabel}</Text>
      ) : null}
    </View>
  );
  if (!onPress) return body;
  return (
    <TouchableOpacity
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={actionLabel ? `${line}. ${actionLabel}` : line}
    >
      {body}
    </TouchableOpacity>
  );
}

const s = StyleSheet.create({
  banner: {
    borderRadius: 10,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 10,
  },
  bannerHead: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  bannerTitle: { flex: 1, fontFamily: FONT_SEMI, fontSize: 17, lineHeight: 21 },
  bannerText: { fontFamily: FONT, fontSize: 15, lineHeight: 20, marginTop: 4 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    alignSelf: 'flex-start',
    borderRadius: 6,
    paddingVertical: 3,
    paddingHorizontal: 7,
  },
  chipText: { fontSize: 12, fontWeight: '600' },
  line: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
  },
  lineText: { flex: 1, fontFamily: FONT_SEMI, fontSize: 16, lineHeight: 20 },
  lineAction: { fontSize: 13, fontWeight: '600', textDecorationLine: 'underline' },
});
