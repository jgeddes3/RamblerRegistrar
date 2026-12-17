// BackupsPanel — "See backups" for a class that may be full by the student's
// registration window.
//
// Two lists, in the order to try them:
//   1. Other open sections of the same course that fit around the rest of the
//      schedule (same course, same requirement, no trade-off).
//   2. Other courses that meet the same remaining requirement, least likely
//      to be full first, then ones with an open section that fits.
//
// `sections` is this course's sections for the term when the caller already
// has them; pass null and the panel reads them itself.
//
// Everything here is read-only. Tapping a course opens its own pop-up through
// onOpenCourse; adding to the schedule happens there.

import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Modal, ScrollView, TouchableOpacity, ActivityIndicator, StyleSheet, Platform, StatusBar } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useAppContext } from '../AppContext';
import {
  fetchSchedule, getSectionsByClassNumbers, getSectionsForCourses,
  fetchDegreeProgress, fetchUserCoreProgress,
} from '../firestore-data';
import { sectionBackups, requirementAlternatives, rankAlternatives } from '../backup-plan';
import { useWindowRisks } from '../use-window-risk';
import { WindowRiskChip } from './WindowRisk';
import ErrorState from './ErrorState';
import { STONE, INK, HAIRLINE, SURFACE, PARCHMENT, FONT, FONT_SEMI, MAROON } from '../theme';
import { slopTo } from './ui/hitSlop';
import { sectionsFor } from '../section-place';
import { useStudentKind } from '../student-kind';

const STATUSBAR_HEIGHT = Platform.OS === 'ios' ? 50 : StatusBar.currentHeight || 24;

// A core area can list 100+ course options. Sections are read for at most
// this many (two queries of 30), and the screen shows the best few of those.
const ALTERNATIVE_LIMIT = 60;
const SHOWN_LIMIT = 10;

const meetingLine = (section) => {
  const days = (section.meeting_days || '').split('\n')[0];
  if (!days || days === 'TBA') return 'Time to be announced';
  return section.meeting_time_start
    ? `${days} ${section.meeting_time_start} to ${section.meeting_time_end}`
    : days;
};

const seatsLine = (n) => (n == null ? 'Open' : `${n} ${n === 1 ? 'seat' : 'seats'} open`);

