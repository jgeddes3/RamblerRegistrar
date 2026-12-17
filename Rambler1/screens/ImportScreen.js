// screens/ImportScreen.js — "Import from LOCUS": a photo or screenshot of the
// student's class schedule or enrollment-dates page becomes classes on their
// schedule, or their registration time.
//
// The page does three things in order and shows which one it is on:
//   1. get the page  — camera, a screenshot from Photos, or pasted text
//   2. read it       — on the phone (scan-device.js), then checked against
//                      the real sections (scan-import.js)
//   3. confirm       — the student ticks what to add; nothing is added or
//                      saved before they press the button
//
// What it never does: upload or keep the picture, or add a class it could
// not pin to a real section (locus-scan.js says how it decides).
import React, { useCallback, useMemo, useState } from 'react';
import {
  View, Text, TextInput, ScrollView, ActivityIndicator, StyleSheet,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppContext } from '../AppContext';
import { getSectionsByClassNumbers, getCourseSections, addSectionToSchedule } from '../firestore-data';
import { useRegistrationTerm, scheduleTermOptions } from '../term';
import { scanSupported, pickPage, readPageText } from '../scan-device';
import { interpretScan, addScannedSections, addedSummary } from '../scan-import';
import { saveWindow } from '../registration-window-store';
import { formatWindow } from '../registration-window';
import Tappable from '../components/ui/Tappable';
import ErrorState from '../components/ErrorState';
import {
  FONT, FONT_MED, MAROON, PARCHMENT, INK, STONE, CARD, HAIRLINE, SURFACE, OK, WARN,
} from '../theme';

const API = { getSectionsByClassNumbers, getCourseSections, addSectionToSchedule };

const whenOf = (s) => {
  const days = String(s.meeting_days || '').split('\n')[0].trim();
  const time = s.meeting_time_start && s.meeting_time_end ? `${s.meeting_time_start} to ${s.meeting_time_end}` : '';
  const when = [days, time].filter(Boolean).join(' ');
  return [when || 'No meeting time listed', s.building || ''].filter(Boolean).join(', ');
};
const nameOf = (s) => `${s.subject} ${s.catalog_number} Section ${s.section_number}`;

