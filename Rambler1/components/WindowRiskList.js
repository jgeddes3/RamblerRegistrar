// WindowRiskList — "2 of 5 classes may be full by your window", opening to the
// classes it is about. One component for every place a set of classes is
// shown together: the Schedule tab, a planned semester, the generator, Home.
//
// Renders nothing unless at least one class is likely full or tight, the
// student's window has not opened yet, and (when forTerm is given) the classes
// are for the term that window belongs to.
//
// onOpenCourse(code): when given, each class row is a button (labelled
// "Backups") that hands the course to the caller, which opens its pop-up or
// the backups panel.

import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useWindowRisks } from '../use-window-risk';
import { WindowRiskChip, WindowRiskLine } from './WindowRisk';
import { INK, HAIRLINE, FONT_SEMI, MAROON } from '../theme';

export default function WindowRiskList({ codes, forTerm, rows, onOpenCourse, style }) {
  const { line, summary, atRiskCodes, risks } = useWindowRisks(codes, { forTerm, rows });
  const [open, setOpen] = useState(false);
  if (!line) return null;

  return (
    <View style={style}>
      <WindowRiskLine
        line={line}
        level={summary.full > 0 ? 'full' : 'tight'}
        onPress={() => setOpen((v) => !v)}
        actionLabel={open ? 'Hide' : 'Show classes'}
      />
      {open
        ? atRiskCodes.map((code) => {
            const risk = risks.get(code);
            const body = (
              <>
                <Text style={s.code}>{code}</Text>
                <WindowRiskChip risk={risk} />
                {onOpenCourse ? <Text style={s.action}>Backups</Text> : null}
              </>
            );
            return onOpenCourse ? (
              <TouchableOpacity
                key={code}
                style={s.row}
                onPress={() => onOpenCourse(code)}
                accessibilityRole="button"
                accessibilityLabel={`${code}, ${risk.label}. Open for backups`}
              >
                {body}
              </TouchableOpacity>
            ) : (
              <View key={code} style={s.row}>{body}</View>
            );
          })
        : null}
    </View>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    paddingHorizontal: 12,
    borderBottomWidth: 1,
    borderBottomColor: HAIRLINE,
  },
  code: { fontFamily: FONT_SEMI, fontSize: 17, color: INK, minWidth: 90 },
  action: { marginLeft: 'auto', fontSize: 13, fontWeight: '600', color: MAROON },
});
