import React, { useState, useEffect, useRef, useCallback, useMemo } from 'react';
import { View, Text, TouchableOpacity, Modal, ScrollView, TextInput, ActivityIndicator, StyleSheet, Platform, StatusBar, Switch, FlatList } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { useAppContext } from '../AppContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { signOut, reauthenticate, deleteCurrentAccount } from '../auth';
import { fetchPrograms, fetchCourses, addUserCourse, removeUserCourse, saveUserProfile, fetchEnrichedRecommendations, fetchQuizFocusAreas, setUserLocation, deleteAllUserData } from '../firestore-data';
import { eraseAccountData, deletionErrorMessage, setDeletingAccount } from '../account-deletion';
import { PENDING_SIGNUP_KEY, forgetPendingCourse, settleRetry } from '../signup-save';
import { SAVED_EVENTS_KEY } from '../saved-events';
import {
  LEAVE_BY_PREF_KEY, useLeaveBy, setLeaveByEnabled, ensureNotificationPermission, leaveByStatusLine,
} from '../leave-by-reminders';
import {
  CALENDAR_PREF_KEY, useCalendarSync, setCalendarSyncEnabled, ensureCalendarPermission,
  calendarStatusLine, calendarSupported,
} from '../calendar-sync';
import { LEAD_MINUTES } from '../leave-by';
import { WALK_TIMES_KEY } from '../walk-times';
import { geocodeAddress, suggestAddresses } from '../campus-api';
import showAlert from '../alert';
import { canEditProfile, programEdit, minorToggleEdit, priorityEdit } from '../profile-edits';
import { filterCourses, setCourseSelected } from '../course-list';
import { afterModalDismiss } from '../modal-sequencing';
import { STONE, INK, DANGER, FONT_SEMI, FONT, FONT_MED, MAROON, SURFACE } from '../theme';
import { slopTo } from '../components/ui/hitSlop';
import { RegistrationWindowBlock, RegistrationWindowPanel } from '../components/RegistrationWindow';
import { REGISTRATION_WINDOW_KEY } from '../registration-window-store';
import { SEAT_ALERTS_PAUSED_KEY } from '../seat-alerts-pause';
import { STUDENT_KIND_KEY } from '../student-kind';
import StudentKindBlock from '../components/StudentKindBlock';

const STATUSBAR_HEIGHT = Platform.OS === 'ios' ? 50 : StatusBar.currentHeight || 24;

// What this phone keeps for an account, removed when the account is deleted:
// Search's recent searches, any signup details still waiting to save, the
// campus events added to "my day", the leave-by reminders choice, the
// registration time they entered, whether seat alerts are paused, the
// walking times learned from Apple Maps, the calendar choice (the calendar
// itself stays on the phone: it is theirs), and which classes they can take.
const LOCAL_ACCOUNT_KEYS = [
  '@rambler_recent_searches', PENDING_SIGNUP_KEY, SAVED_EVENTS_KEY, LEAVE_BY_PREF_KEY,
  REGISTRATION_WINDOW_KEY, SEAT_ALERTS_PAUSED_KEY,
  WALK_TIMES_KEY, CALENDAR_PREF_KEY, STUDENT_KIND_KEY,
];
const clearAccountLocalData = () => AsyncStorage.multiRemove(LOCAL_ACCOUNT_KEYS);

// Every switch on this screen: grey when off, maroon when on.
const SWITCH_TRACK = { false: '#D8D8D8', true: MAROON };

// One row of the Courses Taken list. Memoized: with ~2,000 courses a tap
// must re-render the row that changed, not the whole list.
const TakenCourseRow = React.memo(({ course, selected, onPress }) => (
  <TouchableOpacity
    style={[s.listItem, selected && s.listItemSelected]}
    onPress={() => { onPress(course); }}
  >
    <Text style={[s.listItemCode, selected && s.listItemTextSelected]}>
      {course.code}
    </Text>
    <Text style={[s.listItemText, selected && s.listItemTextSelected]}>
      {course.name}
    </Text>
  </TouchableOpacity>
));