export default function ImportScreen({ navigation }) {
  const { user } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const registrationTerm = useRegistrationTerm();
  const terms = useMemo(() => scheduleTermOptions(registrationTerm), [registrationTerm]);
  const canScan = scanSupported();

  // step: 'start' | 'reading' | 'found' | 'nothing' | 'failed'
  const [step, setStep] = useState('start');
  const [notice, setNotice] = useState(''); // why a photo did not arrive
  const [pasted, setPasted] = useState('');
  const [lastText, setLastText] = useState('');
  const [result, setResult] = useState(null);
  const [picked, setPicked] = useState({}); // class number -> ticked
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState(''); // what adding did, once done
  const [timeSaved, setTimeSaved] = useState(null); // null | 'saved' | 'failed'

  const interpret = useCallback(async (text) => {
    setLastText(text);
    setStep('reading');
    setNotice('');
    setAdded('');
    setTimeSaved(null);
    const found = await interpretScan({ text, terms, api: API });
    if (found.state !== 'found') {
      setResult(null);
      setStep(found.state); // 'nothing' | 'failed'
      return;
    }
    setResult(found);
    setPicked(Object.fromEntries(
      ((found.classes && found.classes.matches) || []).map((m) => [String(m.section.class_number), true])
    ));
    setStep('found');
  }, [terms]);

  const fromPhoto = async (source) => {
    setNotice('');
    const page = await pickPage(source);
    if (page.state === 'cancelled') return;
    if (page.state === 'denied') {
      setNotice('Rambler Registrar is not allowed to use the camera. Allow it in your phone’s Settings, or choose a screenshot instead.');
      return;
    }
    if (page.state !== 'picked') {
      setNotice('That picture could not be opened. Try again, or paste the text instead.');
      return;
    }
    setStep('reading');
    const text = await readPageText(page.uri);
    if (text === null) {
      setStep('start');
      setNotice('The picture could not be read on this phone. Paste the text from LOCUS instead.');
      return;
    }
    await interpret(text);
  };

  const matches = (result && result.classes && result.classes.matches) || [];
  const unsure = (result && result.classes && result.classes.unsure) || [];
  const chosen = matches.filter((m) => picked[String(m.section.class_number)]);
  const termLabel = result && result.classes ? result.classes.term.label : '';

  const addChosen = async () => {
    if (!uid || adding || chosen.length === 0) return;
    setAdding(true);
    const did = await addScannedSections({
      uid, termCode: result.classes.term.code, sections: chosen.map((m) => m.section), api: API,
    });
    setAdding(false);
    setAdded(addedSummary(did, termLabel));
  };

  const saveTime = async () => {
    if (!uid || !result || !result.appointment) return;
    const { opensAt, termCode } = result.appointment;
    setTimeSaved((await saveWindow({ uid, termCode, opensAt })) ? 'saved' : 'failed');
  };

  const startOver = () => {
    setStep('start');
    setResult(null);
    setAdded('');
    setTimeSaved(null);
    setNotice('');
  };

  return (
    <ScrollView style={s.container} contentContainerStyle={s.content} keyboardShouldPersistTaps="handled">
      {step === 'start' ? (
        <>
          <Text style={s.lead}>
            Take a photo or a screenshot of your class schedule or your enrollment dates in
            LOCUS. The page is read on this phone, you see what was found, and only what you
            confirm is added. The picture is not uploaded or kept.
          </Text>

          {canScan ? (
            <View style={s.btnColumn}>
              <Tappable style={s.btnPrimary} onPress={() => fromPhoto('camera')} accessibilityLabel="Take a photo of a LOCUS page">
                <Ionicons name="camera-outline" size={20} color={SURFACE} />
                <Text style={s.btnPrimaryText}>Take a photo</Text>
              </Tappable>
              <Tappable style={s.btnSecondary} onPress={() => fromPhoto('library')} accessibilityLabel="Choose a screenshot of a LOCUS page">
                <Ionicons name="image-outline" size={20} color={MAROON} />
                <Text style={s.btnSecondaryText}>Choose a screenshot</Text>
              </Tappable>
            </View>
          ) : (
            <Text style={s.note}>
              This version of the app cannot read a photo. Copy the text of the page in LOCUS and
              paste it below.
            </Text>
          )}
          {notice ? <Text style={s.notice} accessibilityRole="alert">{notice}</Text> : null}

          <View style={s.card}>
            <Text style={s.label}>Or paste the text of the page</Text>
            <TextInput
              style={s.input}
              value={pasted}
              onChangeText={setPasted}
              multiline
              textAlignVertical="top"
              autoCapitalize="none"
              autoCorrect={false}
              accessibilityLabel="Text copied from a LOCUS page"
            />
            <Tappable
              style={[s.btnSecondary, !pasted.trim() && s.btnDisabled]}
              disabled={!pasted.trim()}
              onPress={() => interpret(pasted)}
              accessibilityLabel="Read the pasted text"
            >
              <Text style={s.btnSecondaryText}>Read this text</Text>
            </Tappable>
          </View>
        </>
      ) : null}

      {step === 'reading' ? (
        <View style={s.center} accessibilityRole="progressbar" accessibilityLabel="Reading the page">
          <ActivityIndicator color={MAROON} />
          <Text style={s.centerText}>Reading the page and checking it against this term’s classes.</Text>
        </View>
      ) : null}

      {step === 'failed' ? (
        <ErrorState
          title="The classes could not be checked"
          message="The page was read, but this term’s classes did not load. Check your connection."
          onRetry={() => interpret(lastText)}
        />
      ) : null}

      {step === 'nothing' ? (
        <View style={s.card}>
          <Text style={s.cardTitle}>Nothing could be read from that</Text>
          <Text style={s.cardBody}>
            No class and no registration time were found. A class needs its course code (COMP 170)
            and its class number or section number in the picture, in focus. A registration time
            needs the Enrollment Dates page, with the date and the time.
          </Text>
          <Tappable style={s.btnPrimary} onPress={startOver} accessibilityLabel="Try another page">
            <Text style={s.btnPrimaryText}>Try another page</Text>
          </Tappable>
        </View>
      ) : null}

      {step === 'found' ? (
        <>
          {matches.length > 0 ? (
            <View style={s.card}>
              <Text accessibilityRole="header" style={s.cardTitle}>Classes found for {termLabel}</Text>
              <Text style={s.cardBody}>Untick any that are wrong. Nothing is added until you press the button.</Text>
              {matches.map(({ section }) => {
                const id = String(section.class_number);
                const on = !!picked[id];
                const closed = /closed|wait/i.test(section.status || '');
                return (
                  <Tappable
                    key={id}
                    role="checkbox"
                    checked={on}
                    disabled={!!added}
                    style={s.row}
                    onPress={() => setPicked((p) => ({ ...p, [id]: !p[id] }))}
                    accessibilityLabel={`${nameOf(section)}, ${whenOf(section)}, class number ${id}`}
                  >
                    <Ionicons name={on ? 'checkbox' : 'square-outline'} size={24} color={on ? MAROON : STONE} />
                    <View style={s.rowText}>
                      <Text style={s.rowTitle}>{nameOf(section)}</Text>
                      {section.title ? <Text style={s.rowSub}>{section.title}</Text> : null}
                      <Text style={s.rowSub}>{whenOf(section)}</Text>
                      <Text style={s.rowSub}>Class number {id}</Text>
                      {closed ? <Text style={s.rowWarn}>{section.status} in LOCUS</Text> : null}
                    </View>
                  </Tappable>
                );
              })}

              {added ? (
                <>
                  <Text style={s.done} accessibilityLiveRegion="polite">{added}</Text>
                  <Tappable style={s.btnPrimary} onPress={() => navigation.navigate('Schedule')} accessibilityLabel="Open my schedule">
                    <Text style={s.btnPrimaryText}>Open my schedule</Text>
                  </Tappable>
                </>
              ) : (
                <Tappable
                  style={[s.btnPrimary, (chosen.length === 0 || adding) && s.btnDisabled]}
                  disabled={chosen.length === 0 || adding}
                  busy={adding}
                  onPress={addChosen}
                  accessibilityLabel={`Add ${chosen.length} ${chosen.length === 1 ? 'class' : 'classes'} to my ${termLabel} schedule`}
                >
                  {adding ? <ActivityIndicator color={SURFACE} /> : (
                    <Text style={s.btnPrimaryText}>
                      {chosen.length === 0
                        ? 'Tick a class to add it'
                        : `Add ${chosen.length} ${chosen.length === 1 ? 'class' : 'classes'} to my ${termLabel} schedule`}
                    </Text>
                  )}
                </Tappable>
              )}
            </View>
          ) : null}

          {unsure.length > 0 ? (
            <View style={s.card}>
              <Text accessibilityRole="header" style={s.cardTitle}>Named on the page, section not read</Text>
              <Text style={s.cardBody}>
                {unsure.map((u) => `${u.code} (${u.count} ${u.count === 1 ? 'section' : 'sections'} in ${termLabel})`).join(', ')}.
                The picture did not show which section. Find the class in Search to pick one.
              </Text>
              <Tappable style={s.btnSecondary} onPress={() => navigation.navigate('Search')} accessibilityLabel="Open Search">
                <Text style={s.btnSecondaryText}>Open Search</Text>
              </Tappable>
            </View>
          ) : null}

          {result && result.appointment ? (
            <View style={s.card}>
              <Text accessibilityRole="header" style={s.cardTitle}>Registration time found</Text>
              <Text style={s.cardBody}>
                {formatWindow(result.appointment.opensAt)}, for {result.appointment.termLabel}.
                Check it against LOCUS before you save it.
              </Text>
              {timeSaved === 'saved' ? (
                <Text style={s.done} accessibilityLiveRegion="polite">
                  Saved as your registration time. Fill warnings and the registration countdown now use it.
                </Text>
              ) : (
                <Tappable style={s.btnPrimary} onPress={saveTime} accessibilityLabel="Save as my registration time">
                  <Text style={s.btnPrimaryText}>Save as my registration time</Text>
                </Tappable>
              )}
              {timeSaved === 'failed' ? (
                <Text style={s.notice} accessibilityRole="alert">
                  It shows in the app now, but could not be stored on this phone. Press the button to try again.
                </Text>
              ) : null}
            </View>
          ) : null}

          <Tappable style={s.btnText} onPress={startOver} accessibilityLabel="Read another page">
            <Text style={s.btnTextLabel}>Read another page</Text>
          </Tappable>
        </>
      ) : null}
    </ScrollView>
  );
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: PARCHMENT },
  content: { padding: 16, paddingBottom: 40 },
  lead: { fontFamily: FONT, fontSize: 18, lineHeight: 25, color: INK, marginBottom: 16 },
  note: { fontFamily: FONT, fontSize: 17, lineHeight: 23, color: INK, marginBottom: 12 },
  notice: {
    fontSize: 15, lineHeight: 21, color: WARN.fg, backgroundColor: WARN.bg,
    borderRadius: 8, padding: 10, marginTop: 4, marginBottom: 12,
  },
  btnColumn: { gap: 10, marginBottom: 12 },
  btnPrimary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 48, backgroundColor: MAROON, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 16,
    marginTop: 12,
  },
  btnPrimaryText: { fontFamily: FONT_MED, fontSize: 18, color: SURFACE, textAlign: 'center' },
  btnSecondary: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    minHeight: 48, borderWidth: 1, borderColor: MAROON, borderRadius: 10, backgroundColor: SURFACE,
    paddingVertical: 10, paddingHorizontal: 16, marginTop: 12,
  },
  btnSecondaryText: { fontFamily: FONT_MED, fontSize: 18, color: MAROON, textAlign: 'center' },
  btnDisabled: { opacity: 0.45 },
  btnText: { minHeight: 48, alignItems: 'center', justifyContent: 'center', marginTop: 4 },
  btnTextLabel: { fontFamily: FONT_MED, fontSize: 17, color: MAROON, textDecorationLine: 'underline' },
  card: { ...CARD, padding: 14, marginBottom: 14 },
  cardTitle: { fontFamily: FONT_MED, fontSize: 21, color: INK },
  cardBody: { fontFamily: FONT, fontSize: 17, lineHeight: 23, color: INK, marginTop: 6 },
  label: { fontFamily: FONT, fontSize: 17, color: INK, marginBottom: 6 },
  input: {
    minHeight: 110, fontSize: 16, color: INK, backgroundColor: PARCHMENT,
    borderWidth: 1, borderColor: STONE, borderRadius: 6, padding: 10,
  },
  row: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10, minHeight: 48,
    paddingVertical: 10, borderTopWidth: 1, borderTopColor: HAIRLINE, marginTop: 10,
  },
  rowText: { flex: 1 },
  rowTitle: { fontFamily: FONT_MED, fontSize: 19, color: INK },
  rowSub: { fontSize: 15, lineHeight: 21, color: INK },
  rowWarn: { fontSize: 15, lineHeight: 21, color: WARN.fg, marginTop: 2 },
  done: {
    fontSize: 16, lineHeight: 22, color: OK.fg, backgroundColor: OK.bg,
    borderRadius: 8, padding: 10, marginTop: 12,
  },
  center: { alignItems: 'center', paddingVertical: 48, gap: 14 },
  centerText: { fontFamily: FONT, fontSize: 17, color: INK, textAlign: 'center' },
});