export default function BackupsPanel({ visible, course, sections, term, onClose, onOpenCourse }) {
  const { user, selectedProgram, selectedProgram2, selectedMinors } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;
  const code = course ? course.code : '';

  // 'loading' | 'ready' | 'failed' for the two things read on open.
  const [schedule, setSchedule] = useState({ status: 'loading', sections: [] });
  const [planning, setPlanning] = useState({ status: 'loading', data: null });
  // Other courses' sections this term: { status, byCode: { code: rows } }.
  const [altSections, setAltSections] = useState({ status: 'idle', byCode: {} });
  const [attempt, setAttempt] = useState(0);
  // This course's sections, read here only when the caller did not pass them.
  const [ownSections, setOwnSections] = useState({ status: 'idle', rows: [] });
  const needOwnSections = !Array.isArray(sections);
  // Only sections this student may register for can be a backup.
  const kind = useStudentKind(term.code);
  const courseSections = useMemo(
    () => sectionsFor(needOwnSections ? ownSections.rows : sections, kind),
    [needOwnSections, ownSections.rows, sections, kind]
  );

  useEffect(() => {
    if (!visible || !code || !needOwnSections) return undefined;
    let cancelled = false;
    setOwnSections({ status: 'loading', rows: [] });
    getSectionsForCourses(term.code, [code]).then((byCode) => {
      if (cancelled) return;
      const rows = byCode ? Object.values(byCode)[0] || [] : null;
      setOwnSections(rows ? { status: 'ready', rows } : { status: 'failed', rows: [] });
    });
    return () => { cancelled = true; };
  }, [visible, code, needOwnSections, term.code, attempt]);

  const hasProgram = !!selectedProgram && selectedProgram.id !== 'undecided';

  useEffect(() => {
    if (!visible || !course) return undefined;
    let cancelled = false;
    setSchedule({ status: 'loading', sections: [] });
    setPlanning({ status: 'loading', data: null });
    setAltSections({ status: 'idle', byCode: {} });

    (async () => {
      if (!uid) {
        if (!cancelled) setSchedule({ status: 'ready', sections: [] });
        return;
      }
      try {
        const saved = await fetchSchedule(uid, term.code); // throws on a failed read
        const ids = saved ? saved.section_ids : [];
        const rows = ids.length ? await getSectionsByClassNumbers(term.code, ids) : [];
        if (!cancelled) setSchedule({ status: 'ready', sections: rows });
      } catch (e) {
        if (!cancelled) setSchedule({ status: 'failed', sections: [] });
      }
    })();

    (async () => {
      if (!uid || !hasProgram) {
        if (!cancelled) setPlanning({ status: 'ready', data: null });
        return;
      }
      const others = [selectedProgram2, ...(selectedMinors || [])].filter((p) => p && p.id != null);
      // These wrappers return null on a failed read instead of throwing.
      const [degreeProgress, coreProgress, ...additionalDegreeProgress] = await Promise.all([
        fetchDegreeProgress(uid, selectedProgram.id),
        fetchUserCoreProgress(uid, selectedProgram.school),
        ...others.map((p) => fetchDegreeProgress(uid, p.id)),
      ]);
      if (cancelled) return;
      setPlanning(
        degreeProgress
          ? { status: 'ready', data: { degreeProgress, coreProgress, additionalDegreeProgress } }
          : { status: 'failed', data: null }
      );
    })();

    return () => { cancelled = true; };
    // attempt: "Try again" re-runs both reads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, code, uid, term.code, hasProgram, attempt]);

  // ---- 1. other sections of this course ----
  const otherSections = useMemo(
    () => sectionBackups({ courseCode: code, sections: courseSections, scheduleSections: schedule.sections }),
    [code, courseSections, schedule.sections]
  );

  // ---- 2. other courses for the same requirement ----
  const { alternatives, requiredBy } = useMemo(
    () => (planning.data
      ? requirementAlternatives({ courseCode: code, ...planning.data })
      : { alternatives: [], requiredBy: [] }),
    [code, planning.data]
  );
  const altCodes = useMemo(
    () => alternatives.map((a) => a.code).sort().slice(0, ALTERNATIVE_LIMIT),
    [alternatives]
  );
  const altKey = altCodes.join('|');
  const { risks } = useWindowRisks(altCodes);

  // One or two reads for every alternative's sections, once the schedule is
  // in (fit is measured against it).
  useEffect(() => {
    if (!visible || schedule.status === 'loading' || altCodes.length === 0) return undefined;
    let cancelled = false;
    setAltSections({ status: 'loading', byCode: {} });
    getSectionsForCourses(term.code, altCodes).then((byCode) => {
      if (cancelled) return;
      if (!byCode) { setAltSections({ status: 'failed', byCode: {} }); return; }
      const mine = {};
      Object.keys(byCode).forEach((c) => { mine[c] = sectionsFor(byCode[c], kind); });
      setAltSections({ status: 'ready', byCode: mine });
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, schedule.status, altKey, term.code, attempt, kind]);

  // Has the registrar posted this term's sections at all? Months before
  // registration the answer is no, and "no open section" would be noise: then
  // the courses are listed by fill risk alone.
  const termPosted =
    courseSections.length > 0 || Object.values(altSections.byCode).some((rows) => rows.length > 0);

  // Best first. Once sections are known, a course with no open section that
  // fits is not a usable backup and is left out.
  const ranked = useMemo(() => {
    const sectionsKnown = altSections.status === 'ready' && termPosted;
    const byCode = new Map(alternatives.map((a) => [a.code, a]));
    const rows = altCodes.map((altCode) => {
      const alt = byCode.get(altCode);
      const rowsForCourse = altSections.byCode[altCode] || [];
      return {
        ...alt,
        name: alt.name || (rowsForCourse[0] && rowsForCourse[0].title) || '',
        risk: risks.get(altCode) || null,
        openFitCount: sectionsKnown
          ? sectionBackups({
              courseCode: altCode, sections: rowsForCourse, scheduleSections: schedule.sections,
            }).length
          : null,
      };
    });
    return rankAlternatives(sectionsKnown ? rows.filter((r) => r.openFitCount > 0) : rows).slice(0, SHOWN_LIMIT);
  }, [alternatives, altCodes, altSections, termPosted, risks, schedule.sections]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  const hasSchedule = schedule.sections.length > 0;

  if (!course) return null;

  const fitLine = (n) => {
    if (n == null) return null;
    if (n === 0) return hasSchedule ? 'No open section fits your schedule' : `No open section in ${term.label}`;
    if (!hasSchedule) return `${n} open ${n === 1 ? 'section' : 'sections'} in ${term.label}`;
    return n === 1 ? '1 open section fits your schedule' : `${n} open sections fit your schedule`;
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View accessibilityViewIsModal style={s.overlay}>
        <View style={s.panel}>
          <View style={s.headerRow}>
            <TouchableOpacity onPress={onClose} hitSlop={slopTo(40, 20)} accessibilityRole="button">
              <Text style={s.backText}>Back</Text>
            </TouchableOpacity>
            <Text accessibilityRole="header" style={s.headerTitle} numberOfLines={1}>Backups for {code}</Text>
            <View style={s.headerSpacer} />
          </View>

          <ScrollView contentContainerStyle={s.content}>
            {/* ---------- 1. same course, another section ---------- */}
            <Text accessibilityRole="header" style={s.groupTitle}>Another section of {code}</Text>
            <Text style={s.groupNote}>
              {hasSchedule
                ? `Open in ${term.label} and clear of the other classes on your schedule.`
                : `Open in ${term.label}.`}
            </Text>
            {schedule.status === 'loading' || (needOwnSections && ownSections.status === 'loading') ? (
              <ActivityIndicator color={MAROON} style={s.spinner} accessibilityLabel="Loading sections" />
            ) : needOwnSections && ownSections.status === 'failed' ? (
              <ErrorState
                variant="banner"
                title={`Couldn't load ${code} sections`}
                onRetry={retry}
                retryLabel={`Try again loading ${code} sections`}
                style={s.errorBanner}
              />
            ) : (
              <>
                {schedule.status === 'failed' ? (
                  <ErrorState
                    variant="banner"
                    title="Couldn't load your schedule"
                    message="These sections are open, but they have not been checked against your other classes."
                    onRetry={retry}
                    retryLabel="Try again loading your schedule"
                    style={s.errorBanner}
                  />
                ) : null}
                {otherSections.length === 0 ? (
                  <Text style={s.empty}>
                    {courseSections.length === 0
                      ? `${code} has no sections listed for ${term.label} yet.`
                      : hasSchedule
                        ? `No other open section of ${code} fits your schedule.`
                        : `${code} has no other open section in ${term.label}.`}
                  </Text>
                ) : (
                  otherSections.map(({ section, seatsOpen }) => (
                    <View key={String(section.class_number)} style={s.row}>
                      <View style={s.rowMain}>
                        <Text style={s.rowTitle}>Section {section.section_number}</Text>
                        <Text style={s.rowMeta}>{meetingLine(section)}</Text>
                        {section.instructor ? <Text style={s.rowMeta}>{section.instructor}</Text> : null}
                      </View>
                      <Text style={s.rowSide}>{seatsLine(seatsOpen)}</Text>
                    </View>
                  ))
                )}
              </>
            )}

            {/* ---------- 2. same requirement, another course ---------- */}
            <Text accessibilityRole="header" style={[s.groupTitle, s.groupGap]}>
              Another course for the same requirement
            </Text>
            {planning.status === 'loading' ? (
              <ActivityIndicator color={MAROON} style={s.spinner} accessibilityLabel="Loading your requirements" />
            ) : planning.status === 'failed' ? (
              <ErrorState
                variant="banner"
                title="Couldn't load your requirements"
                message="Without them there is no way to tell which courses could stand in."
                onRetry={retry}
                retryLabel="Try again loading your requirements"
                style={s.errorBanner}
              />
            ) : !uid ? (
              <Text style={s.empty}>Sign in to see courses that meet the same requirement.</Text>
            ) : !hasProgram ? (
              <Text style={s.empty}>Choose a major in Profile to see courses that meet the same requirement.</Text>
            ) : alternatives.length === 0 ? (
              <Text style={s.empty}>
                {requiredBy.length > 0
                  ? `${code} is required for ${requiredBy.join(' and ')}, so no other course can stand in. The backup is another section, or a later term.`
                  : `${code} does not match a requirement you still have open, so there is no like-for-like swap.`}
              </Text>
            ) : altSections.status === 'loading' || altSections.status === 'idle' ? (
              <ActivityIndicator color={MAROON} style={s.spinner} accessibilityLabel="Checking other courses" />
            ) : ranked.length === 0 ? (
              <Text style={s.empty}>
                {alternatives.length === 1 ? 'The one other course' : `None of the ${alternatives.length} other courses`}
                {' '}for this requirement has an open section {hasSchedule ? 'that fits your schedule' : `in ${term.label}`}.
              </Text>
            ) : (
              <>
                {altSections.status === 'failed' ? (
                  <ErrorState
                    variant="banner"
                    title="Couldn't check these courses' sections"
                    message="They meet the requirement, but open seats and fit are not checked."
                    onRetry={retry}
                    retryLabel="Try again checking sections"
                    style={s.errorBanner}
                  />
                ) : null}
                <Text style={s.groupNote}>
                  {alternatives.length > ranked.length
                    ? `${ranked.length} of ${alternatives.length} courses that meet it, least likely to be full by your window first.`
                    : 'Least likely to be full by your window first.'}
                  {altSections.status === 'ready' && !termPosted
                    ? ` ${term.label} sections are not posted yet, so open seats and fit are not checked.`
                    : ''}
                </Text>
                {ranked.map((alt) => {
                  const fit = fitLine(alt.openFitCount);
                  const body = (
                    <>
                      <View style={s.rowMain}>
                        <Text style={s.rowTitle}>{alt.code}</Text>
                        {alt.name ? <Text style={s.rowName} numberOfLines={2}>{alt.name}</Text> : null}
                        <Text style={s.rowMeta}>{alt.reasons.join(', ')}</Text>
                        {fit ? <Text style={s.rowMeta}>{fit}</Text> : null}
                        <WindowRiskChip risk={alt.risk} style={s.rowChip} />
                      </View>
                      {onOpenCourse ? <Ionicons name="chevron-forward" size={18} color={STONE} /> : null}
                    </>
                  );
                  return onOpenCourse ? (
                    <TouchableOpacity
                      key={alt.code}
                      style={s.row}
                      onPress={() => onOpenCourse({ code: alt.code, name: alt.name })}
                      accessibilityRole="button"
                      accessibilityLabel={`Open ${alt.code}${alt.name ? `, ${alt.name}` : ''}`}
                    >
                      {body}
                    </TouchableOpacity>
                  ) : (
                    <View key={alt.code} style={s.row}>{body}</View>
                  );
                })}
              </>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const s = StyleSheet.create({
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
  headerTitle: { flex: 1, textAlign: 'center', fontFamily: FONT_SEMI, fontSize: 20, color: INK },
  headerSpacer: { width: 40 },
  content: { paddingHorizontal: 20, paddingTop: 18, paddingBottom: 48 },
  groupTitle: { fontFamily: FONT_SEMI, fontSize: 20, color: MAROON },
  groupGap: { marginTop: 28 },
  groupNote: { fontSize: 13, color: STONE, marginTop: 2, marginBottom: 8 },
  spinner: { marginTop: 16, alignSelf: 'flex-start' },
  errorBanner: { marginBottom: 8 },
  empty: { fontFamily: FONT, fontSize: 17, lineHeight: 23, color: INK, marginTop: 8 },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
    backgroundColor: PARCHMENT,
    borderRadius: 8,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 6,
  },
  rowMain: { flex: 1 },
  rowTitle: { fontFamily: FONT_SEMI, fontSize: 18, color: INK },
  rowName: { fontFamily: FONT, fontSize: 16, color: INK },
  rowMeta: { fontSize: 13, color: STONE, marginTop: 2 },
  rowSide: { fontSize: 13, fontWeight: '600', color: INK, marginLeft: 10 },
  rowChip: { marginTop: 6 },
});
