// components/ScheduleMapModal.js — Schedule "Map" day view (F-Q7).
// Pick a weekday -> see where that day's classes are (numbered pins + home),
// when to LEAVE HOME (and wake up) for the first class, and whether each
// between-class transition is actually doable — same-campus walks can be
// "tight", but LSC->WTC with a 15-minute gap is flagged IMPOSSIBLE (the
// intercampus shuttle needs about 60 minutes door-to-door).
//
// Pure math: commute-utils.js (tested). Map: DayMap (native) / fallback (web).
//
// Each class row has a Directions link (walking directions in the phone's
// maps app). With markNext, the class in progress or next up is tagged, so
// someone arriving from the widget sees which one they are heading for.

import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, TouchableOpacity, ScrollView, Modal, StyleSheet, Platform, StatusBar,
  Linking,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { sectionsToBlocks } from '../schedule-utils';
import {
  dayTransitions, homeCommute, matchBuilding, endsInEvening, EVENING_RIDE_PHONE,
  HOME_BUFFER_MINUTES, PREP_MINUTES,
} from '../commute-utils';
import { transitEstimate, getTrainArrivals } from '../cta';
import { formatMinutes } from '../schedule-generator';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useWalkTimes, walkPairsFor } from '../walk-times';
import { classToPointAt } from '../next-class';
import { walkingDirectionsUrl } from '../directions';
import { dayTokenFor } from '../widget-link';
import { slopTo } from './ui/hitSlop';
import DayMap from './DayMap';
import { FONT, MAROON, STONE, NEUTRAL, FONT_SEMI, FONT_MED, DANGER, OK, WARN, MAROON_WASH, SURFACE } from '../theme';
import Tappable from './ui/Tappable';
import { isRomeSchedule, romeMapSections, ROME_BUILDINGS, ROME_CENTER } from '../rome-center';

const STATUSBAR_HEIGHT = Platform.OS === 'ios' ? 50 : StatusBar.currentHeight || 24;
const WEEKDAYS = [
  { key: 'Mo', label: 'Mon' }, { key: 'Tu', label: 'Tue' }, { key: 'We', label: 'Wed' },
  { key: 'Th', label: 'Thu' }, { key: 'Fr', label: 'Fri' },
];

const STATUS_STYLE = {
  ok: { text: 'OK', color: OK.fg, bg: OK.bg },
  tight: { text: 'Tight', color: WARN.fg, bg: WARN.bg },
  impossible: { text: 'Impossible', color: DANGER.fg, bg: DANGER.bg },
  unknown: { text: '?', color: NEUTRAL.fg, bg: NEUTRAL.bg },
};

// "9:30 AM – 10:45 AM" / "9:30 AM" / "All day" for a saved-event row.
function eventTimeText(ev) {
  if (ev.allDay || ev.startMin == null) return 'All day';
  const start = formatMinutes(ev.startMin);
  return ev.endMin != null ? `${start} – ${formatMinutes(ev.endMin)}` : start;
}

