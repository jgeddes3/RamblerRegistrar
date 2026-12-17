// components/WhatIfModal.js — "What if I changed/added a major or minor?"
// (planner v2, user request 2026-07-09).
//
// Sweeps every program of the chosen type, credits the user's COMPLETED +
// PLANNED courses against each program's requirements (choice-group and
// subject-elective aware via requirement-progress), and splits the results:
//   - "Fits your timeline": finishable by graduation at <= 5 courses/semester
//   - "Would extend your time": pickable, but with the honest warning —
//     "This will possibly add ~N semesters to your time in university."
// Programs whose requirements aren't loaded yet (B12 phase-2 leftovers) sit
// at the bottom, with an impact-unknown caveat.
//
// Looking and changing are two steps (what-if.js). Tapping a program opens
// what it would take and what is left; nothing is changed. Changing the
// student's real major or minor is a separate button there that names the
// program it replaces, and the explorer stays open afterwards so they can
// keep comparing.

import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, ScrollView, Modal, StyleSheet,
  ActivityIndicator, Platform, StatusBar,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  fetchPrograms, fetchProgramRequirementRowsLean, saveUserProfile,
} from '../firestore-data';
import { computeRequirementProgress } from '../requirement-progress';
import { programImpact, allPlannedCodes, normCode } from '../plan-utils';
import { useAppContext } from '../AppContext';
import showAlert from '../alert';
import { canEditProfile } from '../profile-edits';
import { filterProgramEntries } from '../program-search';
import { takesLine, remainingLines, switchPlan } from '../what-if';
import { FONT, MAROON, STONE, FONT_SEMI, OK, DANGER, NEUTRAL, INK, HAIRLINE, PARCHMENT, SURFACE } from '../theme';
import Tappable from './ui/Tappable';
import { slopTo } from './ui/hitSlop';

const STATUSBAR_HEIGHT = Platform.OS === 'ios' ? 50 : StatusBar.currentHeight || 24;

const MODES = [
  { key: 'change', label: 'Change major', type: 'major' },
  { key: 'add2', label: 'Add 2nd major', type: 'major' },
  { key: 'minor', label: 'Add minor', type: 'minor' },
];

