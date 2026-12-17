// StudentKindBlock: Profile's "Which classes I can take".
//
// LOCUS lists sections an ordinary Chicago undergraduate cannot register for:
// the Rome Center's, and the adult program's evening online sections. The app
// hides those by default. Here a student says which kind they are, so the
// right sections show for them (student-kind.js, section-place.js).
import React from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Tappable from './ui/Tappable';
import { useAppContext } from '../AppContext';
import { useRegistrationTerm } from '../term';
import { KIND_CHOICES, saveStudentKind, useStudentKind } from '../student-kind';
import { FONT, FONT_SEMI, MAROON, STONE, INK, HAIRLINE } from '../theme';
import { romeDatesText } from '../rome-center';

/** The label and one-line explanation of each choice. PURE. */
export function kindChoice(kind, termLabel, termCode) {
  if (kind === 'rome') {
    const dates = romeDatesText(termCode);
    return {
      label: `Rome Center, ${termLabel}`,
      hint: `Only John Felice Rome Center classes show for ${termLabel}. Loyola does not let a Rome student take Chicago sections in the same term.` +
        (dates ? ` Classes run ${dates}, Monday to Thursday, in Rome time.` : ''),
    };
  }
  if (kind === 'adult') {
    return {
      label: 'Adult program',
      hint: 'School of Continuing and Professional Studies. Adds its evening online sections.',
    };
  }
  return {
    label: 'Chicago undergraduate',
    hint: 'Lake Shore, Water Tower and online classes.',
  };
}

export default function StudentKindBlock() {
  const { user } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const term = useRegistrationTerm();
  const kind = useStudentKind(term.code);
  if (!uid) return null;

  const choose = (next) => {
    if (next === kind) return;
    saveStudentKind({ uid, kind: next, termCode: term.code });
  };

  return (
    <View style={s.block}>
      <Text accessibilityRole="header" style={s.title}>Which classes I can take</Text>
      <View accessibilityRole="radiogroup">
        {KIND_CHOICES.map((k) => {
          const { label, hint } = kindChoice(k, term.label, term.code);
          const on = k === kind;
          return (
            <Tappable
              key={k}
              role="radio"
              checked={on}
              onPress={() => choose(k)}
              accessibilityLabel={`${label}. ${hint}`}
              style={s.row}
            >
              <Ionicons
                name={on ? 'radio-button-on' : 'radio-button-off'}
                size={22}
                color={on ? MAROON : STONE}
                style={s.mark}
              />
              <View style={s.text}>
                <Text style={[s.label, on && s.labelOn]}>{label}</Text>
                <Text style={s.hint}>{hint}</Text>
              </View>
            </Tappable>
          );
        })}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  block: { width: '100%', marginBottom: 16 },
  title: { fontFamily: FONT_SEMI, fontSize: 20, color: MAROON, marginBottom: 4 },
  row: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    minHeight: 44,
    paddingVertical: 8,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderBottomColor: HAIRLINE,
  },
  mark: { marginRight: 10, marginTop: 1 },
  text: { flex: 1 },
  label: { fontFamily: FONT, fontSize: 18, color: INK },
  labelOn: { fontFamily: FONT_SEMI },
  hint: { fontSize: 12, color: STONE, marginTop: 2, lineHeight: 17 },
});
