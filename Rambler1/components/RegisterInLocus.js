// RegisterInLocus — the Schedule tab's hand-off to LOCUS: a row under the
// schedule that opens the class numbers LOCUS asks for, with Copy and a link
// to LOCUS itself.
//
// The app plans; LOCUS enrols, and it enrols by class number. Until this,
// the numbers were in the app's data and nowhere on screen, so a student who
// had built a schedule here had to find every class again in LOCUS.
//
// One row on the screen (the schedule grid keeps its room); the list opens
// in a sheet. Renders nothing for an empty schedule.
//
// The order is locus-register.js's: most likely to be full by the student's
// registration time first, the same order as the registration widget. How
// fast each class fills is only asked for once the sheet is open: by then
// the risk line above the grid has already read it, so the sheet reads
// nothing again.
import React, { useMemo, useState } from 'react';
import {
  View, Text, Modal, ScrollView, Linking, StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import Tappable from './ui/Tappable';
import { useWindowRisks } from '../use-window-risk';
import { registerList, classNumbersText, registerListText } from '../locus-register';
import { copyText } from '../copy-text';
import { LOCUS_URL } from '../seat-alert';
import { normCode } from '../plan-utils';
import {
  FONT, FONT_MED, FONT_SEMI, MAROON, INK, STONE, HAIRLINE, SURFACE, OK, WARN,
} from '../theme';

const plural = (n) => `${n} class ${n === 1 ? 'number' : 'numbers'}`;

export default function RegisterInLocus({ sections, term, registering }) {
  const [open, setOpen] = useState(false);
  const count = useMemo(() => registerList(sections).length, [sections]);
  if (count === 0) return null;

  const title = registering ? 'Register in LOCUS' : 'Class numbers for LOCUS';
  const termLabel = (term && term.label) || '';

  return (
    <>
      <Tappable
        style={s.row}
        onPress={() => setOpen(true)}
        accessibilityLabel={`${title}: ${plural(count)} for ${termLabel}`}
      >
        <View style={s.rowText}>
          <Text style={s.rowTitle}>{title}</Text>
          <Text style={s.rowSub}>{plural(count)} for {termLabel}</Text>
        </View>
        <Ionicons name="chevron-forward" size={18} color={MAROON} />
      </Tappable>

      <Modal visible={open} animationType="slide" transparent onRequestClose={() => setOpen(false)}>
        {open ? (
          <Sheet sections={sections} term={term} title={title} onClose={() => setOpen(false)} />
        ) : null}
      </Modal>
    </>
  );
}

// The open sheet. Mounted only while it is showing.
function Sheet({ sections, term, title, onClose }) {
  const [said, setSaid] = useState(null); // { tone: 'ok' | 'warn', text }

  const codes = useMemo(
    () => (sections || []).map((s) => normCode(`${s.subject || ''} ${s.catalog_number || ''}`)).filter(Boolean),
    [sections]
  );
  const { risks } = useWindowRisks(codes, { forTerm: term && term.code });
  const list = useMemo(
    () => registerList(sections, (code) => {
      const risk = risks && risks.get ? risks.get(code) : null;
      return risk ? risk.level : null;
    }),
    [sections, risks]
  );

  const ordered = list.some((r) => r.risk === 'full' || r.risk === 'tight');
  const termLabel = (term && term.label) || '';

  const copy = async (text, what) => {
    const result = await copyText(text);
    if (result === 'copied') setSaid({ tone: 'ok', text: `Copied ${what}.` });
    else if (result === 'shared') setSaid({ tone: 'ok', text: `Shared ${what}.` });
    else setSaid({ tone: 'warn', text: 'That could not be copied. Press and hold a number to copy it.' });
  };

  const openLocus = () => {
    Linking.openURL(LOCUS_URL).catch(() => {
      setSaid({ tone: 'warn', text: 'LOCUS could not be opened. Go to locus.luc.edu in your browser.' });
    });
  };

  return (
    <View accessibilityViewIsModal style={s.overlay}>
      <View style={s.panel}>
        <View style={s.headerRow}>
          <Text accessibilityRole="header" style={s.heading}>{title}</Text>
          <Tappable onPress={onClose} style={s.closeBtn} accessibilityLabel="Close class numbers">
            <Text style={s.closeText}>Close</Text>
          </Tappable>
        </View>

        <ScrollView contentContainerStyle={s.body}>
          <Text style={s.lead}>
            LOCUS adds a class by its class number, not its course code. These are the
            class numbers on your {termLabel} schedule.
            {ordered
              ? ' They are in the order to enter them: the classes most likely to be full by your registration time come first.'
              : ''}
          </Text>

          {list.map((r) => (
            <View key={r.classNumber} style={s.item}>
              <View style={s.itemText}>
                <Text style={s.itemCode}>
                  {r.code}{r.section ? ` Section ${r.section}` : ''}
                </Text>
                {r.title ? <Text style={s.itemTitle} numberOfLines={1}>{r.title}</Text> : null}
              </View>
              <Text
                style={s.itemNumber}
                selectable
                accessibilityLabel={`Class number ${r.classNumber.split('').join(' ')}`}
              >
                {r.classNumber}
              </Text>
            </View>
          ))}

          {said ? (
            <Text
              style={[s.said, said.tone === 'warn' && s.saidWarn]}
              accessibilityLiveRegion="polite"
              accessibilityRole={said.tone === 'warn' ? 'alert' : undefined}
            >
              {said.text}
            </Text>
          ) : null}

          <Tappable
            style={s.btnPrimary}
            onPress={() => copy(classNumbersText(list), plural(list.length))}
            accessibilityLabel={`Copy ${plural(list.length)}`}
          >
            <Text style={s.btnPrimaryText}>Copy class numbers</Text>
          </Tappable>
          <Tappable
            role="link"
            style={s.btnSecondary}
            onPress={openLocus}
            accessibilityLabel="Open LOCUS in your browser"
          >
            <Text style={s.btnSecondaryText}>Open LOCUS</Text>
            <Ionicons name="open-outline" size={18} color={MAROON} />
          </Tappable>
          <Text style={s.fine}>Opens locus.luc.edu in your browser. Registering happens there, not in this app.</Text>
          <Tappable
            style={s.btnText}
            onPress={() => copy(registerListText(list, termLabel), 'the list with course names')}
            accessibilityLabel="Copy the list with course names"
          >
            <Text style={s.btnTextLabel}>Copy the list with course names</Text>
          </Tappable>
        </ScrollView>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52,
    paddingHorizontal: 16, paddingVertical: 8,
    borderTopWidth: 1, borderTopColor: HAIRLINE, backgroundColor: SURFACE,
  },
  rowText: { flex: 1 },
  rowTitle: { fontFamily: FONT_SEMI, fontSize: 18, color: MAROON },
  rowSub: { fontSize: 14, color: STONE, marginTop: 1 },

  overlay: { flex: 1, backgroundColor: 'rgba(0,0,0,0.4)', justifyContent: 'flex-end' },
  panel: {
    backgroundColor: SURFACE, borderTopLeftRadius: 18, borderTopRightRadius: 18,
    maxHeight: '85%', paddingTop: 14,
  },
  headerRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingLeft: 18, paddingRight: 8, paddingBottom: 6,
    borderBottomWidth: 1, borderBottomColor: HAIRLINE,
  },
  heading: { fontFamily: FONT_MED, fontSize: 22, color: INK },
  closeBtn: { minHeight: 44, minWidth: 64, alignItems: 'center', justifyContent: 'center' },
  closeText: { fontFamily: FONT_MED, fontSize: 17, color: MAROON },
  body: { paddingHorizontal: 18, paddingTop: 12, paddingBottom: 28 },
  lead: { fontFamily: FONT, fontSize: 17, lineHeight: 23, color: INK, marginBottom: 6 },

  item: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 52,
    paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: HAIRLINE,
  },
  itemText: { flex: 1 },
  itemCode: { fontFamily: FONT_SEMI, fontSize: 18, color: INK },
  itemTitle: { fontSize: 14, color: STONE, marginTop: 1 },
  // The number is the thing being carried to LOCUS: the largest text here,
  // in the system face with even-width digits so it reads digit by digit.
  itemNumber: { fontSize: 24, fontWeight: '600', color: INK, fontVariant: ['tabular-nums'], letterSpacing: 1 },

  said: {
    fontSize: 15, lineHeight: 21, color: OK.fg, backgroundColor: OK.bg,
    borderRadius: 8, padding: 10, marginTop: 14,
  },
  saidWarn: { color: WARN.fg, backgroundColor: WARN.bg },

  btnPrimary: {
    minHeight: 48, alignItems: 'center', justifyContent: 'center',
    backgroundColor: MAROON, borderRadius: 10, paddingHorizontal: 16, marginTop: 16,
  },
  btnPrimaryText: { fontFamily: FONT_MED, fontSize: 18, color: SURFACE },
  btnSecondary: {
    flexDirection: 'row', gap: 8, minHeight: 48, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: MAROON, borderRadius: 10, paddingHorizontal: 16, marginTop: 10,
  },
  btnSecondaryText: { fontFamily: FONT_MED, fontSize: 18, color: MAROON },
  fine: { fontSize: 14, lineHeight: 19, color: STONE, marginTop: 8, textAlign: 'center' },
  btnText: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  btnTextLabel: { fontFamily: FONT_MED, fontSize: 16, color: MAROON, textDecorationLine: 'underline' },
});