const WhatIfModal = ({
  visible, onClose,
  // asScreen: render as plain page content instead of a native Modal.
  // MajorsMinorsScreen mounts this permanently-visible inside a navigation
  // screen; popping that screen while a native Modal is still presented (and
  // often while a confirm alert is mid-dismiss) races the dismissal on iOS
  // and can leave a dead overlay that eats every touch — the "can't close
  // the page" freeze. A plain View has no native presentation to race.
  asScreen = false,
  // From PlanningScreen so the baseline matches what the user sees there:
  baseRemainingCount, semestersLeft, plans,
}) => {
  const {
    user, selectedCourses,
    selectedProgram, setSelectedProgram,
    selectedProgram2, setSelectedProgram2,
    selectedMinors, setSelectedMinors,
    profileStatus, retryProfileRestore,
  } = useAppContext();

  const [mode, setMode] = useState('change');
  const [rows, setRows] = useState(null); // [{program, remaining, left, impact, unknown}]
  const [applying, setApplying] = useState(false);
  // The program being looked at (a row of `rows`), or null for the list.
  const [detail, setDetail] = useState(null);
  // Once a change is saved: what to say about it, on the detail page.
  const [changed, setChanged] = useState('');
  // Kept across mode switches: "phil" carries from majors to minors.
  const [search, setSearch] = useState('');

  // Completed + planned both count as credit toward a candidate program.
  const creditedCodes = useMemo(() => new Set([
    ...(selectedCourses || []).map((c) => normCode(c.code)),
    ...allPlannedCodes(plans),
  ]), [selectedCourses, plans]);
  // The same courses in a new array are not a new record: the sweep below is
  // redone when what is credited changes, not when the list is rebuilt.
  const creditedKey = useMemo(() => [...creditedCodes].sort().join('|'), [creditedCodes]);

  const modeDef = MODES.find((m) => m.key === mode);

  useEffect(() => {
    if (!visible) return undefined;
    let alive = true;
    setRows(null);
    (async () => {
      const programs = (await fetchPrograms(modeDef.type)) || [];
      // Exclude what the user already has in this slot.
      const excluded = new Set([
        ...(mode === 'change' || mode === 'add2' ? [selectedProgram?.id, selectedProgram2?.id] : []),
        ...(mode === 'minor' ? (selectedMinors || []).map((m) => m.id) : []),
      ].filter((x) => x != null).map(String));
      const candidates = programs.filter((p) => !excluded.has(String(p.id)));

      // Lean requirement sweep, small parallel batches.
      const out = [];
      for (let i = 0; i < candidates.length && alive; i += 12) {
        const batch = candidates.slice(i, i + 12);
        const results = await Promise.all(batch.map(async (p) => {
          const reqRows = await fetchProgramRequirementRowsLean(p.id);
          if (!reqRows.length) return { program: p, unknown: true };
          const prog = computeRequirementProgress(reqRows, creditedCodes);
          const impact = programImpact({
            programRemainingCount: prog.remainingCount,
            baseRemainingCount,
            semestersLeft,
          });
          // `left` is what the detail page lists; nothing more is read for it.
          return { program: p, remaining: prog.remainingCount, left: prog.remaining, impact, unknown: false };
        }));
        out.push(...results);
      }
      if (!alive) return;
      out.sort((a, b) => (a.unknown - b.unknown) || ((a.remaining ?? 999) - (b.remaining ?? 999)));
      setRows(out);
    })();
    return () => { alive = false; };
    // Measured again when what it is measured against arrives: the Majors &
    // Minors page mounts this before its plan and baseline have loaded.
  }, [visible, mode, creditedKey, baseRemainingCount, semestersLeft]); // eslint-disable-line react-hooks/exhaustive-deps

  const openDetail = (entry) => {
    setChanged('');
    setDetail(entry);
  };
  const closeDetail = () => {
    setDetail(null);
    setChanged('');
  };
  // Another kind of program: the one being looked at belongs to the old list.
  const switchMode = (key) => {
    closeDetail();
    setMode(key);
  };

  // The change itself: only from the button on the detail page, after a
  // confirmation that names what is replaced (what-if.js switchPlan).
  const apply = (entry) => {
    if (applying || !user) return;
    // The minors write is built from the in-memory list: never apply on top
    // of a profile that hasn't been restored.
    if (!canEditProfile(profileStatus)) {
      retryProfileRestore();
      showAlert("Couldn't load your profile", "Your saved profile hasn't loaded yet, so changes are paused to protect it. Try again in a moment.");
      return;
    }
    const p = entry.program;
    const plan = switchPlan({ mode, program: p, selectedProgram, selectedProgram2, selectedMinors });
    if (plan.blocked) return;

    const doApply = async () => {
      setApplying(true);
      let ok = null;
      if (mode === 'change') {
        ok = await saveUserProfile(user.uid, { selectedProgramId: p.id });
        if (ok) setSelectedProgram(p);
      } else if (mode === 'add2') {
        ok = await saveUserProfile(user.uid, { selectedProgram2Id: p.id });
        if (ok) setSelectedProgram2(p);
      } else {
        const current = selectedMinors || [];
        ok = await saveUserProfile(user.uid, { selectedMinors: [...current.map((m) => m.id), p.id] });
        if (ok) setSelectedMinors([...current, p]);
      }
      setApplying(false);
      if (ok) {
        // Stay open: the student may want to keep comparing. The program is
        // theirs now, so it leaves the list of ones to consider.
        setChanged(plan.done);
        setRows((prev) => (prev ? prev.filter((r) => String(r.program.id) !== String(p.id)) : prev));
      } else {
        showAlert('Save failed', 'Could not update your profile. Please try again.');
      }
    };

    showAlert(plan.confirmTitle, plan.confirmMessage, [
      { text: 'Cancel', style: 'cancel' },
      { text: plan.confirmButton, onPress: doApply },
    ]);
  };

  // Search narrows what's already measured; it never refetches.
  const shown = useMemo(() => filterProgramEntries(rows, search), [rows, search]);
  const fitting = shown.filter((r) => !r.unknown && r.impact.fitsTimeline);
  const stretching = shown.filter((r) => !r.unknown && !r.impact.fitsTimeline);
  const unknowns = shown.filter((r) => r.unknown);
  const query = search.trim();

  const Row = ({ entry, badgeText, badgeStyle }) => (
    <TouchableOpacity
      style={s.row}
      onPress={() => openDetail(entry)}
      accessibilityRole="button"
      accessibilityLabel={`See what ${entry.program.name} would take`}
    >
      <View style={{ flex: 1 }}>
        <Text style={s.rowName}>{entry.program.name}{entry.program.degree ? ` (${entry.program.degree})` : ''}</Text>
        <Text style={s.rowSub}>
          {entry.unknown
            ? 'Requirements not loaded yet, so impact is unknown'
            : `${entry.remaining} ${entry.remaining === 1 ? 'requirement' : 'requirements'} left after your completed and planned courses`}
        </Text>
      </View>
      <View style={[s.badge, badgeStyle]}>
        <Text style={s.badgeText}>{badgeText}</Text>
      </View>
      <Ionicons name="chevron-forward" size={16} color={STONE} />
    </TouchableOpacity>
  );

  // What one program would take, and the button that changes the student's
  // real major or minor to it.
  const renderDetail = () => {
    const p = detail.program;
    const plan = switchPlan({ mode, program: p, selectedProgram, selectedProgram2, selectedMinors });
    const lines = detail.unknown ? [] : remainingLines(detail.left);
    return (
      <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 4 }}>
        <Tappable
          onPress={closeDetail}
          style={s.backBtn}
          accessibilityLabel={`Back to all ${modeDef.type}s`}
        >
          <Ionicons name="chevron-back" size={18} color={MAROON} />
          <Text style={s.backText}>All {modeDef.type}s</Text>
        </Tappable>

        <Text accessibilityRole="header" style={s.detailName}>
          {p.name}{p.degree ? ` (${p.degree})` : ''}
        </Text>
        <Text style={s.detailTakes}>{takesLine(detail)}</Text>

        {lines.length > 0 ? (
          <>
            <Text accessibilityRole="header" style={s.groupTitle}>What is left</Text>
            {lines.map((l) => (
              <Text key={l.key} style={s.leftLine}>{l.text}</Text>
            ))}
            <Text style={s.fine}>
              Counted from the requirements listed for this program. Check the catalog before you decide.
            </Text>
          </>
        ) : null}

        {changed ? (
          <Text style={s.changed} accessibilityLiveRegion="polite">{changed}</Text>
        ) : plan.blocked ? (
          <Text style={s.blocked}>{plan.blocked}</Text>
        ) : (
          <>
            <Tappable
              style={[s.switchBtn, applying && { opacity: 0.5 }]}
              onPress={() => apply(detail)}
              disabled={applying}
              busy={applying}
              accessibilityLabel={plan.button}
            >
              {applying
                ? <ActivityIndicator color={SURFACE} />
                : <Text style={s.switchBtnText}>{plan.button}</Text>}
            </Tappable>
            <Text style={s.effect}>{plan.effect}</Text>
          </>
        )}
        <View style={{ height: 30 }} />
      </ScrollView>
    );
  };

  const content = (
      <View style={s.container}>
        <View style={s.header}>
          <Text accessibilityRole="header" style={s.title}>What If?</Text>
          <TouchableOpacity onPress={onClose} style={s.closeBtn} accessibilityLabel="Close what-if explorer">
            <Text style={s.closeText}>Done</Text>
          </TouchableOpacity>
        </View>
        <Text style={s.subtitle}>
          Every program, measured against what you've already completed and planned.
        </Text>

        <View style={s.modeRow} accessibilityRole="tablist">
          {MODES.map((m) => (
            <Tappable role="tab" selected={mode === m.key}
              key={m.key}
              style={[s.modeChip, mode === m.key && s.modeChipOn]}
              onPress={() => switchMode(m.key)}
              accessibilityLabel={m.label}
            >
              <Text style={[s.modeChipText, mode === m.key && s.modeChipTextOn]}>{m.label}</Text>
            </Tappable>
          ))}
        </View>

        <View style={s.searchWrap}>
          <Ionicons name="search" size={16} color={STONE} />
          <TextInput
            style={s.searchInput}
            value={search}
            onChangeText={setSearch}
            placeholder={`Search ${modeDef.type}s`}
            placeholderTextColor={STONE}
            accessibilityLabel={`Search ${modeDef.type}s`}
            autoCorrect={false}
            returnKeyType="search"
          />
          {search ? (
            <TouchableOpacity
              onPress={() => setSearch('')}
              hitSlop={slopTo(18)}
              accessibilityRole="button"
              accessibilityLabel="Clear search"
            >
              <Ionicons name="close-circle" size={18} color={STONE} />
            </TouchableOpacity>
          ) : null}
        </View>

        {detail ? renderDetail() : rows === null ? (
          <View style={s.centerWrap}>
            <ActivityIndicator size="large" color={MAROON} />
            <Text style={s.loadingText}>Measuring every {modeDef.type} against your record...</Text>
          </View>
        ) : (
          <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 8 }} keyboardShouldPersistTaps="handled">
            {query && shown.length === 0 ? (
              <Text style={s.noMatch}>No {modeDef.type}s match "{query}".</Text>
            ) : null}
            {fitting.length > 0 && (
              <>
                <Text accessibilityRole="header" style={s.groupTitle}>Fits your timeline</Text>
                {fitting.map((r) => (
                  <Row key={r.program.id} entry={r} badgeText="Fits" badgeStyle={s.badgeFits} />
                ))}
              </>
            )}
            {stretching.length > 0 && (
              <>
                <Text accessibilityRole="header" style={s.groupTitle}>Would extend your time</Text>
                {stretching.map((r) => (
                  <Row
                    key={r.program.id}
                    entry={r}
                    badgeText={`+${Math.max(1, r.impact.addedSemesters)} sem`}
                    badgeStyle={s.badgeStretch}
                  />
                ))}
              </>
            )}
            {unknowns.length > 0 && (
              <>
                <Text accessibilityRole="header" style={s.groupTitle}>Requirements not loaded yet</Text>
                {unknowns.map((r) => (
                  <Row key={r.program.id} entry={r} badgeText="?" badgeStyle={s.badgeUnknown} />
                ))}
              </>
            )}
            <View style={{ height: 30 }} />
          </ScrollView>
        )}
      </View>
  );

  if (asScreen) return visible ? content : null;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <View style={{ flex: 1 }} accessibilityViewIsModal>{content}</View>
    </Modal>
  );
};

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF', paddingTop: STATUSBAR_HEIGHT },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingBottom: 2,
  },
  title: { fontFamily: FONT_SEMI, fontSize: 24, color: '#1a1a1a' },
  closeBtn: { padding: 8 },
  closeText: { fontFamily: FONT_SEMI, fontSize: 18, color: MAROON },
  subtitle: { fontFamily: FONT, fontSize: 14, color: STONE, paddingHorizontal: 16, marginBottom: 8 },

  modeRow: { flexDirection: 'row', paddingHorizontal: 16, gap: 8, marginBottom: 6 },
  modeChip: {
    flex: 1, borderWidth: 1, borderColor: '#CCC', borderRadius: 14,
    paddingVertical: 7, alignItems: 'center',
  },
  modeChipOn: { backgroundColor: MAROON, borderColor: MAROON },
  modeChipText: { fontFamily: FONT_SEMI, fontSize: 14, color: '#444', textAlign: 'center' },
  modeChipTextOn: { color: '#FFF' },

  searchWrap: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    marginHorizontal: 16, marginTop: 4, marginBottom: 6, paddingHorizontal: 12,
    backgroundColor: PARCHMENT, borderWidth: 1, borderColor: HAIRLINE, borderRadius: 10,
  },
  searchInput: { flex: 1, fontSize: 16, color: INK, minHeight: 44, paddingVertical: 0 },
  noMatch: { fontFamily: FONT, fontSize: 17, color: STONE, textAlign: 'center', marginTop: 32 },

  centerWrap: { flex: 1, alignItems: 'center', justifyContent: 'center', padding: 24 },
  loadingText: { fontFamily: FONT, fontSize: 15, color: STONE, marginTop: 12, textAlign: 'center' },

  groupTitle: { fontFamily: FONT, fontSize: 20, color: MAROON, marginTop: 10, marginBottom: 6 },
  row: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderWidth: 1, borderColor: '#F0F0F0', borderRadius: 10, padding: 12, marginBottom: 8,
  },
  rowName: { fontFamily: FONT_SEMI, fontSize: 17, color: '#333' },
  rowSub: { fontSize: 13, color: STONE, marginTop: 1 },
  badge: { borderRadius: 10, paddingVertical: 3, paddingHorizontal: 9 },
  badgeFits: { backgroundColor: OK.bg },
  badgeStretch: { backgroundColor: DANGER.bg },
  badgeUnknown: { backgroundColor: NEUTRAL.bg },
  badgeText: { fontSize: 13, fontWeight: '700', color: '#333' },

  // One program, looked at.
  backBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 44, alignSelf: 'flex-start', paddingRight: 12 },
  backText: { fontFamily: FONT_SEMI, fontSize: 17, color: MAROON },
  detailName: { fontFamily: FONT_SEMI, fontSize: 24, color: INK, marginTop: 4 },
  detailTakes: { fontFamily: FONT, fontSize: 18, lineHeight: 25, color: INK, marginTop: 8 },
  leftLine: {
    fontSize: 16, lineHeight: 22, color: INK,
    paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: HAIRLINE,
  },
  fine: { fontSize: 14, lineHeight: 19, color: STONE, marginTop: 8 },
  switchBtn: {
    minHeight: 48, alignItems: 'center', justifyContent: 'center',
    backgroundColor: MAROON, borderRadius: 10, paddingHorizontal: 16, paddingVertical: 10, marginTop: 20,
  },
  switchBtnText: { fontFamily: FONT_SEMI, fontSize: 18, color: SURFACE, textAlign: 'center' },
  effect: { fontSize: 15, lineHeight: 21, color: INK, marginTop: 8, textAlign: 'center' },
  changed: {
    fontSize: 16, lineHeight: 22, color: OK.fg, backgroundColor: OK.bg,
    borderRadius: 8, padding: 10, marginTop: 20,
  },
  blocked: {
    fontSize: 16, lineHeight: 22, color: INK, backgroundColor: NEUTRAL.bg,
    borderRadius: 8, padding: 10, marginTop: 20,
  },
});

export default WhatIfModal;
