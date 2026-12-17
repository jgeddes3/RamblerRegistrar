import React, { useEffect, useState } from 'react';
import { View, Text, Modal, ScrollView, TouchableOpacity, ActivityIndicator, Dimensions, StyleSheet, Alert } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import {
  getCourseSections, fetchCourseDetail, fetchWatches, addWatch, removeWatch,
  addCourseToPlan, removeCourseFromPlan, addSectionToSchedule, removeSectionFromSchedule, PLAN_TERM_CAP,
  fetchBuildings,
} from './firestore-data';
import { sectionCampusOf } from './commute-utils';
import { sectionsFor, hiddenSummary, whereLine, requirementsLine } from './section-place';
import { useStudentKind } from './student-kind';
import { getInstructorRating, noRatingCopy, ratingsAttribution } from './ratings';
import { FONT_ITALIC, STONE, WARN, FONT_SEMI, FONT, FONT_MED, MAROON, DANGER, OK, MAROON_WASH, SURFACE } from './theme';
import { useAppContext } from './AppContext';
import { fillWarning, windowFillRisk, fillStatsFromRow } from './planning-insights';
import { useRegistrationWindow } from './registration-window-store';
import { registrationTermLabel } from './registration-window';
import { WindowRiskBanner } from './components/WindowRisk';
import BackupsPanel from './components/BackupsPanel';
import { planSemesters } from './plan-utils';
import TrendChart from './components/TrendChart';
import FeedbackModal from './components/FeedbackModal';
import ErrorState from './components/ErrorState';
import { seatAge, newestReadAt } from './seat-age';
import { useToast, ToastHost } from './components/ui/Toast';
import showAlert from './alert';
import { addWarning, hasSchedulingPrefs } from './add-check';
import { useTermSchedule } from './use-term-schedule';
import { useRegistrationTerm, resolveRegistrationTerm } from './term';
import { slopTo } from './components/ui/hitSlop';

const SCREEN_HEIGHT = Dimensions.get('window').height;

// The registration term comes from term.js (useRegistrationTerm inside the
// component) so every screen agrees on it and follows the published terms.

