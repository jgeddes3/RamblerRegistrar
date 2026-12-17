// widget-now.js — PURE: from the widget snapshot and a moment, what a widget
// should show, and the words for it. Zero react / firebase / native.
//
// This is the JavaScript twin of the iOS widget's Swift core
// (targets/widget/_shared/NextClass.swift and WidgetDisplay.swift). The Android
// widget is drawn from JS, so it needs the same answers here. Keep the two in
// step: the same snapshot at the same moment must read the same on both
// phones. __tests__/widget-now.test.js replays the Swift tests' cases against
// the shared fixture.
//
// All dates are device-local, as Calendar.current is on iOS.

export const LOOK_AHEAD_DAYS = 8; // a weekly schedule's next meeting is at most a week away
const APP_NAME = 'Rambler Registrar';
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// ---- dates -------------------------------------------------------------------
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const addDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const sameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// 'YYYY-MM-DD' -> the start of that day, or null.
function dayOf(text) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(text || ''));
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

// `minutes` after midnight on `day`, by the clock (a daylight-saving day still
// gets the wall-clock time).
const timeOn = (day, minutes) =>
  new Date(day.getFullYear(), day.getMonth(), day.getDate(), Math.floor(minutes / 60), minutes % 60, 0);

// ---- occurrences ---------------------------------------------------------------
/**
 * Every class meeting on days from `from`'s day up to `days` days later,
 * inside the term, in start order.
 * -> [{ block, start, end, leaveBy: Date|null, leave: {min, travelMin, mode}|null }]
 * leaveBy is only on the first class of its day, when the app could time it.
 */
export function occurrences(snapshot, from, days = LOOK_AHEAD_DAYS) {
  if (!snapshot || !snapshot.term || !Array.isArray(snapshot.blocks) || snapshot.blocks.length === 0) return [];
  const termStart = dayOf(snapshot.term.start);
  const termEnd = dayOf(snapshot.term.end);
  let firstDay = startOfDay(from);
  if (termStart && termStart > firstDay) firstDay = termStart;

  const out = [];
  for (let offset = 0; offset < Math.max(days, 0); offset++) {
    const date = addDays(firstDay, offset);
    if (termEnd && date > termEnd) break;
    const weekday = date.getDay() + 1; // 1 = Sunday, as the snapshot counts
    const todays = snapshot.blocks
      .filter((b) => b.weekday === weekday)
      .sort((a, b) => a.startMin - b.startMin || a.endMin - b.endMin);
    todays.forEach((block, index) => {
      let leaveBy = null;
      let leave = null;
      const info = snapshot.leaveBy && snapshot.leaveBy[String(weekday)];
      if (index === 0 && info && info.min >= 0 && info.min < block.startMin) {
        leaveBy = timeOn(date, info.min);
        leave = info;
      }
      out.push({ block, start: timeOn(date, block.startMin), end: timeOn(date, block.endMin), leaveBy, leave });
    });
  }
  return out.sort((a, b) => a.start - b.start || a.end - b.end);
}

// ---- content -------------------------------------------------------------------
/**
 * What there is to show.
 * read: the stored snapshot object, null (nothing stored: signed out, or the
 * app has not run since install), or 'unreadable' (stored but not a snapshot
 * this code understands).
 * -> { kind: 'signedOut' | 'needsApp' | 'noTerm' }
 *  | { kind: 'noClasses' | 'termOver', termLabel }
 *  | { kind: 'schedule', termLabel, current, next, later }
 * later: the classes after `next` on the same day as `next`.
 */
export function widgetContent(read, now = new Date()) {
  if (read == null) return { kind: 'signedOut' };
  if (read === 'unreadable' || typeof read !== 'object' || read.v !== 1 || !Array.isArray(read.blocks)) {
    return { kind: 'needsApp' };
  }
  if (!read.term) return { kind: 'noTerm' };
  const termLabel = read.term.label || '';
  if (read.blocks.length === 0) return { kind: 'noClasses', termLabel };

  const all = occurrences(read, now, LOOK_AHEAD_DAYS);
  const current = all.find((o) => o.start <= now && now < o.end) || null;
  const next = all.find((o) => o.start > now) || null;
  if (!current && !next) return { kind: 'termOver', termLabel };
  const later = next ? all.filter((o) => o.start > next.start && sameDay(o.start, next.start)) : [];
  return { kind: 'schedule', termLabel, current, next, later };
}

/** The next moment the widget's face changes after `now`, or null. */
export function nextChangeAfter(read, now = new Date()) {
  if (!read || typeof read !== 'object' || !read.term || !Array.isArray(read.blocks)) return null;
  const moments = [addDays(startOfDay(now), 1)]; // midnight: "Tomorrow" becomes "Today"
  for (const o of occurrences(read, now, LOOK_AHEAD_DAYS)) moments.push(o.start, o.end);
  const upcoming = moments.filter((m) => m > now).sort((a, b) => a - b);
  return upcoming[0] || null;
}

// ---- words ---------------------------------------------------------------------
const clock = (h, m) => `${h % 12 === 0 ? 12 : h % 12}:${m < 10 ? `0${m}` : m}`;
const period = (h) => (h >= 12 ? 'PM' : 'AM');

/** '10:25 AM' */
export const timeText = (d) => `${clock(d.getHours(), d.getMinutes())} ${period(d.getHours())}`;

