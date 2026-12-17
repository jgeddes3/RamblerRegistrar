// screens/RomeScreen.js — "Should I apply to Rome?" (More menu).
//
// A term at the John Felice Rome Center replaces a term in Chicago, so what
// matters for graduation is how many of the requirements a student still has
// can be met by a class Rome offers. This screen answers that for the terms
// whose Rome classes are published, lists what Loyola asks of an applicant,
// and lets a student who is going switch the app to Rome classes for the
// term being registered for.
//
// Logic: rome-fit.js (the match), rome-center.js (rules, deadlines, dates).

import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, ActivityIndicator, Linking, StyleSheet } from 'react-native';
import { useAppContext } from '../AppContext';
import { fetchDegreeProgress, fetchUserCoreProgress, fetchRomeSections } from '../firestore-data';
import ErrorState from '../components/ErrorState';
import Tappable from '../components/ui/Tappable';
import { useRegistrationTerm, scheduleTermOptions } from '../term';
import { romeCourses, romeFit, fitVerdict } from '../rome-fit';
import {
  ROME_RULES, ROME_APPLY_URL, ROME_CENTER, ROME_READ_ON, upcomingRomeDeadlines, romeDatesText,
} from '../rome-center';
import { saveStudentKind, useStudentKind } from '../student-kind';
import { FONT, FONT_SEMI, MAROON, STONE, INK, PARCHMENT, HAIRLINE, CARD } from '../theme';

const isChosen = (p) => !!p && p.id != null && p.id !== 'undecided';

