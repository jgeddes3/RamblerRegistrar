// screens/DayMapScreen.js — the day map as a page of its own (More stack).
//
// This is where a tap on the Home Screen widget lands (WidgetLinkGate): the
// map of the day the widget's class is on, with that class marked and a
// Directions link on every class.
//
// A page, not the pop-up Home uses for the same map: a link can arrive with
// anything on screen, and a Modal can't be presented over another one on
// iOS (see seat-alert.js). A page just waits underneath.
//
// route.params.day: a LOCUS day token ('Mo'); none means today. It shows the
// term in session, like Home's "today" card and the widget.
import React, { useCallback, useLayoutEffect, useState } from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useFocusEffect, useNavigation, useRoute } from '@react-navigation/native';
import { useAppContext } from '../AppContext';
import { fetchSchedule, getSectionsByClassNumbers, fetchBuildings } from '../firestore-data';
import { loadInSessionSchedule } from '../in-session-schedule';
import { loadSavedEvents, savedEventRowsForDay } from '../saved-events';
import { dayTokenFor } from '../widget-link';
import ScheduleMapModal from '../components/ScheduleMapModal';
import ErrorState from '../components/ErrorState';
import { FONT, MAROON, STONE, SURFACE } from '../theme';

const API = { fetchSchedule, getSectionsByClassNumbers, fetchBuildings };
const DAY_NAMES = { Su: 'Sunday', Mo: 'Monday', Tu: 'Tuesday', We: 'Wednesday', Th: 'Thursday', Fr: 'Friday', Sa: 'Saturday' };

export const dayMapTitle = (day, today) => (day === today ? "Today's Map" : `${DAY_NAMES[day] || 'Day'}'s Map`);

export default function DayMapScreen() {
  const navigation = useNavigation();
  const route = useRoute();
  const { user, userLocations } = useAppContext();
  const uid = user && !user.isAnonymous ? user.uid : null;

  // One "now" per visit: what is next must not shift under the reader, but
  // coming back to the page (or a second tap on the widget) starts afresh.
  const [now, setNow] = useState(() => new Date());
  const today = dayTokenFor(now);
  const asked = route.params && route.params.day;
  const askedDay = DAY_NAMES[asked] ? asked : null;
  const day = askedDay || today;

  // undefined = loading; otherwise what loadInSessionSchedule resolved.
  const [loaded, setLoaded] = useState(undefined);
  const [events, setEvents] = useState([]);

  // One read per visit. `at` is that visit's "now".
  const load = useCallback(async (at) => {
    setLoaded(undefined);
    const todayAt = dayTokenFor(at);
    const isToday = (askedDay || todayAt) === todayAt;
    const [result, saved] = await Promise.all([
      loadInSessionSchedule({ uid, api: API, now: at }),
      // Saved campus events carry a date, so they only belong on today's map.
      isToday ? loadSavedEvents(AsyncStorage, uid, at) : Promise.resolve([]),
    ]);
    setLoaded(result);
    setEvents(isToday ? savedEventRowsForDay(saved, at) : []);
  }, [uid, askedDay]);

  useFocusEffect(useCallback(() => {
    const at = new Date();
    setNow(at);
    load(at);
  }, [load]));

  useLayoutEffect(() => {
    navigation.setOptions({ title: dayMapTitle(day, today) });
  }, [navigation, day, today]);

  const home = (userLocations || []).find((l) => l.is_primary) || null;

  if (loaded === undefined) {
    return (
      <View style={s.center}>
        <ActivityIndicator size="large" color={MAROON} />
        <Text style={s.hint}>Loading your day...</Text>
      </View>
    );
  }
  if (loaded.state === 'failed') {
    return (
      <View style={s.page}>
        <ErrorState
          title="Couldn't load your schedule"
          message="Check your connection, then try again."
          onRetry={() => load(now)}
        />
      </View>
    );
  }
  if (loaded.state === 'summer') {
    return (
      <View style={s.center}>
        <Text style={s.empty}>No term is in session.</Text>
      </View>
    );
  }
  return (
    <ScheduleMapModal
      asScreen
      visible
      fixedDay={day}
      sections={loaded.sections}
      buildings={loaded.buildings}
      home={home}
      events={events}
      markNext
      now={now}
    />
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: SURFACE },
  center: { flex: 1, backgroundColor: SURFACE, alignItems: 'center', justifyContent: 'center', padding: 24 },
  hint: { fontFamily: FONT, fontSize: 16, color: STONE, marginTop: 10 },
  empty: { fontFamily: FONT, fontSize: 17, color: STONE, textAlign: 'center' },
});