/** '10:25 – 11:15 AM', or '11:30 AM – 12:45 PM' across noon. */
export function rangeText(start, end) {
  if (period(start.getHours()) === period(end.getHours())) {
    return `${clock(start.getHours(), start.getMinutes())} – ${clock(end.getHours(), end.getMinutes())} ${period(end.getHours())}`;
  }
  return `${timeText(start)} – ${timeText(end)}`;
}

const daysAway = (date, now) => Math.round((startOfDay(date) - startOfDay(now)) / 86400000);

/** 'Today', 'Tomorrow', 'Wednesday' (within a week), 'Aug 24' (further). */
export function dayName(date, now) {
  const away = daysAway(date, now);
  if (away <= 0) return 'Today';
  if (away === 1) return 'Tomorrow';
  if (away < 7) return WEEKDAYS[date.getDay()];
  return `${MONTHS[date.getMonth()]} ${date.getDate()}`;
}

// 'at 2:00 PM' today, 'tomorrow at 9:00 AM', 'Wednesday at 9:00 AM'.
function whenPhrase(o, now) {
  const t = timeText(o.start);
  const away = daysAway(o.start, now);
  if (away <= 0) return `at ${t}`;
  if (away === 1) return `tomorrow at ${t}`;
  return `${dayName(o.start, now)} at ${t}`;
}

/**
 * The words for getting to a class from the one before it.
 * fromHere: the reader is sitting in the class being left.
 * -> { line, warning, mode: 'walk'|'shuttle' }
 */
export function walkText(walk, fromHere) {
  if (walk.mode === 'shuttle') {
    return { line: fromHere ? 'Next: other campus' : 'Other campus', warning: walk.status === 'impossible', mode: 'shuttle' };
  }
  if (walk.status === 'tight') return { line: `Tight: ${walk.min} min walk`, warning: true, mode: 'walk' };
  if (walk.min <= 0) return { line: 'Same building', warning: false, mode: 'walk' };
  return { line: fromHere ? `${walk.min} min walk from here` : `${walk.min} min walk`, warning: false, mode: 'walk' };
}

const rowOf = (o) => ({ time: timeText(o.start), code: o.block.code, place: o.block.place, color: o.block.color || null });

/**
 * Content -> what is written on the widget.
 * -> { kind: 'message', title, detail }
 *  | { kind: 'class', eyebrow, code, title, headlineTime, when, range, place,
 *      leaveLine, footnote, walkLine, walkWarning, walkMode, color, rows, weekday }
 * rows: the classes after this one on the same day, [{ time, code, place, color }].
 * weekday: the day this class is on (1 = Sunday), for the tap's day-map link.
 */
export function widgetDisplay(content, now = new Date()) {
  switch (content.kind) {
    case 'signedOut':
      return { kind: 'message', title: APP_NAME, detail: 'Open the app and sign in to see your next class.' };
    case 'needsApp':
      return { kind: 'message', title: APP_NAME, detail: 'Open the app to refresh your schedule.' };
    case 'noTerm':
      return { kind: 'message', title: 'No classes', detail: 'No term is in session.' };
    case 'noClasses':
      return { kind: 'message', title: 'No classes yet', detail: `Add classes to your ${content.termLabel} schedule in the app.` };
    case 'termOver':
      return { kind: 'message', title: 'No more classes', detail: `${content.termLabel} has ended.` };
    default:
      break;
  }

  const { current, next, later } = content;
  // A class in progress leads; what comes next is its footnote.
  if (current) {
    let footnote = null;
    let rows = [];
    let walk = null;
    if (next) {
      footnote = `Next: ${next.block.code} ${whenPhrase(next, now)}`;
      if (sameDay(next.start, now)) {
        rows = [next, ...later].map(rowOf);
        if (next.block.walk) walk = walkText(next.block.walk, true);
      }
    }
    const until = `Until ${timeText(current.end)}`;
    return {
      kind: 'class',
      eyebrow: 'NOW',
      code: current.block.code,
      title: current.block.title,
      headlineTime: until,
      when: until,
      range: rangeText(current.start, current.end),
      place: current.block.place,
      leaveLine: null,
      footnote,
      walkLine: walk ? walk.line : null,
      walkWarning: walk ? walk.warning : false,
      walkMode: walk ? walk.mode : 'walk',
      color: current.block.color || null,
      rows,
      weekday: current.block.weekday,
    };
  }

  const away = daysAway(next.start, now);
  const startText = timeText(next.start);
  // Between two classes today: the trip from the last one. (A class on a
  // later day is that day's first, which has leave-by instead.)
  const walk = away <= 0 && next.block.walk ? walkText(next.block.walk, false) : null;
  return {
    kind: 'class',
    eyebrow: away <= 0 ? 'NEXT CLASS' : dayName(next.start, now).toUpperCase(),
    code: next.block.code,
    title: next.block.title,
    headlineTime: startText,
    when: away <= 0 ? startText : `${dayName(next.start, now)}, ${startText}`,
    range: rangeText(next.start, next.end),
    place: next.block.place,
    leaveLine: next.leaveBy ? `Leave by ${timeText(next.leaveBy)}` : null,
    footnote: null,
    walkLine: walk ? walk.line : null,
    walkWarning: walk ? walk.warning : false,
    walkMode: walk ? walk.mode : 'walk',
    color: next.block.color || null,
    rows: later.map(rowOf),
    weekday: next.block.weekday,
  };
}