export default function RomeScreen() {
  const { user, selectedProgram, selectedProgram2, selectedMinors } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const registrationTerm = useRegistrationTerm();
  const kind = useStudentKind(registrationTerm.code);
  // Newest first: the term being registered for, then the one in session.
  const terms = useMemo(
    () => [...scheduleTermOptions(registrationTerm)].reverse(),
    [registrationTerm]
  );
  const programs = useMemo(
    () => [selectedProgram, selectedProgram2, ...(selectedMinors || [])].filter(isChosen),
    [selectedProgram, selectedProgram2, selectedMinors]
  );
  const programKey = programs.map((p) => p.id).join(',');
  const termKey = terms.map((t) => t.code).join(',');

  // undefined = loading. offerings: { [termCode]: rows | null (read failed) }.
  const [offerings, setOfferings] = useState(undefined);
  const [degree, setDegree] = useState(undefined); // { programs: [{ name, progress }], core }
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let alive = true;
    setOfferings(undefined);
    Promise.all(terms.map((t) => fetchRomeSections(t.code))).then((lists) => {
      if (!alive) return;
      setOfferings(Object.fromEntries(terms.map((t, i) => [t.code, lists[i]])));
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [termKey, attempt]);

  useEffect(() => {
    if (!uid || programs.length === 0) { setDegree(null); return undefined; }
    let alive = true;
    setDegree(undefined);
    Promise.all([
      Promise.all(programs.map((p) => fetchDegreeProgress(uid, p.id))),
      fetchUserCoreProgress(uid, (selectedProgram && selectedProgram.school) || null),
    ]).then(([progressList, core]) => {
      if (!alive) return;
      setDegree({
        programs: programs.map((p, i) => ({ name: p.name, progress: progressList[i] })),
        core: core && !core.error ? core : null,
      });
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [uid, programKey, attempt]);

  const deadlines = upcomingRomeDeadlines();
  const planningRome = kind === 'rome';
  const loading = offerings === undefined || degree === undefined;
  const allFailed = offerings && terms.every((t) => offerings[t.code] === null);

  return (
    <ScrollView style={s.page} contentContainerStyle={s.content}>
      <Text style={s.lead}>
        The {ROME_CENTER.label} is Loyola's campus in Rome. A term there takes the place of a
        term in Chicago. Below is how many of your remaining requirements its classes can cover.
      </Text>

      {loading ? (
        <View style={s.loading}>
          <ActivityIndicator color={MAROON} />
          <Text style={s.loadingText}>Checking Rome's classes against your requirements...</Text>
        </View>
      ) : allFailed ? (
        <ErrorState
          title="Rome's classes could not be loaded"
          message="Check your connection, then try again."
          onRetry={() => setAttempt((n) => n + 1)}
        />
      ) : (
        terms.map((term) => (
          <TermFit key={term.code} term={term} sections={offerings[term.code]} degree={degree} signedIn={!!uid} />
        ))
      )}

      <Text accessibilityRole="header" style={s.heading}>Before you apply</Text>
      <View style={s.card}>
        {ROME_RULES.map((rule) => (
          <Text key={rule} style={s.rule}>{rule}</Text>
        ))}
        {deadlines.length > 0 ? (
          deadlines.map((d) => <Text key={d.label} style={s.deadline}>{d.text}</Text>)
        ) : (
          <Text style={s.rule}>Loyola's Rome Center page has the next application deadline.</Text>
        )}
        <Text style={s.source}>From luc.edu/rome, read {ROME_READ_ON}. Check the page before you apply.</Text>
        <Tappable
          role="link"
          style={s.button}
          onPress={() => Linking.openURL(ROME_APPLY_URL).catch(() => {})}
          accessibilityLabel="Open Loyola's Rome Center page for Loyola students"
        >
          <Text style={s.buttonText}>Open Loyola's Rome Center page</Text>
        </Tappable>
      </View>

      {uid ? (
        <>
          <Text accessibilityRole="header" style={s.heading}>Already going?</Text>
          <View style={s.card}>
            {planningRome ? (
              <Text style={s.rule}>
                You are planning {registrationTerm.label} as a Rome term: Search and your
                schedule show Rome classes only. Profile, under Which classes I can take, changes it back.
              </Text>
            ) : (
              <>
                <Text style={s.rule}>
                  If you are at the Rome Center in {registrationTerm.label}, the app can show
                  Rome classes only for that term
                  {romeDatesText(registrationTerm.code) ? ` (${romeDatesText(registrationTerm.code)})` : ''}.
                </Text>
                <Tappable
                  style={s.button}
                  onPress={() => saveStudentKind({ uid, kind: 'rome', termCode: registrationTerm.code })}
                  accessibilityLabel={`Plan ${registrationTerm.label} as a Rome term`}
                >
                  <Text style={s.buttonText}>Plan {registrationTerm.label} as a Rome term</Text>
                </Tappable>
              </>
            )}
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}

// One term: how Rome's classes that term fit what the student still needs.
function TermFit({ term, sections, degree, signedIn }) {
  const courses = useMemo(() => romeCourses(sections), [sections]);
  const fit = useMemo(
    () => (degree ? romeFit({ programs: degree.programs, core: degree.core, courses }) : null),
    [degree, courses]
  );

  if (sections === null) {
    return (
      <>
        <Text accessibilityRole="header" style={s.heading}>{term.label}</Text>
        <View style={s.card}><Text style={s.rule}>Rome's classes for {term.label} could not be loaded.</Text></View>
      </>
    );
  }
  if (courses.length === 0) {
    return (
      <>
        <Text accessibilityRole="header" style={s.heading}>{term.label}</Text>
        <View style={s.card}><Text style={s.rule}>No Rome classes are listed for {term.label} yet.</Text></View>
      </>
    );
  }

  const verdict = fit && fit.known ? fitVerdict(fit.count, term.label) : null;
  return (
    <>
      <Text accessibilityRole="header" style={s.heading}>{term.label}</Text>
      <View style={s.card}>
        {verdict ? (
          <>
            <Text style={s.verdict}>{verdict.headline}</Text>
            <Text style={s.rule}>{verdict.detail}</Text>
            {fit.matches.map((m) => (
              <View key={m.key} style={s.match}>
                <Text style={s.matchNeed}>{m.need}</Text>
                <Text style={s.matchFrom}>{m.from}</Text>
                <Text style={s.matchCourses}>
                  {m.courses.map((c) => (c.title ? `${c.code} ${c.title}` : c.code)).join('\n')}
                </Text>
              </View>
            ))}
            {fit.unknown.length > 0 ? (
              <Text style={s.source}>
                Not counted, because their requirements are not loaded: {fit.unknown.join(', ')}.
              </Text>
            ) : null}
          </>
        ) : (
          <Text style={s.rule}>
            {signedIn
              ? 'Choose a major in Profile to see which of your requirements Rome covers.'
              : 'Sign in and choose a major to see which of your requirements Rome covers.'}
          </Text>
        )}
        <Text style={s.listLabel}>All Rome courses in {term.label} ({courses.length})</Text>
        <Text style={s.courseList}>
          {courses.map((c) => (c.title ? `${c.code} ${c.title}` : c.code)).join('\n')}
        </Text>
      </View>
    </>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: PARCHMENT },
  content: { padding: 16, paddingBottom: 40 },
  lead: { fontFamily: FONT, fontSize: 18, color: INK, lineHeight: 25 },
  loading: { alignItems: 'center', paddingVertical: 28 },
  loadingText: { fontFamily: FONT, fontSize: 16, color: STONE, marginTop: 10, textAlign: 'center' },
  heading: { fontFamily: FONT_SEMI, fontSize: 22, color: MAROON, marginTop: 22, marginBottom: 8 },
  card: { ...CARD, padding: 14 },
  verdict: { fontFamily: FONT_SEMI, fontSize: 19, color: INK, lineHeight: 25, marginBottom: 6 },
  rule: { fontFamily: FONT, fontSize: 17, color: INK, lineHeight: 24, marginBottom: 8 },
  deadline: { fontFamily: FONT_SEMI, fontSize: 17, color: INK, lineHeight: 24, marginBottom: 8 },
  source: { fontSize: 13, color: STONE, lineHeight: 18, marginTop: 2, marginBottom: 4 },
  match: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: HAIRLINE, paddingVertical: 10 },
  matchNeed: { fontFamily: FONT_SEMI, fontSize: 17, color: INK },
  matchFrom: { fontSize: 13, color: STONE, marginTop: 1 },
  matchCourses: { fontFamily: FONT, fontSize: 16, color: INK, lineHeight: 22, marginTop: 4 },
  listLabel: { fontFamily: FONT_SEMI, fontSize: 17, color: INK, marginTop: 14, marginBottom: 6 },
  courseList: { fontFamily: FONT, fontSize: 16, color: INK, lineHeight: 23 },
  button: {
    minHeight: 44, borderRadius: 10, borderWidth: 1, borderColor: MAROON,
    alignItems: 'center', justifyContent: 'center', paddingHorizontal: 14, marginTop: 6,
  },
  buttonText: { fontFamily: FONT_SEMI, fontSize: 17, color: MAROON },
});