const ProfileScreen = ({ visible, onClose }) => {
  const {
    user, selectedProgram, setSelectedProgram, selectedProgram2, setSelectedProgram2,
    selectedMinors, setSelectedMinors, selectedCourses, setSelectedCourses, graduationYear,
    classYear, quizResults, selectedFocus, setSelectedFocus,
    isHonors, setIsHonors, isAthlete, setIsAthlete,
    userLocations, setUserLocations,
    dataSaleOptOut, setDataSaleOptOut,
    profileStatus, retryProfileRestore,
  } = useAppContext();

  const isUndecided = !selectedProgram || selectedProgram.id === 'undecided';
  const [mode, setMode] = useState('profile'); // 'profile', 'selectProgram', 'selectMinor', 'selectCourses', 'deleteAccount'
  const [deletePassword, setDeletePassword] = useState('');
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState('');
  const [programs, setPrograms] = useState([]);
  const [minorsList, setMinorsList] = useState([]);
  const [courses, setCourses] = useState([]);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(false);
  const [recommendations, setRecommendations] = useState([]);
  const [recsLoading, setRecsLoading] = useState(false);
  const [focusAreas, setFocusAreas] = useState([]);
  const [focusLoading, setFocusLoading] = useState(false);
  // Home address (F-Q7): geocode -> users/{uid}/locations/Home (isPrimary).
  const savedHome = (userLocations || []).find((l) => l.is_primary) || null;
  const [addressInput, setAddressInput] = useState('');
  const [addressSaving, setAddressSaving] = useState(false);
  const [addressError, setAddressError] = useState(null);
  // Autofill suggestions while typing (debounced; seq ref drops stale replies).
  const [addressSuggestions, setAddressSuggestions] = useState([]);
  const suggestTimerRef = useRef(null);
  const suggestSeqRef = useRef(0);

  const navigation = useNavigation();

  const clearSuggestions = () => {
    suggestSeqRef.current += 1; // invalidate any in-flight lookup
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    setAddressSuggestions([]);
  };

  const handleAddressChange = (t) => {
    setAddressInput(t);
    setAddressError(null);
    const seq = ++suggestSeqRef.current;
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
    const q = t.trim();
    if (!q) {
      setAddressSuggestions([]);
      return;
    }
    suggestTimerRef.current = setTimeout(async () => {
      const rows = await suggestAddresses(q);
      if (seq !== suggestSeqRef.current) return; // stale — a newer keystroke won
      setAddressSuggestions(rows || []);
    }, 450);
  };

  // Tap a suggestion: save immediately with its coordinates (no geocode round-trip).
  const handlePickSuggestion = async (sug) => {
    if (addressSaving || !user) return;
    clearSuggestions();
    setAddressInput(sug.displayName);
    setAddressSaving(true);
    setAddressError(null);
    const res = await setUserLocation(user.uid, 'Home', sug.displayName, sug.latitude, sug.longitude, true);
    setAddressSaving(false);
    if (!res) {
      setAddressError('Save failed. Please try again.');
      return;
    }
    setUserLocations([
      { user_id: user.uid, label: 'Home', address: sug.displayName, latitude: sug.latitude, longitude: sug.longitude, is_primary: 1 },
      ...(userLocations || []).filter((l) => l.label !== 'Home'),
    ]);
    setAddressInput('');
  };

  const handleSaveAddress = async () => {
    const q = addressInput.trim();
    if (!q || addressSaving || !user) return;
    clearSuggestions();
    setAddressSaving(true);
    setAddressError(null);
    const geo = await geocodeAddress(q);
    if (!geo) {
      setAddressSaving(false);
      setAddressError("Couldn't find that address. Try adding street, city, and zip.");
      return;
    }
    const res = await setUserLocation(user.uid, 'Home', q, geo.latitude, geo.longitude, true);
    setAddressSaving(false);
    if (!res) {
      setAddressError('Save failed. Please try again.');
      return;
    }
    setUserLocations([
      { user_id: user.uid, label: 'Home', address: q, latitude: geo.latitude, longitude: geo.longitude, is_primary: 1 },
      ...(userLocations || []).filter((l) => l.label !== 'Home'),
    ]);
    setAddressInput('');
  };

  // Clear the debounce timer on unmount.
  useEffect(() => () => {
    if (suggestTimerRef.current) clearTimeout(suggestTimerRef.current);
  }, []);

  const initial = user?.displayName
    ? user.displayName.charAt(0).toUpperCase()
    : user?.email
    ? user.email.charAt(0).toUpperCase()
    : '?';

  // Load programs or courses when switching modes
  useEffect(() => {
    if (mode === 'selectProgram' && programs.length === 0) {
      setLoading(true);
      fetchPrograms('major').then(data => {
        setPrograms(data || []);
        setLoading(false);
      });
    }
    // Load enriched recommendations for undecided users
    if (mode === 'selectProgram' && isUndecided && quizResults?.code && user) {
      setRecsLoading(true);
      fetchEnrichedRecommendations(quizResults.code, user.uid, graduationYear || '')
        .then(data => setRecommendations(data || []))
        .catch(() => {})
        .finally(() => setRecsLoading(false));
    }
    if (mode === 'selectMinor' && minorsList.length === 0) {
      setLoading(true);
      fetchPrograms('minor').then(data => {
        setMinorsList(data || []);
        setLoading(false);
      });
    }
    if (mode === 'selectCourses' && courses.length === 0) {
      setLoading(true);
      fetchCourses().then(data => {
        setCourses(data || []);
        setLoading(false);
      });
    }
  }, [mode]);

  // Load focus areas for decided (non-undecided) major
  useEffect(() => {
    if (visible && !isUndecided && selectedProgram?.id && user) {
      setFocusLoading(true);
      fetchQuizFocusAreas(selectedProgram.id, user.uid)
        .then(data => setFocusAreas(data || []))
        .catch(() => {})
        .finally(() => setFocusLoading(false));
    }
  }, [visible, selectedProgram, user]);

  const signOutNow = () => {
    onClose();
    setMode('profile');
    // Signing out swaps the whole signed-in tree (this modal included) for the
    // login stack. Let the modal finish dismissing first: unmounting a native
    // Modal that is still presented is the iOS dead-overlay freeze (see
    // modal-sequencing.js).
    afterModalDismiss(() => { signOut().catch(() => {}); });
  };

  const handleSignOut = () => {
    showAlert('Sign out?', "You'll need your email and password to sign back in.", [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: signOutNow },
    ]);
  };

  const leaveDeletePanel = () => {
    if (deleteBusy) return;
    setMode('profile');
    setDeletePassword('');
    setDeleteError('');
  };

  // Password check and data deletion run with the panel open, so a failure
  // shows here. Deleting the sign-in waits for the modal to close: like
  // sign-out, it swaps the whole signed-in tree.
  const handleDeleteAccount = async () => {
    if (deleteBusy || !deletePassword) return;
    setDeleteBusy(true);
    setDeleteError('');
    setDeletingAccount(true); // background signup retries stand down
    const res = await eraseAccountData(deletePassword, user?.uid, {
      reauthenticate,
      settleBackgroundSaves: settleRetry,
      deleteAllUserData,
      clearLocalData: clearAccountLocalData,
    });
    setDeleteBusy(false);
    if (!res.ok) {
      setDeletingAccount(false);
      setDeleteError(deletionErrorMessage(res));
      return;
    }
    setDeletePassword('');
    onClose();
    setMode('profile');
    afterModalDismiss(async () => {
      try {
        await deleteCurrentAccount();
      } catch (e) {
        showAlert(
          'Account not fully deleted',
          "Your data was deleted, but your sign-in wasn't. Open Profile and choose Delete account again to finish.",
        );
      } finally {
        setDeletingAccount(false);
      }
    });
  };

  // Profile edits (major / minors / priority flags) share three rules:
  //  - blocked until the saved profile is in memory (profileStatus 'ready'),
  //    so an edit is never made on top of a profile that failed to load;
  //  - each sends ONLY the field it changes (profile-edits.js). Resending the
  //    whole in-memory profile is what used to blank out saved fields;
  //  - optimistic, but reverted with a message if the save doesn't land.
  const profileEditBlocked = () => {
    if (!user || canEditProfile(profileStatus)) return false;
    retryProfileRestore();
    showAlert(
      profileStatus === 'loading' ? 'Still loading your profile' : "Couldn't load your profile",
      profileStatus === 'loading'
        ? 'Give it a moment and try again.'
        : "Your saved profile hasn't loaded, so changes are paused to protect it. Check your connection and try again."
    );
    return true;
  };

  const saveProfileEdit = async (payload, revert) => {
    if (!user) return;
    let res = null;
    try {
      res = await saveUserProfile(user.uid, payload);
    } catch (e) {}
    if (!res) {
      revert();
      showAlert('Save failed', "That change wasn't saved. Check your connection and try again.");
    }
  };

  const handleSelectProgram = async (program) => {
    if (profileEditBlocked()) return;
    const previous = selectedProgram;
    setSelectedProgram(program);
    setMode('profile');
    await saveProfileEdit(programEdit(program), () => setSelectedProgram(previous));
  };

  const handleToggleMinor = async (minor) => {
    if (profileEditBlocked()) return;
    const previous = selectedMinors || [];
    const edit = minorToggleEdit(previous, minor);
    if (!edit) return; // at the minors cap
    setSelectedMinors(edit.updated);
    await saveProfileEdit(edit.payload, () => setSelectedMinors(previous));
  };

  const handleTogglePriority = async (flag, value) => {
    if (profileEditBlocked()) return;
    // Update context immediately so the Switch reflects the new state. The
    // flag is sent as a real boolean: `false` must be written explicitly to
    // toggle it OFF.
    const setFlag = flag === 'isHonors' ? setIsHonors : setIsAthlete;
    setFlag(value === true);
    await saveProfileEdit(priorityEdit(flag, value), () => setFlag(value !== true));
  };

  const handleToggleDataSale = async (optedOut) => {
    // Context immediately so the Switch reflects the choice, then persist the
    // minimal payload — include-when-provided means this can't disturb
    // programs/minors/flags under merge:true. Both true AND false are recorded
    // choices (turning the opt-out off re-permits selling), and the write
    // stamps dataSaleOptOutUpdatedAt server-side. The export side honors this
    // flag in backend/export-sale-data.js.
    setDataSaleOptOut(optedOut === true);
    try {
      if (user) {
        await saveUserProfile(user.uid, { dataSaleOptOut: optedOut === true });
      }
    } catch (e) {}
  };

  // Leave-by reminders: a choice kept on this phone (leave-by-reminders.js).
  // Turning it on asks for notification permission first; DeviceScheduleGate sees
  // the change and sets or cancels the reminders.
  const leaveBy = useLeaveBy();
  const leaveByOn = !!user && leaveBy.uid === user.uid && leaveBy.enabled;
  const leaveByLine = leaveByStatusLine(leaveBy.status);
  const [leaveByBusy, setLeaveByBusy] = useState(false);
  const handleToggleLeaveBy = async (value) => {
    if (!user || leaveByBusy) return;
    setLeaveByBusy(true);
    try {
      if (value && !(await ensureNotificationPermission())) {
        showAlert(
          'Notifications are off',
          'Turn on notifications for Rambler Registrar in your phone’s Settings, then switch this on again.'
        );
        return;
      }
      const stored = await setLeaveByEnabled(AsyncStorage, user.uid, value === true);
      if (!stored) showAlert('Could not save', 'Your choice could not be stored on this phone. Please try again.');
    } finally {
      setLeaveByBusy(false);
    }
  };

  // Classes in the phone's calendar: a choice kept on this phone
  // (calendar-sync.js). Turning it on asks to use the calendar first;
  // CalendarSyncGate sees the change and writes or removes the calendar.
  const calendarSync = useCalendarSync();
  const calendarOn = !!user && calendarSync.uid === user.uid && calendarSync.enabled;
  const calendarLine = calendarStatusLine(calendarSync.status);
  const [calendarBusy, setCalendarBusy] = useState(false);
  const handleToggleCalendar = async (value) => {
    if (!user || calendarBusy) return;
    setCalendarBusy(true);
    try {
      if (value && !(await ensureCalendarPermission())) {
        showAlert(
          'Calendar access is off',
          'Allow Rambler Registrar to use your calendar in your phone’s Settings, then switch this on again.'
        );
        return;
      }
      const stored = await setCalendarSyncEnabled(AsyncStorage, user.uid, value === true);
      if (!stored) showAlert('Could not save', 'Your choice could not be stored on this phone. Please try again.');
    } finally {
      setCalendarBusy(false);
    }
  };

  const handleSelectFocus = async (areaOrNull) => {
    // Context immediately (UI), then persist ONLY the focus id (B10) —
    // saveUserProfile is include-when-provided, so this minimal payload can't
    // disturb programs/minors/flags under merge:true. null explicitly clears
    // the stored selection ("Change").
    //
    // The save must NOT fail silently: the optimistic UI showed the focus as
    // chosen, so a swallowed failure looked saved but was gone on next launch
    // ("sometimes it doesn't save your focus"). On failure, revert and say so.
    const previous = selectedFocus;
    setSelectedFocus(areaOrNull);
    if (!user) return;
    let res = null;
    try {
      res = await saveUserProfile(user.uid, {
        selectedFocusId: areaOrNull ? String(areaOrNull.id) : null,
      });
    } catch (e) {}
    if (!res) {
      setSelectedFocus(previous);
      showAlert('Save failed', "Your focus wasn't saved. Check your connection and try again.");
    }
  };

  // Codes currently selected, readable from a callback without waiting for a
  // re-render (so quick taps each see the taps before them).
  const selectedCodes = useMemo(
    () => new Set((selectedCourses || []).map(c => c.code)),
    [selectedCourses]
  );
  const selectedCodesRef = useRef(selectedCodes);
  selectedCodesRef.current = selectedCodes;

  // Flip the row first, save behind it. Waiting for the server before the row
  // changed made every tap feel dead (and dropped quick taps); a failed save
  // now puts the row back and says so.
  // Compare by code, not id: sqlite-cached courses carry synthetic integer ids
  // while Firestore-sourced courses use the code string — code is stable in both.
  const handleToggleCourse = useCallback(async (course) => {
    const wasSelected = selectedCodesRef.current.has(course.code);
    const apply = (selected) => {
      const next = new Set(selectedCodesRef.current);
      if (selected) next.add(course.code); else next.delete(course.code);
      selectedCodesRef.current = next;
      setSelectedCourses(prev => setCourseSelected(prev, course, selected));
    };
    apply(!wasSelected);
    if (!user) return;
    let res = null;
    try {
      res = wasSelected
        ? await removeUserCourse(user.uid, course.code)
        : await addUserCourse(user.uid, course.code, null, null);
    } catch (e) {}
    if (!res) {
      apply(wasSelected);
      showAlert('Save failed', `${course.code} wasn't updated. Check your connection and try again.`);
    } else if (wasSelected) {
      // Removed: a signup save still waiting to retry must not re-add it.
      forgetPendingCourse(AsyncStorage, user.uid, course.code).catch(() => {});
    }
  }, [user, setSelectedCourses]);

  const handleClose = () => {
    setMode('profile');
    setSearch('');
    onClose();
  };

  // Filter for search
  const filteredPrograms = programs.filter(p =>
    (p.name || '').toLowerCase().includes(search.toLowerCase()) ||
    (p.degree || '').toLowerCase().includes(search.toLowerCase())
  );
  const filteredCourses = useMemo(() => filterCourses(courses, search), [courses, search]);
  const renderTakenCourse = useCallback(({ item }) => (
    <TakenCourseRow course={item} selected={selectedCodes.has(item.code)} onPress={handleToggleCourse} />
  ), [selectedCodes, handleToggleCourse]);

  // ==================== DELETE ACCOUNT MODE ====================
  if (mode === 'deleteAccount') {
    const canDelete = !!deletePassword && !deleteBusy;
    return (
      <Modal visible={visible} animationType="slide" transparent onRequestClose={leaveDeletePanel}>
        <View accessibilityViewIsModal style={s.overlay}>
          <View style={s.panelFull}>
            <View style={s.headerRow}>
              <TouchableOpacity onPress={leaveDeletePanel} disabled={deleteBusy} hitSlop={slopTo(40, 20)} accessibilityRole="button">
                <Text style={s.backText}>Back</Text>
              </TouchableOpacity>
              <Text accessibilityRole="header" style={s.headerTitle}>Delete account</Text>
              <View style={{ width: 50 }} />
            </View>
            <ScrollView contentContainerStyle={s.deleteContent} keyboardShouldPersistTaps="handled">
              <Text style={s.deleteBody}>
                This permanently deletes your account and everything saved with it: your profile and
                quiz results, courses taken, schedules and plans, seat watches, home address, and any
                feedback you sent.
              </Text>
              <Text style={s.deleteBody}>It can't be undone.</Text>
              <Text style={s.deleteLabel}>Enter your password to confirm</Text>
              <TextInput
                style={s.searchInput}
                value={deletePassword}
                onChangeText={(t) => { setDeletePassword(t); setDeleteError(''); }}
                placeholder="Password"
                secureTextEntry
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="current-password"
                textContentType="password"
                accessibilityLabel="Password"
                editable={!deleteBusy}
                onSubmitEditing={handleDeleteAccount}
              />
              {deleteError ? (
                <Text style={s.deleteError} accessibilityRole="alert" accessibilityLiveRegion="polite">
                  {deleteError}
                </Text>
              ) : null}
              <TouchableOpacity
                style={[s.deleteButton, !canDelete && s.deleteButtonDisabled]}
                onPress={handleDeleteAccount}
                disabled={!canDelete}
                accessibilityRole="button"
                accessibilityState={{ disabled: !canDelete, busy: deleteBusy }}
              >
                <Text style={s.deleteButtonText}>{deleteBusy ? 'Deleting…' : 'Delete my account'}</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>
    );
  }

  // ==================== SELECT PROGRAM MODE ====================
  if (mode === 'selectProgram') {
    return (
      <Modal visible={visible} animationType="slide" transparent onRequestClose={() => { setMode('profile'); setSearch(''); }}>
        <View accessibilityViewIsModal style={s.overlay}>
          <View style={s.panelFull}>
            <View style={s.headerRow}>
              <TouchableOpacity onPress={() => { setMode('profile'); setSearch(''); }} hitSlop={slopTo(40, 20)} accessibilityRole="button">
                <Text style={s.backText}>Back</Text>
              </TouchableOpacity>
              <Text accessibilityRole="header" style={s.headerTitle}>Select Major</Text>
              <View style={{ width: 50 }} />
            </View>
            <TextInput
              style={s.searchInput}
              placeholder="Search majors..."
              value={search}
              onChangeText={setSearch}
            />
            {loading ? (
              <ActivityIndicator size="large" color={MAROON} style={{ marginTop: 40 }} />
            ) : (
              <ScrollView contentContainerStyle={s.listContent}>
                {/* Recommendations section for undecided users */}
                {isUndecided && recommendations.length > 0 && !search && (
                  <View style={s.recsSection}>
                    <Text accessibilityRole="header" style={s.recsSectionTitle}>Recommended For You</Text>
                    {quizResults && (
                      <Text style={s.recsSectionSub}>
                        Based on your {quizResults.code} · {quizResults.profileName} profile
                      </Text>
                    )}
                    {recsLoading ? (
                      <ActivityIndicator color={MAROON} style={{ marginTop: 12 }} />
                    ) : (
                      recommendations.map((rec, i) => (
                        <TouchableOpacity
                          key={rec.program_id || i}
                          style={s.recItem}
                          onPress={() => {
                            const prog = programs.find(p => p.id === rec.program_id);
                            if (prog) handleSelectProgram(prog);
                          }}
                        >
                          <View style={s.recItemLeft}>
                            <View style={[s.recRankBadge, rec.feasible === false && s.recRankBadgeWarn]}>
                              <Text style={s.recRankText}>{i + 1}</Text>
                            </View>
                          </View>
                          <View style={s.recItemRight}>
                            <Text style={s.recItemName}>{rec.program_name}</Text>
                            <Text style={s.recItemDegree}>{rec.degree} · {rec.school}</Text>
                            {rec.rationale ? (
                              <Text style={s.recItemRationale}>{rec.rationale}</Text>
                            ) : null}
                            {rec.feasible !== null && (
                              <Text style={[s.recFeasibility, rec.feasible ? s.recFeasible : s.recNotFeasible]}>
                                {rec.feasible
                                  ? `Completable by ${graduationYear || 'graduation'}: ${rec.remainingCourses} courses left`
                                  : `May need extra time: ${rec.remainingCourses} courses, ~${rec.estimatedSemesters} semesters`}
                              </Text>
                            )}
                          </View>
                        </TouchableOpacity>
                      ))
                    )}
                    <View style={s.recsDivider}>
                      <Text style={s.recsDividerText}>All Majors</Text>
                    </View>
                  </View>
                )}

                {filteredPrograms.map(prog => (
                  <TouchableOpacity
                    key={prog.id}
                    style={[s.listItem, selectedProgram?.id === prog.id && s.listItemSelected]}
                    onPress={() => handleSelectProgram(prog)}
                  >
                    <Text style={[s.listItemText, selectedProgram?.id === prog.id && s.listItemTextSelected]}>
                      {prog.name} ({prog.degree})
                    </Text>
                    <Text style={s.listItemSub}>{prog.school}</Text>
                  </TouchableOpacity>
                ))}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    );
  }

  // ==================== SELECT MINOR MODE ====================
  if (mode === 'selectMinor') {
    const selectedMinorIds = new Set((selectedMinors || []).map(m => m.id));
    const filteredMinors = minorsList.filter(m =>
      (m.name || '').toLowerCase().includes(search.toLowerCase())
    );
    return (
      <Modal visible={visible} animationType="slide" transparent onRequestClose={() => { setMode('profile'); setSearch(''); }}>
        <View accessibilityViewIsModal style={s.overlay}>
          <View style={s.panelFull}>
            <View style={s.headerRow}>
              <TouchableOpacity onPress={() => { setMode('profile'); setSearch(''); }} hitSlop={slopTo(40, 20)} accessibilityRole="button">
                <Text style={s.backText}>Back</Text>
              </TouchableOpacity>
              <Text accessibilityRole="header" style={s.headerTitle}>Select Minors</Text>
              <Text style={s.countBadge}>{(selectedMinors || []).length}/3</Text>
            </View>
            <TextInput
              style={s.searchInput}
              placeholder="Search minors..."
              value={search}
              onChangeText={setSearch}
            />
            {loading ? (
              <ActivityIndicator size="large" color={MAROON} style={{ marginTop: 40 }} />
            ) : (
              <ScrollView contentContainerStyle={s.listContent}>
                {filteredMinors.map(minor => {
                  const isSelected = selectedMinorIds.has(minor.id);
                  return (
                    <TouchableOpacity
                      key={minor.id}
                      style={[s.listItem, isSelected && s.listItemSelected]}
                      onPress={() => handleToggleMinor(minor)}
                    >
                      <Text style={[s.listItemText, isSelected && s.listItemTextSelected]}>
                        {minor.name}
                      </Text>
                      <Text style={[s.listItemSub, isSelected && { color: '#ddd' }]}>{minor.school}</Text>
                    </TouchableOpacity>
                  );
                })}
              </ScrollView>
            )}
          </View>
        </View>
      </Modal>
    );
  }

  // ==================== REGISTRATION WINDOW MODE ====================
  if (mode === 'registrationWindow') {
    return <RegistrationWindowPanel visible={visible} onBack={() => setMode('profile')} />;
  }

  // ==================== SELECT COURSES MODE ====================
  if (mode === 'selectCourses') {
    return (
      <Modal visible={visible} animationType="slide" transparent onRequestClose={() => { setMode('profile'); setSearch(''); }}>
        <View accessibilityViewIsModal style={s.overlay}>
          <View style={s.panelFull}>
            <View style={s.headerRow}>
              <TouchableOpacity onPress={() => { setMode('profile'); setSearch(''); }} hitSlop={slopTo(40, 20)} accessibilityRole="button">
                <Text style={s.backText}>Back</Text>
              </TouchableOpacity>
              <Text accessibilityRole="header" style={s.headerTitle}>Courses Taken</Text>
              <Text style={s.countBadge}>{(selectedCourses || []).length}</Text>
            </View>
            <TextInput
              style={s.searchInput}
              placeholder="Search courses..."
              value={search}
              onChangeText={setSearch}
            />
            {loading ? (
              <ActivityIndicator size="large" color={MAROON} style={{ marginTop: 40 }} />
            ) : (
              // FlatList, not ScrollView + map: only the rows near the viewport
              // are mounted. Rendering all ~2,000 (again on every tap and
              // keystroke) is what locked this list up.
              <FlatList
                data={filteredCourses}
                keyExtractor={(course) => String(course.id ?? course.code)}
                renderItem={renderTakenCourse}
                contentContainerStyle={s.listContent}
                keyboardShouldPersistTaps="handled"
                initialNumToRender={20}
                maxToRenderPerBatch={20}
                windowSize={9}
              />
            )}
          </View>
        </View>
      </Modal>
    );
  }

  // ==================== PROFILE MODE (default) ====================
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={handleClose}>
      <View accessibilityViewIsModal style={s.overlay}>
        <View style={s.panel}>
          <TouchableOpacity onPress={handleClose} style={s.closeButton} hitSlop={slopTo(36)} accessibilityRole="button" accessibilityLabel="Close profile">
            <Text style={s.closeText}>X</Text>
          </TouchableOpacity>

          <ScrollView contentContainerStyle={s.content}>
            {/* Avatar */}
            <View style={s.avatarLarge}>
              <Text style={s.avatarLargeText}>{initial}</Text>
            </View>
            <Text style={s.email}>{user?.email || 'Not signed in'}</Text>
            {user?.displayName && (
              <Text style={s.displayName}>{user.displayName}</Text>
            )}

            <View style={s.divider} />

            {/* Major */}
            {selectedProgram ? (
              <View style={s.infoBlockRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.label}>Major</Text>
                  <Text style={s.value}>
                    {isUndecided ? 'Undecided' : `${selectedProgram.name} (${selectedProgram.degree})`}
                  </Text>
                  {!isUndecided && selectedProgram.school && (
                    <Text style={s.valueSmall}>{selectedProgram.school}</Text>
                  )}
                </View>
                <TouchableOpacity style={s.changeButton} onPress={() => setMode('selectProgram')}>
                  <Text style={s.changeButtonText}>Change</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <TouchableOpacity style={s.selectButton} onPress={() => setMode('selectProgram')}>
                <Text style={s.selectButtonText}>Select Your Major</Text>
              </TouchableOpacity>
            )}

            {/* Majors & Minors explorer — lives in the More tab; close first, then navigate */}
            <TouchableOpacity
              style={s.navRow}
              onPress={() => { onClose(); navigation.navigate('More', { screen: 'MajorsMinors' }); }}
              activeOpacity={0.6}
              accessibilityLabel="Change major, add a major, or add a minor, and see the time cost"
            >
              <View style={s.navRowIconWrap}>
                <Ionicons name="compass-outline" size={20} color={MAROON} />
              </View>
              <Text style={s.navRowText}>Change major, add a major, or add a minor, and see the time cost</Text>
              <Ionicons name="chevron-forward" size={18} color="#C0C0C0" />
            </TouchableOpacity>

            {/* Double major */}
            {selectedProgram2 && (
              <View style={s.infoBlock}>
                <Text style={s.label}>Double Major</Text>
                <Text style={s.value}>{selectedProgram2.name} ({selectedProgram2.degree})</Text>
              </View>
            )}

            {/* Minors */}
            {selectedMinors && selectedMinors.length > 0 ? (
              <TouchableOpacity style={s.infoBlock} onPress={() => setMode('selectMinor')}>
                <Text style={s.label}>{selectedMinors.length > 1 ? 'Minors' : 'Minor'}</Text>
                {selectedMinors.map((m) => (
                  <Text key={m.id} style={s.value}>{m.name}</Text>
                ))}
                <Text style={s.editHint}>Tap to change</Text>
              </TouchableOpacity>
            ) : (
              <TouchableOpacity style={s.selectButtonOutline} onPress={() => setMode('selectMinor')}>
                <Text style={s.selectButtonOutlineText}>Add a Minor</Text>
              </TouchableOpacity>
            )}

            {/* Graduation year */}
            {graduationYear ? (
              <View style={s.infoBlock}>
                <Text style={s.label}>Graduation Year</Text>
                <Text style={s.value}>{graduationYear}</Text>
              </View>
            ) : null}

            {/* Class Year */}
            {classYear ? (
              <View style={s.infoBlock}>
                <Text style={s.label}>Class Year</Text>
                <Text style={s.value}>{classYear}</Text>
              </View>
            ) : null}

            {/* Registration Priority */}
            <View style={s.infoBlock}>
              <Text accessibilityRole="header" style={s.prioritySectionTitle}>Registration Priority</Text>
              <View style={s.priorityRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.priorityRowLabel}>Honors student</Text>
                  <Text style={s.priorityRowHint}>Front of the line on your class-year registration day</Text>
                </View>
                <Switch
                  accessibilityLabel="Honors student"
                  value={isHonors === true}
                  onValueChange={(v) => handleTogglePriority('isHonors', v)}
                  trackColor={SWITCH_TRACK}
                  thumbColor="#FFFFFF"
                />
              </View>
              <View style={s.priorityRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.priorityRowLabel}>Student-athlete</Text>
                  <Text style={s.priorityRowHint}>Registration opens the Friday before registration week</Text>
                </View>
                <Switch
                  accessibilityLabel="Student-athlete"
                  value={isAthlete === true}
                  onValueChange={(v) => handleTogglePriority('isAthlete', v)}
                  trackColor={SWITCH_TRACK}
                  thumbColor="#FFFFFF"
                />
              </View>
            </View>

            {/* When this student's registration window opens. Fill warnings
                across the app are measured against this time. */}
            <RegistrationWindowBlock onEdit={() => setMode('registrationWindow')} />

            {/* Chicago undergraduate, Rome Center for the term, or the adult
                program: decides which sections Search and the schedule tools
                offer. */}
            <StudentKindBlock />

            {/* Privacy — the data-sale opt-out the Privacy Policy and Terms
                describe. ON = excluded from every third-party sale/share
                export (enforced in backend/export-sale-data.js). */}
            <View style={s.infoBlock}>
              <Text accessibilityRole="header" style={s.prioritySectionTitle}>Privacy</Text>
              <View style={s.priorityRow}>
                <View style={{ flex: 1 }}>
                  <Text style={s.priorityRowLabel}>Do not sell or share my personal information</Text>
                  <Text style={s.priorityRowHint}>
                    Stops all third-party selling and sharing of your name, email,
                    and the data you enter in the app. One switch covers every
                    recipient, as described in the Privacy Policy.
                  </Text>
                </View>
                <Switch
                  accessibilityLabel="Do not sell or share my personal information"
                  value={dataSaleOptOut === true}
                  onValueChange={(v) => handleToggleDataSale(v)}
                  trackColor={SWITCH_TRACK}
                  thumbColor="#FFFFFF"
                />
              </View>
            </View>

            {/* Courses completed */}
            <TouchableOpacity style={s.infoBlock} onPress={() => setMode('selectCourses')}>
              <Text style={s.label}>Courses Completed</Text>
              <Text style={s.value}>{(selectedCourses || []).length} courses</Text>
              <Text style={s.editHint}>Tap to add or remove</Text>
            </TouchableOpacity>

            {/* Home address (F-Q7) — powers commute times on the Schedule map */}
            <View style={s.infoBlock}>
              <Text style={s.label}>Home Address</Text>
              {savedHome ? (
                <Text style={s.value} numberOfLines={2}>{savedHome.address || savedHome.label}</Text>
              ) : (
                <Text style={s.valueSmall}>
                  Add your address to see commute times and leave-by alerts on the Schedule map.
                </Text>
              )}
              <TextInput
                style={s.addressInput}
                placeholder={savedHome ? 'Change address...' : 'e.g. 6363 N Winthrop Ave, Chicago, IL'}
                placeholderTextColor={STONE}
                value={addressInput}
                onChangeText={handleAddressChange}
                autoCorrect={false}
              />
              {addressSuggestions.length > 0 ? (
                <View style={s.suggestList}>
                  {addressSuggestions.map((sug, i) => (
                    <TouchableOpacity
                      key={`${sug.latitude},${sug.longitude},${i}`}
                      style={[s.suggestRow, i < addressSuggestions.length - 1 && s.suggestRowBorder]}
                      onPress={() => handlePickSuggestion(sug)}
                      accessibilityLabel={`Use address ${sug.displayName}`}
                    >
                      <Text style={s.suggestText} numberOfLines={2}>{sug.displayName}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
              {addressError ? <Text style={s.addressError}>{addressError}</Text> : null}
              <TouchableOpacity
                style={[s.addressSaveBtn, (!addressInput.trim() || addressSaving) && { opacity: 0.4 }]}
                onPress={handleSaveAddress}
                disabled={!addressInput.trim() || addressSaving}
                accessibilityLabel="Save home address"
              >
                <Text style={s.addressSaveBtnText}>{addressSaving ? 'Finding address...' : 'Save address'}</Text>
              </TouchableOpacity>

              {/* Leave-by reminders: local notifications built from the same
                  leave-by time the Schedule map shows (DeviceScheduleGate keeps
                  them in step). Phones only: the web app can't schedule one. */}
              {savedHome && Platform.OS !== 'web' ? (
                <View style={s.priorityRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.priorityRowLabel}>Leave-by reminders</Text>
                    <Text style={s.priorityRowHint}>
                      A notification {LEAD_MINUTES} minutes before it is time to leave for your
                      first class of the day. Set on this phone only.
                    </Text>
                    {leaveByOn && leaveByLine ? (
                      <Text style={s.priorityRowHint} accessibilityLiveRegion="polite">{leaveByLine}</Text>
                    ) : null}
                  </View>
                  <Switch
                    accessibilityLabel="Leave-by reminders"
                    value={leaveByOn}
                    onValueChange={handleToggleLeaveBy}
                    disabled={leaveByBusy}
                    trackColor={SWITCH_TRACK}
                    thumbColor={SURFACE}
                  />
                </View>
              ) : null}
            </View>

            {/* Classes in the phone's calendar (CalendarSyncGate keeps it in
                step). Phones only: the web app has no calendar to write to. */}
            {calendarSupported() ? (
              <View style={s.infoBlock}>
                <View style={s.priorityRow}>
                  <View style={{ flex: 1 }}>
                    <Text style={s.priorityRowLabel}>Classes in my calendar</Text>
                    <Text style={s.priorityRowHint}>
                      Adds your classes to this phone’s calendar, where Apple Calendar and
                      Google Calendar show them, and updates them when your schedule changes.
                      Switching it off takes them out again.
                    </Text>
                    {calendarOn && calendarLine ? (
                      <Text style={s.priorityRowHint} accessibilityLiveRegion="polite">{calendarLine}</Text>
                    ) : null}
                  </View>
                  <Switch
                    accessibilityLabel="Classes in my calendar"
                    value={calendarOn}
                    onValueChange={handleToggleCalendar}
                    disabled={calendarBusy}
                    trackColor={SWITCH_TRACK}
                    thumbColor={SURFACE}
                  />
                </View>
              </View>
            ) : null}

            {/* Focus Area — only for decided majors */}
            {!isUndecided && selectedProgram && (
              <View style={s.infoBlock}>
                <Text style={s.label}>Your Focus</Text>
                {focusLoading ? (
                  <ActivityIndicator color={MAROON} size="small" style={{ marginTop: 8 }} />
                ) : focusAreas.length > 0 ? (
                  <View>
                    {selectedFocus ? (
                      <View style={s.focusSelected}>
                        <View style={{ flex: 1 }}>
                          <Text style={s.focusSelectedName}>{selectedFocus.name}</Text>
                          {selectedFocus.description && (
                            <Text style={s.focusSelectedDesc}>{selectedFocus.description}</Text>
                          )}
                          {selectedFocus.courses && selectedFocus.courses.length > 0 && (
                            <Text style={s.focusSelectedCourses}>Key courses: {selectedFocus.courses.join(', ')}</Text>
                          )}
                        </View>
                        <TouchableOpacity onPress={() => handleSelectFocus(null)} style={s.changeButton}>
                          <Text style={s.changeButtonText}>Change</Text>
                        </TouchableOpacity>
                      </View>
                    ) : (
                      <View>
                        <Text style={s.focusPrompt}>Choose a specialization within {selectedProgram.name}:</Text>
                        {focusAreas.map((area, i) => (
                          <TouchableOpacity
                            key={area.id || i}
                            style={s.focusOption}
                            onPress={() => handleSelectFocus(area)}
                          >
                            <View style={s.focusOptionLeft}>
                              {i === 0 && area.fitScore ? (
                                <View style={s.focusBestBadge}>
                                  <Text style={s.focusBestText}>Best Fit</Text>
                                </View>
                              ) : null}
                              <Text style={s.focusOptionName}>{area.name}</Text>
                              {area.description && (
                                <Text style={s.focusOptionDesc}>{area.description}</Text>
                              )}
                            </View>
                          </TouchableOpacity>
                        ))}
                      </View>
                    )}
                  </View>
                ) : (
                  <Text style={s.valueSmall}>No focus areas available for this major yet</Text>
                )}
              </View>
            )}

            <View style={s.divider} />

            {/* RIASEC Quiz Results */}
            {quizResults && quizResults.code && quizResults.scores ? (
              <View style={s.infoBlock}>
                <Text style={s.label}>Personality Profile</Text>
                <View style={s.riasecHeader}>
                  <Text style={s.riasecCode}>{quizResults.code}</Text>
                  <Text style={s.riasecProfileName}>{quizResults.profileName}</Text>
                </View>
                <View style={s.riasecBars}>
                  {['R', 'I', 'A', 'S', 'E', 'C'].map((dim) => {
                    const score = quizResults.scores[dim] || 0;
                    const max = Math.max(...Object.values(quizResults.scores), 1);
                    const pct = Math.round((score / max) * 100);
                    const colors = { R: '#2E7D32', I: '#1565C0', A: '#7B1FA2', S: '#E65100', E: '#C62828', C: '#37474F' };
                    const labels = { R: 'Realistic', I: 'Investigative', A: 'Artistic', S: 'Social', E: 'Enterprising', C: 'Conventional' };
                    return (
                      <View key={dim} style={s.riasecRow}>
                        <Text style={s.riasecDim}>{dim}</Text>
                        <View style={s.riasecBarBg}>
                          <View style={[s.riasecBarFill, { width: `${pct}%`, backgroundColor: colors[dim] }]} />
                        </View>
                        <Text style={s.riasecScore}>{score}</Text>
                      </View>
                    );
                  })}
                </View>
              </View>
            ) : null}

            {/* Scheduling Preferences */}
            {quizResults && quizResults.schedulingPrefs && Object.keys(quizResults.schedulingPrefs).length > 0 ? (
              <View style={s.infoBlock}>
                <Text style={s.label}>Scheduling Preferences</Text>
                {Object.entries(quizResults.schedulingPrefs).map(([key, val]) => {
                  const labels = {
                    timePreference: 'Time',
                    weekShape: 'Week Shape',
                    classSize: 'Class Size',
                    modality: 'Modality',
                    campus: 'Campus',
                  };
                  return (
                    <Text key={key} style={s.schedPref}>
                      {labels[key] || key}: {val}
                    </Text>
                  );
                })}
              </View>
            ) : null}

            {/* Retake the quiz — the quiz lives in the More tab; close first, then navigate */}
            <TouchableOpacity
              style={s.navRow}
              onPress={() => { onClose(); navigation.navigate('More', { screen: 'PreferenceQuiz' }); }}
              activeOpacity={0.6}
              accessibilityLabel="Retake the quiz"
            >
              <View style={s.navRowIconWrap}>
                <Ionicons name="refresh-outline" size={20} color={MAROON} />
              </View>
              <Text style={s.navRowText}>Retake the quiz</Text>
              <Ionicons name="chevron-forward" size={18} color="#C0C0C0" />
            </TouchableOpacity>

            <View style={s.divider} />

            {/* Sign Out */}
            <TouchableOpacity style={s.signOutButton} onPress={handleSignOut} accessibilityRole="button">
              <Text style={s.signOutText}>Sign Out</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={s.deleteLink}
              onPress={() => setMode('deleteAccount')}
              accessibilityRole="button"
            >
              <Text style={s.deleteLinkText}>Delete account</Text>
            </TouchableOpacity>
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
};

const s = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.4)',
    justifyContent: 'flex-end',
  },
  panel: {
    backgroundColor: '#FFFFFF',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '85%',
    minHeight: '50%',
    paddingTop: 16,
  },
  panelFull: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    paddingTop: STATUSBAR_HEIGHT,
  },
  closeButton: {
    position: 'absolute',
    top: 16,
    right: 20,
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: '#F0F0F0',
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  closeText: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#555',
  },
  content: {
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingTop: 20,
    paddingBottom: 40,
  },
  avatarLarge: {
    width: 80,
    height: 80,
    borderRadius: 40,
    backgroundColor: MAROON,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  avatarLargeText: {
    fontFamily: FONT_SEMI,
    fontSize: 36,
    color: '#FFFFFF',
  },
  email: {
    fontFamily: FONT,
    fontSize: 18,
    color: '#333',
  },
  displayName: {
    fontFamily: FONT,
    fontSize: 16,
    color: STONE,
    marginTop: 2,
  },
  divider: {
    width: '100%',
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
    marginVertical: 20,
  },
  infoBlock: {
    width: '100%',
    marginBottom: 16,
  },
  label: {
    fontFamily: FONT_SEMI,
    fontSize: 14,
    color: STONE,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  value: {
    fontFamily: FONT,
    fontSize: 20,
    color: '#333',
  },
  valueSmall: {
    fontFamily: FONT,
    fontSize: 14,
    color: STONE,
  },
  editHint: {
    fontSize: 12,
    color: MAROON,
    marginTop: 4,
  },
  // Home address (F-Q7)
  addressInput: {
    borderWidth: 1, borderColor: '#DDD', borderRadius: 8, padding: 10,
    fontFamily: FONT, fontSize: 15, color: '#333', marginTop: 8,
  },
  addressError: {
    fontSize: 13, color: DANGER.fg, marginTop: 6,
  },
  // Address autofill dropdown (rendered directly under the input)
  suggestList: {
    borderWidth: 1, borderColor: '#DDD', borderTopWidth: 0,
    borderBottomLeftRadius: 8, borderBottomRightRadius: 8,
    backgroundColor: '#FFFFFF', overflow: 'hidden',
  },
  suggestRow: {
    paddingVertical: 10, paddingHorizontal: 12,
  },
  suggestRowBorder: {
    borderBottomWidth: 1, borderBottomColor: '#EEE',
  },
  suggestText: {
    fontFamily: FONT, fontSize: 14, color: '#333',
  },
  // Tappable card rows that close the modal and jump into the More tab
  navRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF8FA',
    borderWidth: 1,
    borderColor: '#E8C8D4',
    borderRadius: 10,
    paddingVertical: 12,
    paddingHorizontal: 12,
    marginBottom: 16,
  },
  navRowIconWrap: {
    marginRight: 10,
  },
  navRowText: {
    flex: 1,
    fontFamily: FONT_SEMI,
    fontSize: 15,
    color: MAROON,
    paddingRight: 8,
  },
  addressSaveBtn: {
    alignSelf: 'flex-start', backgroundColor: MAROON, borderRadius: 10,
    paddingVertical: 7, paddingHorizontal: 16, marginTop: 8,
  },
  addressSaveBtnText: {
    fontFamily: FONT_SEMI, fontSize: 15, color: '#FFF',
  },
  selectButton: {
    width: '100%',
    backgroundColor: MAROON,
    paddingVertical: 16,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 16,
  },
  selectButtonText: {
    fontFamily: FONT_SEMI,
    fontSize: 20,
    color: '#FFFFFF',
  },
  selectButtonOutline: {
    width: '100%',
    borderWidth: 2,
    borderColor: MAROON,
    paddingVertical: 14,
    borderRadius: 10,
    alignItems: 'center',
    marginBottom: 16,
  },
  selectButtonOutlineText: {
    fontFamily: FONT_SEMI,
    fontSize: 18,
    color: MAROON,
  },
  focusSelected: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: '#FFF8FA',
    borderWidth: 1,
    borderColor: '#E8C8D4',
    borderRadius: 10,
    padding: 12,
    marginTop: 8,
  },
  focusSelectedName: {
    fontFamily: FONT_SEMI,
    fontSize: 18,
    color: MAROON,
  },
  focusSelectedDesc: {
    fontFamily: FONT,
    fontSize: 14,
    color: '#666',
    marginTop: 2,
  },
  focusSelectedCourses: {
    fontSize: 12,
    color: STONE,
    marginTop: 4,
  },
  focusPrompt: {
    fontFamily: FONT,
    fontSize: 15,
    color: '#666',
    marginBottom: 8,
    marginTop: 4,
  },
  focusOption: {
    backgroundColor: '#FFFFFF',
    borderWidth: 1,
    borderColor: '#E0E0E0',
    borderRadius: 8,
    padding: 12,
    marginBottom: 6,
  },
  focusOptionLeft: {
    flex: 1,
  },
  focusOptionName: {
    fontFamily: FONT_SEMI,
    fontSize: 17,
    color: '#333',
  },
  focusOptionDesc: {
    fontSize: 13,
    color: STONE,
    marginTop: 2,
  },
  focusBestBadge: {
    alignSelf: 'flex-start',
    backgroundColor: MAROON,
    borderRadius: 10,
    paddingVertical: 2,
    paddingHorizontal: 8,
    marginBottom: 4,
  },
  focusBestText: {
    fontSize: 11,
    color: '#FFFFFF',
    fontWeight: 'bold',
  },
  riasecHeader: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 10,
    marginBottom: 12,
  },
  riasecCode: {
    fontFamily: FONT_SEMI,
    fontSize: 32,
    color: MAROON,
    letterSpacing: 4,
  },
  riasecProfileName: {
    fontFamily: FONT,
    fontSize: 18,
    color: '#666',
  },
  riasecBars: {
    width: '100%',
  },
  riasecRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 6,
  },
  riasecDim: {
    fontFamily: FONT_SEMI,
    fontSize: 16,
    color: '#333',
    width: 18,
  },
  riasecBarBg: {
    flex: 1,
    height: 12,
    backgroundColor: '#F0F0F0',
    borderRadius: 6,
    overflow: 'hidden',
    marginHorizontal: 8,
  },
  riasecBarFill: {
    height: '100%',
    borderRadius: 6,
  },
  riasecScore: {
    fontFamily: FONT_SEMI,
    fontSize: 14,
    color: '#333',
    width: 24,
    textAlign: 'right',
  },
  prioritySectionTitle: {
    fontFamily: FONT_SEMI,
    fontSize: 20,
    color: MAROON,
    marginBottom: 8,
  },
  priorityRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 10,
  },
  priorityRowLabel: {
    fontFamily: FONT,
    fontSize: 18,
    color: '#333',
  },
  priorityRowHint: {
    fontSize: 12,
    color: STONE,
    marginTop: 2,
    paddingRight: 8,
  },
  schedPref: {
    fontFamily: FONT,
    fontSize: 16,
    color: '#555',
    marginBottom: 4,
  },
  infoBlockRow: {
    width: '100%',
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 16,
  },
  changeButton: {
    backgroundColor: MAROON,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderRadius: 6,
    marginLeft: 12,
  },
  changeButtonText: {
    fontFamily: FONT_SEMI,
    fontSize: 15,
    color: '#FFFFFF',
  },
  recsSection: {
    marginBottom: 8,
  },
  recsSectionTitle: {
    fontFamily: FONT_SEMI,
    fontSize: 20,
    color: MAROON,
    marginBottom: 2,
  },
  recsSectionSub: {
    fontSize: 13,
    color: STONE,
    marginBottom: 12,
  },
  recItem: {
    flexDirection: 'row',
    backgroundColor: '#FFF8FA',
    borderWidth: 1,
    borderColor: '#E8C8D4',
    borderRadius: 10,
    padding: 12,
    marginBottom: 8,
  },
  recItemLeft: {
    marginRight: 12,
    justifyContent: 'flex-start',
    paddingTop: 2,
  },
  recRankBadge: {
    width: 28,
    height: 28,
    borderRadius: 14,
    backgroundColor: MAROON,
    justifyContent: 'center',
    alignItems: 'center',
  },
  recRankBadgeWarn: {
    backgroundColor: STONE,
  },
  recRankText: {
    fontFamily: FONT_SEMI,
    fontSize: 15,
    color: '#FFFFFF',
  },
  recItemRight: {
    flex: 1,
  },
  recItemName: {
    fontFamily: FONT_SEMI,
    fontSize: 17,
    color: '#333',
  },
  recItemDegree: {
    fontSize: 13,
    color: STONE,
    marginTop: 2,
  },
  recItemRationale: {
    fontSize: 13,
    color: '#666',
    fontStyle: 'italic',
    marginTop: 4,
  },
  recFeasibility: {
    fontSize: 12,
    marginTop: 6,
    fontWeight: 'bold',
  },
  recFeasible: {
    color: '#2E7D32',
  },
  recNotFeasible: {
    color: '#C62828',
  },
  recsDivider: {
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
    marginTop: 12,
    marginBottom: 8,
    paddingBottom: 8,
  },
  recsDividerText: {
    fontFamily: FONT_SEMI,
    fontSize: 16,
    color: STONE,
  },
  signOutButton: {
    backgroundColor: MAROON,
    paddingVertical: 14,
    paddingHorizontal: 40,
    borderRadius: 8,
    marginTop: 8,
  },
  signOutText: {
    fontFamily: FONT_SEMI,
    fontSize: 18,
    color: '#FFFFFF',
  },
  // Delete account: a quiet link under Sign Out, and its own panel.
  deleteLink: { marginTop: 14, minHeight: 44, paddingHorizontal: 16, justifyContent: 'center' },
  deleteLinkText: { fontFamily: FONT, fontSize: 17, color: DANGER.fg },
  deleteContent: { padding: 20 },
  deleteBody: { fontFamily: FONT, fontSize: 17, color: INK, lineHeight: 24, marginBottom: 12 },
  deleteLabel: { fontFamily: FONT_MED, fontSize: 16, color: INK, marginTop: 8 },
  deleteError: { fontSize: 15, color: DANGER.fg, marginTop: 10 },
  deleteButton: {
    backgroundColor: DANGER.fg, borderRadius: 8, minHeight: 48,
    alignItems: 'center', justifyContent: 'center', marginTop: 20,
  },
  deleteButtonDisabled: { opacity: 0.45 },
  deleteButtonText: { fontFamily: FONT_SEMI, fontSize: 18, color: '#FFFFFF' },
  // Select program / courses mode
  headerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: '#E0E0E0',
  },
  backText: {
    fontFamily: FONT_SEMI,
    fontSize: 16,
    color: MAROON,
  },
  headerTitle: {
    fontFamily: FONT_SEMI,
    fontSize: 20,
    color: '#333',
  },
  countBadge: {
    fontFamily: FONT_SEMI,
    fontSize: 16,
    color: MAROON,
    backgroundColor: '#F0F0F0',
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 12,
    overflow: 'hidden',
  },
  searchInput: {
    fontSize: 16,
    fontFamily: FONT,
    color: '#000',
    backgroundColor: '#F5F5F5',
    borderRadius: 8,
    paddingHorizontal: 14,
    height: 42,
    marginHorizontal: 16,
    marginVertical: 10,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingBottom: 40,
  },
  listItem: {
    paddingVertical: 12,
    paddingHorizontal: 14,
    backgroundColor: '#F9F9F9',
    borderRadius: 8,
    marginBottom: 6,
  },
  listItemSelected: {
    backgroundColor: MAROON,
  },
  listItemText: {
    fontFamily: FONT,
    fontSize: 16,
    color: '#333',
  },
  listItemTextSelected: {
    color: '#FFFFFF',
  },
  listItemCode: {
    fontFamily: FONT_SEMI,
    fontSize: 14,
    color: '#666',
    marginBottom: 2,
  },
  listItemSub: {
    fontSize: 13,
    color: STONE,
    marginTop: 2,
  },
});

export default ProfileScreen;