const ScheduleMapModal = ({
  visible, onClose, sections: givenSections, buildings: givenBuildings, home: givenHome,
  // Home's "Map" opens this for today only: fixedDay is today's day code
  // (weekends included) and the weekday chips are hidden.
  fixedDay = null, title = 'Day Map',
  // Saved campus events for the day shown (saved-events.js rows). Listed
  // under the classes; pinned when the location matches a building. They
  // stay out of the leave-by and walk-feasibility math.
  events,
  // asScreen: the same content as a plain page, with no Modal and no header
  // of its own (DayMapScreen, where the widget's tap lands; see WhatIfModal
  // for why a link must not present a Modal by itself).
  asScreen = false,
  // markNext: tag the class in progress / next up. `now` is passed in so the
  // caller decides when "now" is (and tests can).
  markNext = false, now,
}) => {
  const [pickedDay, setDay] = useState('Mo');
  const day = fixedDay || pickedDay;

  // A term in Rome: every class is pinned at the Rome Center (LOCUS gives no
  // room until rooms are assigned), the Chicago buildings are left out, and
  // nothing is worked out from the student's home, which is in Chicago.
  const rome = useMemo(() => isRomeSchedule(givenSections), [givenSections]);
  const sections = useMemo(
    () => (rome ? romeMapSections(givenSections) : givenSections),
    [rome, givenSections]
  );
  const buildings = rome ? ROME_BUILDINGS : givenBuildings;
  const home = rome ? null : givenHome;

  const blocks = useMemo(() => sectionsToBlocks(sections || []), [sections]);
  const dayBlocks = useMemo(
    () => blocks.filter((b) => b.day === day).sort((a, b) => a.startMin - b.startMin),
    [blocks, day]
  );
  // Real walking times from Apple Maps, where the phone can get them
  // (walk-times.js). walkTimes changes when answers arrive, so the transfer
  // check and leave-by below are worked out again with them.
  const walkPairs = useMemo(() => walkPairsFor({ sections, buildings, home }), [sections, buildings, home]);
  const walkTimes = useWalkTimes(walkPairs, AsyncStorage);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const transitions = useMemo(() => dayTransitions(dayBlocks, buildings), [dayBlocks, buildings, walkTimes]);

  const pointed = useMemo(() => {
    if (!markNext) return null;
    const at = now || new Date();
    return classToPointAt(dayBlocks, {
      isToday: dayTokenFor(at) === day,
      nowMin: at.getHours() * 60 + at.getMinutes(),
    });
  }, [markNext, now, dayBlocks, day]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const commute = useMemo(() => homeCommute(home, dayBlocks, buildings), [home, dayBlocks, buildings, walkTimes]);
  // Say where the numbers came from when any of them is a real route.
  const anyRouted = transitions.some((t) => t.routed) || !!(commute && commute.routed);

  // Home beyond walking range -> Red Line estimate to the first class.
  const transit = useMemo(() => {
    if (!commute || commute.mode !== 'far') return null;
    const building = matchBuilding(buildings, commute.firstBlock.section?.building);
    return transitEstimate({ home, building });
  }, [commute, home, buildings]);
  const transitLeaveBy = transit ? commute.firstBlock.startMin - transit.totalMin - HOME_BUFFER_MINUTES : null;

  // Live arrivals at the boarding station (empty without a Train Tracker key —
  // getTrainArrivals resolves [] on no-key and on any failure).
  const [arrivals, setArrivals] = useState([]);
  const fromMapId = transit && transit.rideMin > 0 ? transit.fromStation.mapId : null;
  useEffect(() => {
    setArrivals([]);
    if (!visible || !fromMapId) return undefined;
    let alive = true;
    getTrainArrivals(fromMapId)
      .then((rows) => { if (alive) setArrivals(rows); })
      .catch(() => {});
    return () => { alive = false; };
  }, [visible, day, fromMapId]);

  const stops = useMemo(() => {
    const out = [];
    const seen = new Set();
    dayBlocks.forEach((b, i) => {
      const bld = matchBuilding(buildings, b.section?.building);
      if (!bld || !Number.isFinite(bld.latitude)) return;
      const key = `${bld.id}-${b.startMin}`;
      if (seen.has(key)) return;
      seen.add(key);
      out.push({
        latitude: bld.latitude,
        longitude: bld.longitude,
        campus: bld.campus || null,
        title: `${i + 1}. ${b.label}`,
        description: `${formatMinutes(b.startMin)} · ${bld.name}`,
      });
    });
    return out;
  }, [dayBlocks, buildings]);

  // Each saved event with the building its location names, if any.
  const eventEntries = useMemo(() => (events || []).map((ev) => {
    const bld = matchBuilding(buildings, ev.location);
    return { ev, building: bld && Number.isFinite(bld.latitude) ? bld : null };
  }), [events, buildings]);
  const eventPins = useMemo(() => eventEntries.filter((e) => e.building).map(({ ev, building }) => ({
    latitude: building.latitude,
    longitude: building.longitude,
    title: ev.title,
    description: `${eventTimeText(ev)} · ${building.name}`,
  })), [eventEntries]);

  const content = (
      <View accessibilityViewIsModal={!asScreen} style={asScreen ? s.screen : s.container}>
        {asScreen ? null : (
          <View style={s.header}>
            <Text accessibilityRole="header" style={s.title}>{title}</Text>
            <TouchableOpacity onPress={onClose} style={s.closeBtn} accessibilityLabel="Close day map">
              <Text style={s.closeText}>Done</Text>
            </TouchableOpacity>
          </View>
        )}

        {/* Day selector */}
        {fixedDay ? null : (
          <View style={s.dayRow} accessibilityRole="tablist">
            {WEEKDAYS.map((d) => (
              <Tappable role="tab" selected={day === d.key}
                key={d.key}
                style={[s.dayChip, day === d.key && s.dayChipOn]}
                onPress={() => setDay(d.key)}
                accessibilityLabel={`Show ${d.label}`}
              >
                <Text style={[s.dayChipText, day === d.key && s.dayChipTextOn]}>{d.label}</Text>
              </Tappable>
            ))}
          </View>
        )}

        <ScrollView contentContainerStyle={{ padding: 16, paddingTop: 8 }}>
          {dayBlocks.length === 0 && eventEntries.length === 0 ? (
            <Text style={s.emptyText}>No classes this day.</Text>
          ) : (
            <>
              <DayMap stops={stops} home={home} extras={eventPins} />
              {rome ? (
                <Text style={s.mapNote}>
                  Rome classes meet at the {ROME_CENTER.label}, {ROME_CENTER.address}. On-site
                  classes meet around the city: their class notes in LOCUS say where.
                </Text>
              ) : null}
              {dayBlocks.length === 0 ? <Text style={s.noClassText}>No classes this day.</Text> : null}

              {/* Leave-by / wake-by (first class of the day) */}
              {commute ? (
                commute.mode === 'walk' ? (
                  <View style={s.commuteCard}>
                    <View style={s.commuteTitleRow}>
                      <Ionicons name="home-outline" size={15} color="#1e40af" />
                      <Text accessibilityRole="header" style={s.commuteTitle}>
                        Leave home by {formatMinutes(commute.leaveByMin)}
                      </Text>
                    </View>
                    <Text style={s.commuteSub}>
                      Wake by {formatMinutes(commute.wakeByMin)} · {commute.minutes} min walk to{' '}
                      {commute.firstBlock.label} at {formatMinutes(commute.firstBlock.startMin)}
                    </Text>
                  </View>
                ) : transit ? (
                  <View style={s.commuteCard}>
                    <View style={s.commuteTitleRow}>
                      <Ionicons name="train-outline" size={15} color="#1e40af" />
                      <Text accessibilityRole="header" style={s.commuteTitle}>
                        {transit.rideMin > 0
                          ? `About ${transit.totalMin} min by Red Line`
                          : `About ${transit.totalMin} min on foot via ${transit.fromStation.name}`}
                      </Text>
                    </View>
                    <Text style={s.commuteSub}>
                      Leave home by {formatMinutes(transitLeaveBy)} · wake by{' '}
                      {formatMinutes(transitLeaveBy - PREP_MINUTES)} for {commute.firstBlock.label} at{' '}
                      {formatMinutes(commute.firstBlock.startMin)}
                    </Text>
                    <Text style={s.commuteSub}>
                      {transit.rideMin > 0
                        ? `${transit.walkToStationMin} min walk to ${transit.fromStation.name} + train + ${transit.walkFromStationMin} min walk`
                        : `${transit.walkToStationMin} min walk to ${transit.fromStation.name} + ${transit.walkFromStationMin} min walk from there`}
                    </Text>
                    {arrivals.length ? (
                      <View style={s.trainRow}>
                        <Text style={s.trainLabel}>Next trains at {transit.fromStation.name}:</Text>
                        <Text style={s.trainTimes}>
                          {arrivals.map((a) => a.arrivalMin).join(' · ')} min
                        </Text>
                      </View>
                    ) : null}
                  </View>
                ) : (
                  <View style={s.commuteCard}>
                    <View style={s.commuteTitleRow}>
                      <Ionicons name="home-outline" size={15} color="#1e40af" />
                      <Text accessibilityRole="header" style={s.commuteTitle}>
                        Home is about {(commute.meters / 1609).toFixed(1)} mi from your first class
                      </Text>
                    </View>
                    <Text style={s.commuteSub}>Plan transit time to campus.</Text>
                  </View>
                )
              ) : home || dayBlocks.length === 0 || rome ? null : (
                <View style={s.commuteCardMuted}>
                  <Text style={s.commuteSub}>
                    Add your home address in Profile to see leave-by and wake-up times here.
                  </Text>
                </View>
              )}

              {/* Class list + transition feasibility */}
              {dayBlocks.map((b, i) => {
                const t = i > 0 ? transitions[i - 1] : null;
                const st = t ? STATUS_STYLE[t.status] : null;
                const isPointed = !!pointed && pointed.block.key === b.key;
                const building = matchBuilding(buildings, b.section?.building);
                const directions = walkingDirectionsUrl(building, Platform.OS);
                return (
                  <View key={`${b.key}`}>
                    {t ? (
                      <View style={s.transRow}>
                        <View style={[s.transBadge, { backgroundColor: st.bg }]}>
                          <Text style={[s.transBadgeText, { color: st.color }]}>{st.text}</Text>
                        </View>
                        <Text style={s.transText}>
                          {t.gapMin} min gap
                          {t.neededMin != null
                            ? t.mode === 'shuttle'
                              ? ` · different campuses, shuttle needs about ${t.neededMin} min`
                              : ` · ${t.neededMin} min walk`
                            : ' · route unknown'}
                        </Text>
                      </View>
                    ) : null}
                    <View style={[s.classRow, isPointed && s.classRowNext]}>
                      <View style={s.orderBubble}><Text style={s.orderBubbleText}>{i + 1}</Text></View>
                      <View style={{ flex: 1 }}>
                        <View style={s.classCodeRow}>
                          <Text style={s.classCode}>{b.label}</Text>
                          {isPointed ? (
                            <View style={s.nextTag}>
                              <Text style={s.nextTagText}>{pointed.state === 'now' ? 'Now' : 'Next'}</Text>
                            </View>
                          ) : null}
                        </View>
                        <Text style={s.classMeta}>
                          {formatMinutes(b.startMin)} – {formatMinutes(b.endMin)}
                          {b.section?.building ? ` · ${b.section.building}` : ''}
                        </Text>
                      </View>
                      {directions ? (
                        <TouchableOpacity
                          style={s.directionsBtn}
                          hitSlop={slopTo(90, 30)}
                          onPress={() => Linking.openURL(directions).catch(() => {})}
                          accessibilityRole="link"
                          accessibilityLabel={`Walking directions to ${building.name} for ${b.label}`}
                        >
                          <Ionicons name="walk-outline" size={15} color={MAROON} />
                          <Text style={s.directionsText}>Directions</Text>
                        </TouchableOpacity>
                      ) : null}
                    </View>
                  </View>
                );
              })}

              {anyRouted ? (
                <Text style={s.routedNote}>Walking times from Apple Maps.</Text>
              ) : null}

              {transitions.some((t) => t.status === 'impossible') ? (
                <View style={s.impossibleRow}>
                  <Ionicons name="close-circle" size={15} color={DANGER.fg} style={{ marginTop: 2 }} />
                  <Text style={s.impossibleNote}>
                    An impossible transfer means these classes can't both be attended.
                    Swap one section before registration.
                  </Text>
                </View>
              ) : null}

              {/* Saved campus events for the day */}
              {eventEntries.length > 0 ? (
                <>
                  <Text accessibilityRole="header" style={s.eventsTitle}>Your events</Text>
                  {eventEntries.map(({ ev, building }) => (
                    <View key={ev.key} style={[s.classRow, s.eventRow]}>
                      <View style={s.eventBubble}>
                        <Ionicons name="calendar-outline" size={15} color={MAROON} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={s.classCode} numberOfLines={2}>{ev.title}</Text>
                        <Text style={s.classMeta}>
                          {eventTimeText(ev)}
                          {ev.location ? ` · ${ev.location}` : ''}
                        </Text>
                        {building ? null : <Text style={s.eventOffMap}>Not on the map</Text>}
                      </View>
                    </View>
                  ))}
                </>
              ) : null}

              {/* 8-RIDE (user request): evening classes -> safe ride home.
                  Loyola's LSC evening service, 6:30 PM–2:30 AM, campus +
                  Rogers Park. Booking is TripShot or phone — no public API. */}
              {endsInEvening(dayBlocks) ? (
                <View style={s.rideCard}>
                  <View style={s.commuteTitleRow}>
                    <Ionicons name="bus-outline" size={15} color={MAROON} />
                    <Text style={s.rideTitle}>Class ends after dark?</Text>
                  </View>
                  <Text style={s.rideText}>
                    8-RIDE gives Loyola students free evening rides around campus and
                    Rogers Park, 6:30 PM–2:30 AM.
                  </Text>
                  <View style={s.rideBtnRow}>
                    <TouchableOpacity
                      style={s.rideBtnPrimary}
                      onPress={() => Linking.openURL('https://luc.tripshot.com').catch(() => {})}
                      accessibilityLabel="Book an 8-RIDE in TripShot"
                    >
                      <Ionicons name="open-outline" size={13} color="#FFFFFF" />
                      <Text style={s.rideBtnPrimaryText}>Book a ride</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      style={s.rideBtnSecondary}
                      onPress={() => Linking.openURL(`tel:${EVENING_RIDE_PHONE.replace(/-/g, '')}`).catch(() => {})}
                      accessibilityLabel="Call 8-RIDE"
                    >
                      <Ionicons name="call-outline" size={13} color={MAROON} />
                      <Text style={s.rideBtnSecondaryText}>{EVENING_RIDE_PHONE}</Text>
                    </TouchableOpacity>
                  </View>
                  <Text style={s.rideHint}>
                    Booking opens TripShot. Sign in with your Loyola account.
                  </Text>
                </View>
              ) : null}
            </>
          )}
        </ScrollView>
      </View>
  );

  if (asScreen) return visible ? content : null;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      {content}
    </Modal>
  );
};

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#FFF', paddingTop: STATUSBAR_HEIGHT },
  // As a page: the navigator's header already clears the status bar.
  screen: { flex: 1, backgroundColor: SURFACE },
  header: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16, paddingBottom: 4,
  },
  title: { fontFamily: FONT_SEMI, fontSize: 24, color: '#1a1a1a' },
  closeBtn: { padding: 8 },
  closeText: { fontFamily: FONT_SEMI, fontSize: 18, color: MAROON },

  dayRow: { flexDirection: 'row', paddingHorizontal: 16, marginTop: 4, marginBottom: 4, gap: 8 },
  dayChip: {
    flex: 1, borderWidth: 1, borderColor: '#CCC', borderRadius: 14,
    paddingVertical: 6, alignItems: 'center',
  },
  dayChipOn: { backgroundColor: MAROON, borderColor: MAROON },
  dayChipText: { fontFamily: FONT_SEMI, fontSize: 15, color: '#444' },
  dayChipTextOn: { color: '#FFF' },

  emptyText: { fontFamily: FONT, fontSize: 17, color: STONE, textAlign: 'center', marginTop: 40 },

  commuteCard: {
    backgroundColor: '#EFF6FF', borderRadius: 10, padding: 12, marginBottom: 10,
  },
  commuteCardMuted: {
    backgroundColor: '#F6F6F6', borderRadius: 10, padding: 12, marginBottom: 10,
  },
  commuteTitleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  commuteTitle: { flex: 1, fontFamily: FONT_SEMI, fontSize: 17, color: '#1e40af' },
  commuteSub: { fontFamily: FONT, fontSize: 14, color: '#555', marginTop: 2 },
  trainRow: { flexDirection: 'row', alignItems: 'baseline', gap: 6, marginTop: 4 },
  trainLabel: { fontFamily: FONT, fontSize: 14, color: '#555' },
  trainTimes: { fontSize: 13, color: '#1e40af', fontVariant: ['tabular-nums'] },

  classRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    borderWidth: 1, borderColor: '#F0F0F0', borderRadius: 10, padding: 10,
  },
  orderBubble: {
    width: 28, height: 28, borderRadius: 14, backgroundColor: MAROON,
    alignItems: 'center', justifyContent: 'center',
  },
  orderBubbleText: { fontFamily: FONT_SEMI, fontSize: 14, color: '#FFF' },
  // The class in progress / next up (markNext): a maroon edge and wash.
  classRowNext: { borderColor: MAROON, backgroundColor: MAROON_WASH },
  classCodeRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  nextTag: { backgroundColor: MAROON, borderRadius: 4, paddingHorizontal: 6, paddingVertical: 1 },
  nextTagText: { fontSize: 11, fontWeight: '700', color: SURFACE, letterSpacing: 0.5 },
  directionsBtn: { flexDirection: 'row', alignItems: 'center', gap: 4, minHeight: 30, paddingLeft: 6 },
  directionsText: { fontSize: 13, fontWeight: '600', color: MAROON },
  classCode: { fontFamily: FONT_SEMI, fontSize: 17, color: '#333' },
  routedNote: { fontSize: 12, color: STONE, marginTop: 8 },
  mapNote: { fontSize: 13, color: STONE, lineHeight: 18, marginTop: 8, marginBottom: 4 },
  classMeta: { fontSize: 13, color: STONE },

  noClassText: { fontFamily: FONT, fontSize: 15, color: STONE, marginBottom: 4 },
  eventsTitle: { fontFamily: FONT, fontSize: 20, color: MAROON, marginTop: 14, marginBottom: 6 },
  eventRow: { marginBottom: 8 },
  eventBubble: {
    width: 28, height: 28, borderRadius: 14, backgroundColor: MAROON_WASH,
    alignItems: 'center', justifyContent: 'center',
  },
  eventOffMap: { fontSize: 13, color: STONE, fontStyle: 'italic', marginTop: 1 },

  transRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, paddingLeft: 12 },
  transBadge: { borderRadius: 10, paddingVertical: 2, paddingHorizontal: 9 },
  transBadgeText: { fontSize: 12, fontWeight: '700' },
  transText: { flex: 1, fontSize: 13, color: '#666' },

  impossibleRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginTop: 12 },
  impossibleNote: {
    flex: 1, fontFamily: FONT, fontSize: 14, color: DANGER.fg, lineHeight: 20,
  },
  rideCard: {
    backgroundColor: MAROON_WASH, borderRadius: 10, padding: 12, marginTop: 12,
    borderWidth: 1, borderColor: '#E8CDD9',
  },
  rideTitle: { flex: 1, fontFamily: FONT_SEMI, fontSize: 16, color: MAROON },
  rideText: { fontFamily: FONT, fontSize: 14, color: '#555', marginTop: 3, lineHeight: 19 },
  rideBtnRow: { flexDirection: 'row', gap: 8, marginTop: 9 },
  rideBtnPrimary: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    backgroundColor: MAROON, borderRadius: 10, paddingVertical: 7, paddingHorizontal: 14,
  },
  rideBtnPrimaryText: { fontFamily: FONT_MED, fontSize: 14, color: '#FFFFFF' },
  rideBtnSecondary: {
    flexDirection: 'row', alignItems: 'center', gap: 5,
    borderWidth: 1, borderColor: MAROON, borderRadius: 10, paddingVertical: 7, paddingHorizontal: 14,
  },
  rideBtnSecondaryText: { fontSize: 13, color: MAROON, fontVariant: ['tabular-nums'] },
  rideHint: { fontSize: 13, color: STONE, marginTop: 7, fontStyle: 'italic' },
});

export default ScheduleMapModal;