// Props:
// - course: { code, name, credits, description }
// - section: single section object (shows just this one section)
// - sections: array of sections (shows all — used when no single section passed)
// - watchState: optional { watchedSet, toggleWatch } — when provided (nested
//   single-section instance), the outermost modal owns the seat-watch state so
//   bell toggles stay in sync between the sections list and the detail view.
// - onRemove: optional (section) => void — single-section view opened from the
//   schedule grid shows a destructive 'Remove from schedule' button.
// termLabel: the term a single saved section belongs to, when the caller is
// showing a schedule other than the registration term.
const CourseDetailModal = ({ visible, course, section: singleSection, sections: preSections, onClose, watchState, onRemove, termLabel }) => {
  const { user, quizResults, classYear, isHonors, isAthlete, graduationYear } = useAppContext();
  const prefs = quizResults?.schedulingPrefs || {};
  const signedIn = !!user && !user.isAnonymous; // anonymous users can't own watches
  const TERM = useRegistrationTerm();

  const [sections, setSections] = useState([]);
  const [sectionsLoading, setSectionsLoading] = useState(false);
  const [sectionsFailed, setSectionsFailed] = useState(false);
  const [buildings, setBuildings] = useState([]); // for the campus preference
  const [profRatings, setProfRatings] = useState({});
  const [selectedSection, setSelectedSection] = useState(null);
  // Seat watches for this term: Set of watched class_number strings. Only the
  // outermost instance owns this; nested instances use watchState from props.
  const [ownWatchedSet, setOwnWatchedSet] = useState(() => new Set());
  const isControlled = !!watchState;
  const watchedSet = isControlled ? watchState.watchedSet : ownWatchedSet;
  // fill_stats (legacy snake_case row from firestore-data). undefined = not yet
  // known, null = known absent, object = present.
  const [fillStats, setFillStats] = useState(undefined);
  // Planner integration (F-P2/F-P3): inline semester picker + in-flight guard.
  const [planPicker, setPlanPicker] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);
  // Report-a-problem (#17): pre-tagged with this course's code.
  const [feedbackVisible, setFeedbackVisible] = useState(false);
  // "See backups" for a class that may be full by the student's window, and
  // the backup course opened from that list (its own nested pop-up).
  const [backupsVisible, setBackupsVisible] = useState(false);
  const [backupCourse, setBackupCourse] = useState(null);
  const { window: regWindow } = useRegistrationWindow();
  const toast = useToast();

  const addToPlan = async (termCode, label) => {
    if (!signedIn || actionBusy) return;
    setActionBusy(true);
    const code = course.code;
    const res = await addCourseToPlan(user.uid, termCode, code);
    setActionBusy(false);
    setPlanPicker(false);
    if (res?.added) {
      toast.show({
        message: `${code} added to ${label}.`,
        actionLabel: 'Undo',
        onAction: async () => {
          const undone = await removeCourseFromPlan(user.uid, termCode, code);
          if (!undone) showAlert("Couldn't undo", `${code} is still in ${label}. Remove it in Planning.`);
        },
      });
    } else if (res?.already) toast.show({ message: `${code} is already in ${label}.` });
    else if (res?.full) showAlert('Semester full', `A semester plan holds at most ${PLAN_TERM_CAP} courses.`);
    else showAlert('Save failed', 'Could not update your plan. Please try again.');
  };

  // What is on the schedule for the term this adds to (read only while the
  // pop-up is showing): "On schedule" in the button's place, and the check
  // before an add (add-check.js).
  const mySchedule = useTermSchedule(signedIn ? user.uid : null, TERM.code, { enabled: !!visible && !onRemove });

  // Asks first when the class meets at the same time as one already on the
  // schedule, or is full, closed or wait-listed.
  const addSecToSchedule = (sec) => {
    if (!signedIn || actionBusy) return;
    const warning = addWarning(sec, mySchedule.sections, `${course.code} Sec ${sec.section_number}`);
    if (!warning) {
      doAddSec(sec);
      return;
    }
    showAlert(warning.title, warning.message, [
      { text: 'Cancel', style: 'cancel' },
      { text: warning.confirm, onPress: () => doAddSec(sec) },
    ]);
  };

  const doAddSec = async (sec) => {
    if (!signedIn || actionBusy) return;
    setActionBusy(true);
    const res = await addSectionToSchedule(user.uid, TERM.code, sec.class_number);
    setActionBusy(false);
    if (res?.added) {
      const termCode = TERM.code;
      toast.show({
        message: `${course.code} Sec ${sec.section_number} added to your ${TERM.label} schedule.`,
        actionLabel: 'Undo',
        onAction: async () => {
          const undone = await removeSectionFromSchedule(user.uid, termCode, sec.class_number);
          if (!undone) showAlert("Couldn't undo", 'The section is still on your schedule. Remove it on the Schedule tab.');
        },
      });
    } else if (res?.already) {
      toast.show({ message: 'This section is already on your schedule.' });
    } else if (res?.full) {
      showAlert('Schedule full', 'A schedule holds at most 40 sections.');
    } else {
      showAlert('Save failed', 'Could not update your schedule. Please try again.');
    }
  };

  // Score a section based on user's scheduling preferences (higher = better match)
  const scoreSection = (sec) => {
    let score = 0;
    const days = sec.meeting_days || '';
    const timeStart = sec.meeting_time_start || '';

    // Time preference
    if (prefs.timePreference && timeStart) {
      const hour = parseInt(timeStart);
      const isPM = timeStart.includes('PM') && hour !== 12;
      const h24 = isPM ? hour + 12 : (timeStart.includes('AM') && hour === 12 ? 0 : hour);
      if (prefs.timePreference === 'early' && h24 < 12) score += 3;
      if (prefs.timePreference === 'night' && h24 >= 10) score += 3;
      if (prefs.timePreference === 'middle' && h24 >= 10 && h24 < 15) score += 3;
    }

    // Week shape
    if (prefs.weekShape && days) {
      if (prefs.weekShape === 'mwf' && /Mo|We|Fr/.test(days)) score += 2;
      if (prefs.weekShape === 'tuth' && /Tu|Th/.test(days)) score += 2;
      if (prefs.weekShape === 'fewest' && /Tu|Th/.test(days) && !/Mo|We|Fr/.test(days)) score += 2;
      if (prefs.weekShape === 'spread' && /Mo|We|Fr/.test(days)) score += 1;
    }

    // Campus
    // Only a section known to be on the preferred Chicago campus counts. A
    // Rome, online or off-campus section, or a room that does not say, is on
    // neither.
    if (prefs.campus && prefs.campus !== 'either') {
      const campus = sectionCampusOf(sec, buildings);
      if (prefs.campus === 'lsc' && campus === 'LSC') score += 1;
      if (prefs.campus === 'wtc' && campus === 'WTC') score += 1;
    }

    // How well it matches what the student told us, before the open-seat
    // bonus: "Recommended for you" goes by this alone.
    const match = score;

    // Open seats bonus (ordering only)
    const hasEnroll = sec.enrollment_cap > 0;
    const statusText = (sec.status || '').toLowerCase();
    if (hasEnroll && sec.enrollment_total < sec.enrollment_cap) score += 1;
    else if (!hasEnroll && !statusText.includes('closed')) score += 1;

    return { score, match };
  };

  // The list holds only sections this student may register for: Rome Center,
  // high-school and adult-program sections are reserved for those students.
  // A single section opened from the schedule is always shown.
  const kind = useStudentKind(TERM.code);
  const hidden = singleSection ? { total: 0, text: '' } : hiddenSummary(sections, kind);

  // Sort and tag sections
  const sortedSections = singleSection ? [singleSection] : sectionsFor(sections, kind).map(sec => {
    const { score, match } = scoreSection(sec);
    return { ...sec, _prefScore: score, _prefMatch: match };
  }).sort((a, b) => b._prefScore - a._prefScore);

  // The best match to the student's own preferences, when they have set any.
  // With none set nothing is "recommended for you": it used to land on every
  // open section.
  const prefsSet = hasSchedulingPrefs(prefs);
  const topMatch = sortedSections.reduce((best, sec) => Math.max(best, sec._prefMatch || 0), 0);
  // Seat-count age for the list header; rows whose own count is older say so.
  const newestRead = newestReadAt(sortedSections);
  const listAge = seatAge(newestRead);
  const displaySections = sortedSections;

  useEffect(() => {
    if (!visible || !course) return;
    resolveRegistrationTerm(); // retries if the published terms weren't reachable earlier

    setSectionsFailed(false);
    if (singleSection) {
      fetchProfRatings([singleSection]);
    } else if (preSections && preSections.length > 0) {
      setSections(preSections);
      fetchProfRatings(preSections);
    } else {
      loadSections();
    }
  }, [visible, course, singleSection, TERM.code]);

  // The campus preference needs the buildings table to tell Lake Shore from
  // Water Tower. Until it loads, campus adds nothing to a section's match.
  const wantsCampus = prefs.campus === 'lsc' || prefs.campus === 'wtc';
  useEffect(() => {
    if (!visible || !wantsCampus || buildings.length) return undefined;
    let live = true;
    Promise.resolve()
      .then(() => fetchBuildings())
      .then((rows) => { if (live && Array.isArray(rows) && rows.length) setBuildings(rows); })
      .catch(() => {});
    return () => { live = false; };
  }, [visible, wantsCampus, buildings.length]);

  // Seat watches: load the user's watches for this term each time the modal
  // opens. fetchWatches returns [] on failure, so this never throws.
  // Skipped when controlled — the parent instance already owns the state.
  useEffect(() => {
    if (isControlled || !visible) return;
    if (!signedIn) { setOwnWatchedSet(new Set()); return; }
    let cancelled = false;
    fetchWatches(user.uid, TERM.code).then((watches) => {
      if (!cancelled) {
        setOwnWatchedSet(new Set((watches || []).map((w) => String(w.class_number))));
      }
    });
    return () => { cancelled = true; };
  }, [isControlled, visible, signedIn, user, TERM.code]);

  // Optimistic bell flip, reverted with an alert if the write fails.
  const ownToggleWatch = async (sec) => {
    if (!signedIn) return; // bell is rendered disabled for anonymous users
    const classNum = String(sec.class_number);
    const wasWatching = ownWatchedSet.has(classNum);
    const applyWatching = (nowWatching) => {
      setOwnWatchedSet((prev) => {
        const next = new Set(prev);
        if (nowWatching) next.add(classNum); else next.delete(classNum);
        return next;
      });
    };
    applyWatching(!wasWatching);
    const res = wasWatching
      ? await removeWatch(user.uid, classNum)
      : await addWatch(user.uid, TERM.code, classNum);
    if (!res) {
      applyWatching(wasWatching); // revert
      showAlert('Watch update failed', 'Could not update your seat watch. Please try again.');
    }
  };
  const toggleWatch = isControlled ? watchState.toggleWatch : ownToggleWatch;

  // Fill-speed stats: the course prop may come from the local sqlite cache
  // WITHOUT fill_stats. Fetch the Firestore-mapped course once per open to get
  // it. Fire-and-forget — the modal never blocks on this; no stats, no banner.
  useEffect(() => {
    if (!visible || !course) return;
    if (course.fill_stats !== undefined) {
      setFillStats(course.fill_stats);
      return;
    }
    setFillStats(undefined);
    let cancelled = false;
    fetchCourseDetail(course.code)
      .then((detail) => {
        if (!cancelled) setFillStats((detail && detail.fill_stats) || null);
      })
      .catch(() => {
        if (!cancelled) setFillStats(null);
      });
    return () => { cancelled = true; };
  }, [visible, course]);

  // Adapt the legacy snake_case row to fillWarning's field names.
  const fillNotice = fillWarning(
    fillStats ? { class: fillStats.class, capChanged: fillStats.cap_changed === true } : null,
    classYear,
    { isHonors, isAthlete }
  );

  // The specific version of that warning: this course's fill history against
  // the day and time this student's own window opens. When it has something
  // to say it replaces the general notice above.
  const windowRisk = windowFillRisk(fillStatsFromRow(fillStats), regWindow);
  const riskNeedsBackup = !!windowRisk && windowRisk.level !== 'open';

  const loadSections = async () => {
    setSectionsLoading(true);
    setSectionsFailed(false);
    try {
      const data = await getCourseSections(TERM.code, course.code); // null = read failed
      setSections(data || []);
      setSectionsFailed(data === null);
      if (data && data.length > 0) fetchProfRatings(data);
    } catch (e) {
      setSections([]);
      setSectionsFailed(true);
    }
    setSectionsLoading(false);
  };

  const fetchProfRatings = async (secs) => {
    const instructors = [...new Set(secs.map(s => s.instructor).filter(Boolean))];
    for (const name of instructors) {
      if (profRatings[name]) continue;
      const rating = await getInstructorRating(name);
      if (rating) setProfRatings(prev => ({ ...prev, [name]: rating }));
    }
  };

  if (!course) return null;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View accessibilityViewIsModal style={s.overlay}>
        <View style={s.modal}>
          {/* Header */}
          <View style={s.header}>
            <View style={{ flex: 1 }}>
              <Text style={s.courseCode}>{course.code}</Text>
              <Text style={s.courseName}>{course.name}</Text>
              {course.credits ? (
                <Text style={s.credits}>{course.credits} credit{course.credits !== 1 ? 's' : ''}</Text>
              ) : null}
            </View>
            <TouchableOpacity onPress={onClose} style={s.closeBtn} hitSlop={slopTo(32)} accessibilityLabel="Close course details">
              <Ionicons name="close" size={20} color="#666" />
            </TouchableOpacity>
          </View>

          {/* Fill history against this student's registration window */}
          {windowRisk ? (
            <WindowRiskBanner risk={windowRisk} termLabel={registrationTermLabel(regWindow.termCode)}>
              {riskNeedsBackup ? (
                <TouchableOpacity
                  style={s.backupsBtn}
                  onPress={() => setBackupsVisible(true)}
                  accessibilityRole="button"
                >
                  <Text style={s.backupsBtnText}>See backups</Text>
                </TouchableOpacity>
              ) : null}
            </WindowRiskBanner>
          ) : fillNotice ? (
            fillNotice.level === 'info' ? (
              <View style={s.fillInfoRow}>
                <Ionicons name="flash-outline" size={13} color={STONE} />
                <Text style={s.fillInfoLine}>{fillNotice.text}</Text>
              </View>
            ) : (
              <View style={[s.fillBanner, fillNotice.level === 'high' ? s.fillBannerHigh : s.fillBannerWarn]}>
                <Ionicons
                  name="flash"
                  size={14}
                  color={fillNotice.level === 'high' ? DANGER.fg : WARN.fg}
                  style={{ marginTop: 2 }}
                />
                <Text
                  style={[
                    s.fillBannerText,
                    fillNotice.level === 'high' ? s.fillBannerTextHigh : s.fillBannerTextWarn,
                  ]}
                >
                  {fillNotice.text}
                </Text>
              </View>
            )
          ) : null}

          {/* Add to Plan (F-P2/F-P3): course-level, any future semester */}
          {signedIn && !singleSection ? (
            <View style={s.planWrap}>
              <TouchableOpacity
                style={s.planBtn}
                onPress={() => setPlanPicker(!planPicker)}
                accessibilityLabel="Add to plan"
              >
                <View style={s.planBtnInner}>
                  <Ionicons name="calendar-outline" size={15} color={MAROON} />
                  <Text style={s.planBtnText}>Add to Plan</Text>
                  <Ionicons name={planPicker ? 'chevron-up' : 'chevron-down'} size={13} color={MAROON} />
                </View>
              </TouchableOpacity>
              {planPicker ? (
                <View style={s.planChips}>
                  {planSemesters(graduationYear).map((sem) => (
                    <TouchableOpacity
                      key={sem.code}
                      style={s.planChip}
                      onPress={() => addToPlan(sem.code, sem.label)}
                      disabled={actionBusy}
                      accessibilityLabel={`Plan for ${sem.label}`}
                    >
                      <Text style={s.planChipText}>{sem.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </View>
          ) : null}

          {course.description ? (
            <Text style={s.description}>{course.description}</Text>
          ) : null}

          <View style={s.divider} />

          {/* Sections */}
          <Text style={s.termLabel}>
            {singleSection ? `Section ${singleSection.section_number} · ${termLabel || TERM.label}` : `${TERM.label} Sections`}
          </Text>
          {displaySections.length > 0 ? (
            <Text style={[s.seatNote, listAge?.stale && s.seatNoteStale]}>
              {listAge ? `${listAge.label}${listAge.stale ? ', may have changed' : ''}. ` : ''}
              Confirm in LOCUS before you register.
            </Text>
          ) : null}

          <ScrollView style={s.sectionsList} showsVerticalScrollIndicator={false}>
            {sectionsLoading ? (
              <ActivityIndicator size="large" color={MAROON} style={{ marginTop: 24 }} />
            ) : displaySections.length > 0 ? (
              displaySections.map((sec, i) => {
                const hasEnrollment = sec.enrollment_cap > 0;
                const statusText = (sec.status || '').toLowerCase();
                const isClosed = statusText.includes('closed');
                const isWaitList = statusText.includes('wait');
                const spotsLeft = hasEnrollment ? sec.enrollment_cap - sec.enrollment_total : null;
                const isFull = hasEnrollment ? spotsLeft <= 0 : isClosed;

                let badgeLabel, badgeStyle;
                if (hasEnrollment) {
                  if (isFull) { badgeLabel = 'FULL'; badgeStyle = s.badgeFull; }
                  else if (spotsLeft <= 5) { badgeLabel = `${spotsLeft} spots`; badgeStyle = s.badgeLow; }
                  else { badgeLabel = `${spotsLeft} spots`; badgeStyle = s.badgeOpen; }
                } else {
                  if (isClosed) { badgeLabel = 'Closed'; badgeStyle = s.badgeFull; }
                  else if (isWaitList) { badgeLabel = 'Wait List'; badgeStyle = s.badgeLow; }
                  else { badgeLabel = 'Open'; badgeStyle = s.badgeOpen; }
                }

                const prof = sec.instructor ? profRatings[sec.instructor] : null;
                const isRecommended = !singleSection && prefsSet && topMatch > 0 && sec._prefMatch >= topMatch;
                const onSchedule = mySchedule.ids.has(String(sec.class_number));
                // Bell only for sections explicitly not open (Closed / Wait List).
                const canBellWatch = isClosed || isWaitList;
                const isWatched = watchedSet.has(String(sec.class_number));

                return (
                  <TouchableOpacity
                    key={sec.id || sec.class_number || i}
                    style={[s.sectionCard, isFull && s.sectionCardFull, isRecommended && s.sectionCardRecommended]}
                    onPress={() => !singleSection && setSelectedSection(sec)}
                    activeOpacity={singleSection ? 1 : 0.7}
                  >
                    {isRecommended && (
                      <View style={s.recommendedBadge}>
                        <Text style={s.recommendedText}>Recommended for you</Text>
                      </View>
                    )}
                    {/* Top row: section + badges (F-HI4: top-rated prof flag) */}
                    <View style={s.sectionTop}>
                      <Text style={s.sectionNum}>
                        Section {sec.section_number}
                        {sec.class_number ? <Text style={s.classNumber}>  Class number {sec.class_number}</Text> : null}
                      </Text>
                      <View style={s.badgeRow}>
                        {prof && prof.rating >= 4 ? (
                          <View style={s.topProfBadge}>
                            <View style={s.topProfBadgeInner}>
                              <Ionicons name="star" size={10} color={WARN.fg} />
                              <Text style={s.topProfBadgeText}>Top prof</Text>
                            </View>
                          </View>
                        ) : null}
                        <View style={[s.badge, badgeStyle]}>
                          <Text style={s.badgeText}>{badgeLabel}</Text>
                        </View>
                      </View>
                    </View>

                    {/* Schedule */}
                    {(sec.meeting_days || sec.meeting_time_start) ? (
                      <View style={s.infoRow}>
                        <Ionicons name="time-outline" size={14} color="#8A8177" style={s.infoIconGlyph} />
                        <Text style={s.infoText}>
                          {sec.meeting_days}{sec.meeting_time_start ? `  ${sec.meeting_time_start} - ${sec.meeting_time_end}` : ''}
                        </Text>
                      </View>
                    ) : null}

                    {/* Location — room strings often embed the building name
                        ("Dumbach Hall-Room 227"), so don't print it twice. */}
                    {whereLine(sec) ? (
                      <View style={s.infoRow}>
                        <Ionicons name="location-outline" size={14} color="#8A8177" style={s.infoIconGlyph} />
                        <Text style={s.infoText}>{whereLine(sec)}</Text>
                      </View>
                    ) : null}

                    {/* Who may enroll (LOCUS "Enrollment Requirements") and the
                        section's class notes. The list keeps notes short; the
                        single-section view shows them whole. */}
                    {requirementsLine(sec) ? (
                      <View style={[s.infoRow, s.infoRowTop]}>
                        <Ionicons name="lock-closed-outline" size={14} color={STONE} style={s.infoIconGlyph} />
                        <Text style={s.infoText}>{requirementsLine(sec)}</Text>
                      </View>
                    ) : null}
                    {sec.notes ? (
                      <View style={[s.infoRow, s.infoRowTop]}>
                        <Ionicons name="document-text-outline" size={14} color={STONE} style={s.infoIconGlyph} />
                        <Text style={s.infoText} numberOfLines={singleSection ? undefined : 3}>{sec.notes}</Text>
                      </View>
                    ) : null}

                    {/* Enrollment */}
                    <View style={s.infoRow}>
                      <Ionicons name="people-outline" size={14} color="#8A8177" style={s.infoIconGlyph} />
                      <Text style={s.infoText}>
                        {hasEnrollment
                          ? `${sec.enrollment_total} / ${sec.enrollment_cap} enrolled${spotsLeft > 0 ? `  •  ${spotsLeft} seats open` : ''}`
                          : sec.status || 'Enrollment TBD'}
                      </Text>
                    </View>
                    {/* This section's count is older than the list's newest
                        (its last read failed): say so on the row. */}
                    {(() => {
                      if (sec.enrollment_read_at === newestRead) return null;
                      const age = seatAge(sec.enrollment_read_at);
                      return age && age.stale && hasEnrollment ? (
                        <Text style={s.staleSeats}>{age.label}, may have changed</Text>
                      ) : null;
                    })()}

                    {/* Enrollment + waitlist trend (single-section view only —
                        F-QW1 sparkline / F-HI3 waitlist movement) */}
                    {singleSection && Array.isArray(sec.recent_history) && sec.recent_history.length > 1 ? (
                      <TrendChart history={sec.recent_history} />
                    ) : null}

                    {/* Quick add to the registration-term schedule (F-P3).
                        Hidden when opened FROM the schedule (onRemove) — the
                        section is already there; adding only alerts. */}
                    {signedIn && !onRemove && onSchedule ? (
                      <View
                        style={s.onScheduleRow}
                        accessible
                        accessibilityLabel={`Section ${sec.section_number} is on your ${TERM.label} schedule`}
                      >
                        <Ionicons name="checkmark-circle" size={16} color={OK.fg} />
                        <Text style={s.onScheduleText}>On your {TERM.label} schedule</Text>
                      </View>
                    ) : signedIn && !onRemove ? (
                      <TouchableOpacity
                        style={s.schedAddBtn}
                        onPress={() => addSecToSchedule(sec)}
                        disabled={actionBusy}
                        accessibilityLabel={`Add section ${sec.section_number} to schedule`}
                      >
                        <View style={s.btnInner}>
                          <Ionicons name="add" size={14} color="#FFFFFF" />
                          <Text style={s.schedAddBtnText}>Add to schedule</Text>
                        </View>
                      </TouchableOpacity>
                    ) : null}

                    {/* Seat watch bell (Closed / Wait List sections only) */}
                    {canBellWatch ? (
                      <TouchableOpacity
                        style={[s.watchBtn, isWatched && s.watchBtnActive, !signedIn && s.watchBtnDisabled]}
                        hitSlop={slopTo(44, 24)}
                        onPress={() => toggleWatch(sec)}
                        disabled={!signedIn}
                        accessibilityLabel={isWatched ? 'Stop watching for open seats' : 'Watch for open seats'}
                      >
                        <View style={s.btnInner}>
                          <Ionicons
                            name={isWatched ? 'notifications' : 'notifications-outline'}
                            size={13}
                            color={isWatched ? '#FFFFFF' : MAROON}
                          />
                          <Text style={[s.watchBtnText, isWatched && s.watchBtnTextActive]}>
                            {isWatched ? 'Watching' : 'Watch for seats'}
                          </Text>
                        </View>
                      </TouchableOpacity>
                    ) : null}

                    {/* Remove from schedule (single-section view opened from the grid) */}
                    {onRemove && singleSection ? (
                      <TouchableOpacity
                        style={s.removeBtn}
                        onPress={() => onRemove(sec)}
                        accessibilityLabel="Remove from schedule"
                      >
                        <View style={s.btnInner}>
                          <Ionicons name="trash-outline" size={13} color={DANGER.fg} />
                          <Text style={s.removeBtnText}>Remove from schedule</Text>
                        </View>
                      </TouchableOpacity>
                    ) : null}

                    {/* Professor + rating (via the ratings.js source adapter) */}
                    {sec.instructor ? (
                      <View style={s.profSection}>
                        <Text style={s.profName}>{sec.instructor}</Text>
                        {prof && prof.rating ? (
                          <View style={s.profStats}>
                            <View style={[s.ratingBadge, {
                              backgroundColor: prof.rating >= 4 ? '#2d6a4f' : prof.rating >= 3 ? '#d97706' : '#C62828'
                            }]}>
                              <View style={s.btnInner}>
                                <Ionicons name="star" size={10} color="#FFFFFF" />
                                <Text style={s.ratingBadgeText}>{prof.rating.toFixed(1)}</Text>
                              </View>
                            </View>
                            {prof.wouldTakeAgainPercent > 0 ? (
                              <Text style={s.profStat}>{Math.round(prof.wouldTakeAgainPercent)}% would take again</Text>
                            ) : null}
                            {prof.difficulty ? (
                              <Text style={s.profStat}>Diff: {prof.difficulty.toFixed(1)}</Text>
                            ) : null}
                            {prof.numRatings ? (
                              <Text style={s.profStatLight}>{prof.numRatings} ratings</Text>
                            ) : null}
                          </View>
                        ) : (
                          <Text style={s.profStatLight}>{noRatingCopy()}</Text>
                        )}
                      </View>
                    ) : null}
                  </TouchableOpacity>
                );
              })
            ) : sectionsFailed ? (
              <ErrorState
                title="Couldn't load sections"
                message="Check your connection, then try again."
                onRetry={loadSections}
              />
            ) : (
              <View style={s.empty}>
                <Text style={s.emptyTitle}>{hidden.total > 0 ? 'No sections you can take' : 'No sections found'}</Text>
                {hidden.total > 0 ? null : (
                  <Text style={s.emptyHint}>This course may not be offered in {TERM.label}</Text>
                )}
              </View>
            )}
            {!sectionsLoading && hidden.total > 0 ? (
              <Text style={s.hiddenNote}>
                {hidden.text} To see them, change "Which classes I can take" in Profile.
              </Text>
            ) : null}
            {/* Attribution — once per modal, only when a rating rendered */}
            {displaySections.some((sec) => sec.instructor && profRatings[sec.instructor]?.rating) ? (
              <Text style={s.ratingsAttribution}>{ratingsAttribution()}</Text>
            ) : null}
            {/* Report a problem (#17) — pre-tagged with the course code */}
            {!singleSection ? (
              <TouchableOpacity
                onPress={() => setFeedbackVisible(true)}
                accessibilityLabel={`Report a problem with ${course.code}`}
              >
                <Text style={s.reportLink}>Something wrong with this course's data? Report it</Text>
              </TouchableOpacity>
            ) : null}
            <View style={{ height: 30 }} />
          </ScrollView>
        </View>
        {/* This modal covers the app's own toast host: show toasts here too. */}
        <ToastHost bottom={28} />
      </View>

      <FeedbackModal
        visible={feedbackVisible}
        onClose={() => setFeedbackVisible(false)}
        context={`course ${course.code}`}
      />

      {/* Single section detail — opened by tapping a section card */}
      {course && backupsVisible ? (
        <BackupsPanel
          visible={backupsVisible}
          course={course}
          sections={singleSection ? null : sections}
          term={TERM}
          onClose={() => setBackupsVisible(false)}
          onOpenCourse={setBackupCourse}
        />
      ) : null}
      {backupCourse ? (
        <CourseDetailModal
          visible
          course={backupCourse}
          onClose={() => setBackupCourse(null)}
        />
      ) : null}
      {selectedSection && (
        <CourseDetailModal
          visible={!!selectedSection}
          course={fillStats !== undefined ? { ...course, fill_stats: fillStats } : course}
          section={selectedSection}
          watchState={{ watchedSet, toggleWatch }}
          onClose={() => setSelectedSection(null)}
        />
      )}
    </Modal>
  );
};

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  modal: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    minHeight: SCREEN_HEIGHT * 0.7,
    maxHeight: SCREEN_HEIGHT * 0.92,
    paddingTop: 20,
    paddingHorizontal: 20,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  courseCode: {
    fontFamily: FONT_SEMI,
    fontSize: 28,
    color: MAROON,
  },
  courseName: {
    fontFamily: FONT,
    fontSize: 18,
    color: '#333',
    marginTop: 2,
  },
  credits: {
    fontFamily: FONT,
    fontSize: 14,
    color: STONE,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: '#F0F0F0',
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: 12,
  },
  closeBtnText: { fontSize: 14, fontWeight: 'bold', color: '#555' },
  description: {
    fontFamily: FONT,
    fontSize: 14,
    color: '#666',
    lineHeight: 20,
    marginTop: 8,
  },

  // Fill-speed warning banner
  fillBanner: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 6,
    borderRadius: 10,
    paddingVertical: 8,
    paddingHorizontal: 12,
    marginTop: 10,
  },
  fillBannerHigh: { backgroundColor: DANGER.bg },
  fillBannerWarn: { backgroundColor: WARN.bg },
  fillBannerText: {
    fontFamily: FONT_SEMI,
    fontSize: 15,
    lineHeight: 20,
  },
  fillBannerTextHigh: { color: DANGER.fg },
  fillBannerTextWarn: { color: WARN.fg },
  backupsBtn: {
    alignSelf: 'flex-start',
    minHeight: 44,
    justifyContent: 'center',
    marginTop: 8,
    paddingHorizontal: 16,
    borderRadius: 8,
    backgroundColor: MAROON,
  },
  backupsBtnText: {
    fontFamily: FONT_SEMI,
    fontSize: 16,
    color: SURFACE,
  },
  fillInfoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    marginTop: 8,
  },
  fillInfoLine: {
    flex: 1,
    fontFamily: FONT,
    fontSize: 14,
    color: STONE,
  },
  // Icon+text pair inside pill buttons/badges
  btnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  infoIconGlyph: {
    width: 22,
    marginTop: 1,
  },
  divider: {
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
    marginVertical: 12,
  },
  termLabel: {
    fontFamily: FONT_SEMI,
    fontSize: 20,
    color: MAROON,
    marginBottom: 10,
  },
  // Seat-count age + "confirm in LOCUS" (sans: it carries a time).
  hiddenNote: { fontSize: 13, color: STONE, marginTop: 12, lineHeight: 18 },
  seatNote: { fontSize: 13, color: STONE, marginTop: -4, marginBottom: 10, lineHeight: 18 },
  seatNoteStale: { color: WARN.fg },
  staleSeats: { fontSize: 13, color: WARN.fg, marginTop: 2, marginLeft: 22 },
  sectionsList: {
    flex: 1,
  },

  // Section card
  sectionCard: {
    backgroundColor: '#FAFAFA',
    borderWidth: 1,
    borderColor: '#E8E8E8',
    borderRadius: 12,
    padding: 14,
    marginBottom: 12,
  },
  sectionCardFull: { opacity: 0.5 },
  sectionCardRecommended: {
    borderColor: MAROON,
    borderWidth: 2,
    backgroundColor: '#FFF8FA',
  },
  recommendedBadge: {
    alignSelf: 'flex-start',
    backgroundColor: MAROON,
    borderRadius: 10,
    paddingVertical: 2,
    paddingHorizontal: 10,
    marginBottom: 8,
  },
  recommendedText: {
    fontSize: 12,
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  sectionTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  onScheduleRow: { flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 8, minHeight: 28 },
  onScheduleText: { fontSize: 14, fontWeight: '600', color: OK.fg },
  // The number LOCUS asks for, beside the section it belongs to.
  classNumber: { fontFamily: FONT, fontSize: 15, color: STONE },
  sectionNum: {
    fontFamily: FONT_SEMI,
    fontSize: 17,
    color: '#333',
  },
  badge: { borderRadius: 10, paddingVertical: 2, paddingHorizontal: 8 },
  badgeOpen: { backgroundColor: OK.bg },
  badgeLow: { backgroundColor: WARN.bg },
  badgeFull: { backgroundColor: DANGER.bg },
  badgeText: {
    fontSize: 12,
    fontWeight: 'bold',
    color: '#333',
  },

  // Seat watch bell
  watchBtn: {
    alignSelf: 'flex-start',
    marginTop: 2,
    marginBottom: 4,
    borderRadius: 14,
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: MAROON,
    backgroundColor: '#FFFFFF',
  },
  watchBtnActive: { backgroundColor: MAROON },
  watchBtnDisabled: { opacity: 0.4 },
  watchBtnText: { fontFamily: FONT_MED, fontSize: 14, color: MAROON },
  watchBtnTextActive: { color: '#FFFFFF' },

  // Section badges row (status + F-HI4 top-prof)
  badgeRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  topProfBadge: {
    backgroundColor: WARN.bg,
    borderRadius: 10,
    paddingVertical: 2,
    paddingHorizontal: 8,
  },
  topProfBadgeInner: { flexDirection: 'row', alignItems: 'center', gap: 3 },
  topProfBadgeText: {
    fontSize: 13, color: WARN.fg,
  },
  // Remove from schedule (schedule-opened single-section view)
  removeBtn: {
    alignSelf: 'flex-start',
    marginTop: 2,
    marginBottom: 4,
    borderRadius: 14,
    paddingVertical: 3,
    paddingHorizontal: 10,
    borderWidth: 1,
    borderColor: DANGER.fg,
    backgroundColor: '#FFFFFF',
  },
  removeBtnText: { fontFamily: FONT_MED, fontSize: 14, color: DANGER.fg },

  // Quick add-to-schedule (F-P3)
  schedAddBtn: {
    alignSelf: 'flex-start',
    marginTop: 2,
    marginBottom: 4,
    borderRadius: 14,
    paddingVertical: 3,
    paddingHorizontal: 10,
    backgroundColor: MAROON,
  },
  schedAddBtnText: {
    fontFamily: FONT_MED, fontSize: 14, color: '#FFFFFF',
  },

  // Report a problem (#17)
  reportLink: {
    fontFamily: FONT, fontSize: 14, color: MAROON,
    textDecorationLine: 'underline', textAlign: 'center', marginTop: 14,
  },

  // Add to Plan (F-P2/F-P3)
  planWrap: { marginTop: 6, marginBottom: 2 },
  planBtn: {
    alignSelf: 'flex-start',
    borderRadius: 14,
    paddingVertical: 4,
    paddingHorizontal: 12,
    borderWidth: 1,
    borderColor: MAROON,
  },
  planBtnInner: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  planBtnText: {
    fontFamily: FONT_MED, fontSize: 15, color: MAROON,
  },
  planChips: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 8 },
  planChip: {
    backgroundColor: MAROON_WASH,
    borderWidth: 1,
    borderColor: '#E8CDD9',
    borderRadius: 12,
    paddingVertical: 4,
    paddingHorizontal: 10,
    marginRight: 6,
    marginBottom: 6,
  },
  planChipText: {
    fontFamily: FONT_SEMI, fontSize: 14, color: MAROON, 
  },

  // Info rows
  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  infoRowTop: { alignItems: 'flex-start' }, // text that can wrap: glyph stays on the first line
  infoIcon: {
    fontSize: 14,
    width: 24,
  },
  infoText: {
    fontFamily: FONT,
    fontSize: 15,
    color: '#444',
    flex: 1,
  },

  // Professor
  profSection: {
    marginTop: 8,
    paddingTop: 8,
    borderTopWidth: 1,
    borderTopColor: '#F0F0F0',
  },
  profName: {
    fontFamily: FONT_SEMI,
    fontSize: 16,
    color: MAROON,
  },
  profStats: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 8,
    marginTop: 4,
  },
  ratingBadge: {
    borderRadius: 6,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  ratingBadgeText: {
    fontFamily: FONT_SEMI,
    fontSize: 14,
    color: '#FFFFFF',
  },
  profStat: {
    fontSize: 13,
    color: '#555',
  },
  profStatLight: {
    fontSize: 13,
    color: STONE,
    marginTop: 2,
  },
  ratingsAttribution: {
    fontSize: 12,
    color: STONE,
    textAlign: 'center',
    marginTop: 4,
    fontStyle: 'italic',
  },

  // Empty
  empty: { alignItems: 'center', paddingTop: 30 },
  emptyTitle: {
    fontFamily: FONT,
    fontSize: 18,
    color: STONE,
  },
  emptyHint: {
    fontFamily: FONT,
    fontSize: 14,
    color: STONE,
    marginTop: 4,
  },
});

export default CourseDetailModal;
