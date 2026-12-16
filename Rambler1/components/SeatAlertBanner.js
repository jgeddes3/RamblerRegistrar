// SeatAlertBanner — the seat alert the user tapped, under the top bar on
// every tab (seat-alert.js holds it; SeatAlertGate puts it there).
//
// It repeats what the alert said, says when it was sent, and offers the
// section and LOCUS (where the seat is actually taken). The section's own numbers come from the once-a-day LOCUS read, so
// right after an alert they can still say Closed: the banner says to confirm
// in LOCUS rather than pretend the app knows.
//
// "View section" opens the course pop-up from a press, never by itself: by
// the time the button can be pressed nothing else is covering the screen
// (see seat-alert.js on why that matters on iOS).
import React, { useEffect, useState } from 'react';
import { AccessibilityInfo, Linking, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { getSectionsByClassNumbers } from '../firestore-data';
import { useSeatAlert, clearSeatAlert, sentLabel, LOCUS_URL } from '../seat-alert';
import { useRegistrationTerm } from '../term';
import CourseDetailModal from '../CourseDetailModal';
import { slopTo } from './ui/hitSlop';
import { FONT, FONT_MED, OK } from '../theme';

const courseCodeOf = (sec) => `${sec.subject || ''} ${sec.catalog_number || ''}`.trim();

export default function SeatAlertBanner() {
  const alert = useSeatAlert();
  const registrationTerm = useRegistrationTerm();
  // The section the alert is about: undefined while loading, null when it
  // can't be read (offline, or dropped from LOCUS since).
  const [section, setSection] = useState(undefined);
  // The section open in the course pop-up. Its own state, changed only by a
  // press: a newer alert arriving must not pull an open pop-up out from under
  // the user (and unmounting a presented Modal is what freezes iOS).
  const [detail, setDetail] = useState(null);

  const alertId = alert ? alert.id : null;
  const classNumber = alert ? alert.classNumber : null;
  const termCode = alert ? alert.termCode : null;

  useEffect(() => {
    setSection(undefined);
    if (!alertId) return undefined;
    let active = true;
    getSectionsByClassNumbers(termCode, [classNumber]) // [] on failure, never throws
      .then((rows) => { if (active) setSection((rows && rows[0]) || null); })
      .catch(() => { if (active) setSection(null); });
    return () => { active = false; };
  }, [alertId, classNumber, termCode]);

  const title = alert ? alert.title : '';
  useEffect(() => {
    if (alertId && title) AccessibilityInfo.announceForAccessibility?.(title);
  }, [alertId, title]);

  if (!alert) return null;

  // The course pop-up adds to, and watches in, the term being registered for.
  // An alert from another term (a watch left over from last term) still shows,
  // without the button.
  const canOpen = !!section && alert.termCode === registrationTerm.code;
  const sent = sentLabel(alert.sentAt);

  return (
    <View style={s.banner} accessibilityLiveRegion="polite">
      <Ionicons name="notifications" size={18} color={OK.fg} style={s.icon} />
      <View style={s.text}>
        <Text accessibilityRole="header" style={s.title}>{alert.title}</Text>
        {alert.body ? <Text style={s.body}>{alert.body}</Text> : null}
        <Text style={s.note}>
          {sent ? `${sent}. ` : ''}Seat counts in the app are read once a day, so confirm in LOCUS.
        </Text>
        <View style={s.links}>
          {canOpen ? (
            <TouchableOpacity
              style={s.link}
              hitSlop={slopTo(120, 28)}
              onPress={() => setDetail(section)}
              accessibilityRole="button"
              accessibilityLabel={`View ${courseCodeOf(section)} section ${section.section_number || ''}`.trim()}
            >
              <Text style={s.linkText}>View section</Text>
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity
            style={s.link}
            hitSlop={slopTo(120, 28)}
            onPress={() => Linking.openURL(LOCUS_URL).catch(() => {})}
            accessibilityRole="link"
            accessibilityLabel="Open LOCUS in your browser"
          >
            <Text style={s.linkText}>Open LOCUS</Text>
          </TouchableOpacity>
        </View>
      </View>
      <TouchableOpacity
        style={s.close}
        hitSlop={slopTo(24)}
        onPress={clearSeatAlert}
        accessibilityRole="button"
        accessibilityLabel="Dismiss seat alert"
      >
        <Ionicons name="close" size={18} color={OK.fg} />
      </TouchableOpacity>

      <CourseDetailModal
        visible={!!detail}
        course={detail ? { code: courseCodeOf(detail), name: detail.title } : null}
        section={detail}
        sections={null}
        onClose={() => setDetail(null)}
      />
    </View>
  );
}

const s = StyleSheet.create({
  banner: {
    flexDirection: 'row', alignItems: 'flex-start', gap: 10,
    backgroundColor: OK.bg, borderRadius: 8,
    paddingVertical: 10, paddingHorizontal: 14, marginHorizontal: 16, marginTop: 10,
  },
  icon: { marginTop: 2 },
  text: { flex: 1 },
  title: { fontFamily: FONT_MED, fontSize: 17, color: OK.fg },
  body: { fontFamily: FONT, fontSize: 15, color: OK.fg, marginTop: 2, lineHeight: 20 },
  note: { fontSize: 12, color: OK.fg, marginTop: 4, lineHeight: 16 },
  links: { flexDirection: 'row', flexWrap: 'wrap', columnGap: 24 },
  link: { paddingVertical: 6, minHeight: 28, justifyContent: 'center' },
  linkText: { fontSize: 15, fontWeight: '600', color: OK.fg, textDecorationLine: 'underline' },
  close: { width: 24, height: 24, alignItems: 'center', justifyContent: 'center' },
});
