// widget-snapshot.js — PURE: the small picture of the schedule that the
// Home Screen / Lock Screen widget draws from. Zero react / firebase / native.
//
// The widget is a separate program (Swift, in targets/widget) that can't see
// Firestore or the signed-in session. So the app hands it everything it needs
// in one JSON document, written to storage the two share (widget-bridge.js).
// Classes repeat weekly, so one snapshot is enough for the widget to work out
// "next class" for the rest of the term without the app running.
//
// All parsing happens here, where it is already tested: the snapshot holds
// minutes and weekday numbers, never LOCUS strings like "MoWeFr" or "10:25AM".
//
// What is NOT in it: the account id, the home address or its coordinates.
// A leave-by time is included (minutes, per weekday) because it is on the
// widget's face; where home is, is not.
//
// The Swift side decodes this in targets/widget/_shared/ScheduleSnapshot.swift.
// Change the shape in both places and bump SNAPSHOT_VERSION: a widget that
// meets a version it doesn't know asks the user to open the app.

import { sectionsToBlocks } from './schedule-utils';
import { leaveByForDay } from './leave-by';
import { dayTransitions } from './commute-utils';
import { termDatesFor } from './term';

export const SNAPSHOT_VERSION = 1;

// LOCUS day token -> weekday number as Swift's Calendar counts them
// (1 = Sunday ... 7 = Saturday), so the widget compares without a table.
const WEEKDAY = { Su: 1, Mo: 2, Tu: 3, We: 4, Th: 5, Fr: 6, Sa: 7 };

const pad2 = (n) => String(n).padStart(2, '0');
// A local calendar date, no time zone: the term runs on campus days.
const ymd = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const text = (v, max) => (v == null ? '' : String(v).trim().slice(0, max));

// Room strings often embed the building ("Dumbach Hall-Room 227"): don't say
// it twice (the same rule CourseDetailModal uses).
export function placeOf(section) {
  const building = text(section && section.building, 60);
  const room = text(section && section.room, 60);
  if (room && building && room.toLowerCase().includes(building.toLowerCase())) return room;
  return [building, room].filter(Boolean).join(' ').slice(0, 80);
}

/**
 * loaded: what in-session-schedule.loadInSessionSchedule resolved
 * ({ state: 'summer' } or { state: 'ok', term, sections, buildings }).
 * home: the primary saved location ({ latitude, longitude }) or null.
 *
 * -> {
 *   v, generatedAt (ISO),
 *   term: { code, label, start: 'YYYY-MM-DD', end: 'YYYY-MM-DD' } | null,
 *   blocks: [{ weekday, startMin, endMin, code, title, place, color, walk? }],
 *   leaveBy: { '<weekday>': { min, travelMin, mode: 'walk'|'transit' } },
 * }
 * term null = no term in session. blocks are sorted by weekday, then start.
 * leaveBy has an entry only for days whose first class can be timed from home.
 * walk is how to get to a class from the one before it that day, the same
 * numbers the day map shows (commute-utils.dayTransitions):
 *   { min, gapMin, mode: 'walk'|'shuttle', status: 'ok'|'tight'|'impossible' }
 * min is the minutes needed (0 = same building; shuttle = the other campus),
 * gapMin the minutes between the two classes. It is
 * left out for the first class of a day, when either building can't be
 * placed, and when the two classes overlap (a conflict, not a walk).
 *
 * walk was added without a version bump: it is optional on both sides, so a
 * snapshot written before it existed still reads, and so does a new one in
 * an older widget.
 * null when `loaded` is a failed read: there is nothing true to write.
 */
export function buildWidgetSnapshot({ loaded, home, now = new Date() } = {}) {
  if (!loaded || (loaded.state !== 'ok' && loaded.state !== 'summer')) return null;
  const base = { v: SNAPSHOT_VERSION, generatedAt: now.toISOString() };
  if (loaded.state === 'summer') return { ...base, term: null, blocks: [], leaveBy: {} };

  const { term, sections, buildings } = loaded;
  // The loader says when the term runs; an answer without dates (an older
  // caller, a test) falls back to the calendar's.
  const dates = loaded.dates !== undefined ? loaded.dates : termDatesFor(term);
  const all = sectionsToBlocks(sections || []);

  // Block key -> how to reach it from the class before it that day.
  const walkByKey = {};
  for (const day of Object.keys(WEEKDAY)) {
    const dayBlocks = all.filter((b) => b.day === day);
    for (const t of dayTransitions(dayBlocks, buildings)) {
      if (t.neededMin == null || t.gapMin < 0) continue;
      walkByKey[t.to.key] = { min: t.neededMin, gapMin: t.gapMin, mode: t.mode, status: t.status };
    }
  }

  const blocks = all
    .filter((b) => WEEKDAY[b.day] && Number.isFinite(b.startMin) && Number.isFinite(b.endMin))
    .map((b) => ({
      weekday: WEEKDAY[b.day],
      startMin: b.startMin,
      endMin: b.endMin,
      code: text(b.label, 20),
      title: text(b.section && b.section.title, 80),
      place: placeOf(b.section),
      color: b.color,
      ...(walkByKey[b.key] ? { walk: walkByKey[b.key] } : {}),
    }))
    .sort((a, b) => a.weekday - b.weekday || a.startMin - b.startMin || a.endMin - b.endMin);

  const leaveBy = {};
  if (home) {
    for (const day of Object.keys(WEEKDAY)) {
      const dayBlocks = all.filter((b) => b.day === day);
      if (!dayBlocks.length) continue;
      const leave = leaveByForDay(home, dayBlocks, buildings);
      if (!leave || leave.leaveByMin < 0) continue;
      leaveBy[String(WEEKDAY[day])] = { min: leave.leaveByMin, travelMin: leave.travelMin, mode: leave.mode };
    }
  }

  return {
    ...base,
    term: {
      code: String(term.code),
      label: text(term.label, 40),
      start: dates ? ymd(dates.start) : null,
      end: dates ? ymd(dates.end) : null,
    },
    blocks,
    leaveBy,
  };
}

// The same snapshot apart from when it was made? Then there is nothing new to
// hand the widget.
export function sameSnapshot(a, b) {
  if (!a || !b) return a === b;
  const strip = ({ generatedAt, ...rest }) => rest;
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}
