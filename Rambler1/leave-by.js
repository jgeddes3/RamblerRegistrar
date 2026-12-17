// leave-by.js — PURE: which "time to leave" reminders to set, and when.
// Zero react / firebase / notifications; leave-by-reminders.js does the
// device side.
//
// The Schedule map already works out when to leave home for the first class
// of a day (commute-utils.homeCommute, cta.transitEstimate). Until now that
// only ever showed on screen. This turns the same numbers into one reminder
// per class day.
//
// One-off reminders for the next few weeks, not a weekly repeat: a repeating
// notification has no end date, so it would keep firing after the term ends
// or the schedule changes if the app is never opened again. A dated list runs
// out by itself, and every sync (leave-by-reminders.js) rebuilds it.
//
// There is no academic calendar in the app, so breaks and finals week are not
// skipped: the Home tab's "today" card has the same limit.

import { sectionsToBlocks } from './schedule-utils';
import { homeCommute, matchBuilding, HOME_BUFFER_MINUTES } from './commute-utils';
import { transitEstimate } from './cta';
import { formatMinutes } from './schedule-generator';

export const LEAD_MINUTES = 10; // the reminder comes this long before leave-by
export const HORIZON_DAYS = 28; // how far ahead reminders are set
export const LEAVE_BY_KIND = 'leave-by';
export const LEAVE_BY_ID_PREFIX = 'leave-by-';

const JS_DOW_TO_DAY = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const pad2 = (n) => String(n).padStart(2, '0');

/**
 * When to leave home for the first class in dayBlocks (one day's blocks from
 * schedule-utils.sectionsToBlocks). The same answer the Schedule map shows:
 * a walk when home is in walking range, a Red Line estimate beyond it.
 * null when there is no home, no class, or the building can't be placed.
 * -> { leaveByMin, travelMin, mode: 'walk'|'transit', firstBlock, building }
 */
export function leaveByForDay(home, dayBlocks, buildings) {
  const commute = homeCommute(home, dayBlocks, buildings);
  if (!commute) return null;
  const building = matchBuilding(buildings, commute.firstBlock.section?.building);
  if (commute.mode === 'walk') {
    return {
      leaveByMin: commute.leaveByMin,
      travelMin: commute.minutes,
      mode: 'walk',
      firstBlock: commute.firstBlock,
      building,
    };
  }
  const transit = transitEstimate({ home, building });
  if (!transit) return null;
  return {
    leaveByMin: commute.firstBlock.startMin - transit.totalMin - HOME_BUFFER_MINUTES,
    travelMin: transit.totalMin,
    mode: 'transit',
    firstBlock: commute.firstBlock,
    building,
  };
}

function reminderText(leave) {
  const where = leave.building && leave.building.name ? ` in ${leave.building.name}` : '';
  const how = leave.mode === 'walk'
    ? `About a ${leave.travelMin} min walk.`
    : `About ${leave.travelMin} min by Red Line.`;
  return {
    title: `Leave by ${formatMinutes(leave.leaveByMin)} for ${leave.firstBlock.label}`,
    body: `Class starts at ${formatMinutes(leave.firstBlock.startMin)}${where}. ${how}`,
  };
}

/**
 * The reminders to have set right now.
 * sections: the in-session term's schedule rows. home: { latitude, longitude }.
 * termStart / termEnd: Dates; days outside them get nothing.
 * -> [{ id, fireAt: Date, title, body, data }] in date order. Days whose
 * reminder time has already passed are left out, as are days where leaving
 * would fall before midnight.
 */
export function planLeaveByReminders({
  sections, home, buildings, termStart, termEnd, now = new Date(), horizonDays = HORIZON_DAYS,
} = {}) {
  const blocks = sectionsToBlocks(sections || []);
  if (!blocks.length || !home) return [];
  const byDay = {};
  for (const b of blocks) (byDay[b.day] = byDay[b.day] || []).push(b);

  // One answer per weekday: the schedule repeats weekly.
  const leaveByDay = {};
  for (const day of Object.keys(byDay)) leaveByDay[day] = leaveByForDay(home, byDay[day], buildings);

  const out = [];
  for (let i = 0; i < horizonDays; i++) {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() + i);
    if (termStart && date < new Date(termStart.getFullYear(), termStart.getMonth(), termStart.getDate())) continue;
    if (termEnd && date > termEnd) break;
    const leave = leaveByDay[JS_DOW_TO_DAY[date.getDay()]];
    if (!leave) continue;
    const fireMin = leave.leaveByMin - LEAD_MINUTES;
    if (fireMin < 0) continue;
    const fireAt = new Date(date.getFullYear(), date.getMonth(), date.getDate(), Math.floor(fireMin / 60), fireMin % 60, 0);
    if (fireAt <= now) continue;
    out.push({
      id: `${LEAVE_BY_ID_PREFIX}${date.getFullYear()}${pad2(date.getMonth() + 1)}${pad2(date.getDate())}`,
      fireAt,
      ...reminderText(leave),
      data: { kind: LEAVE_BY_KIND },
    });
  }
  return out;
}
