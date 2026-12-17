// registration-day.js — PURE: what a student needs in front of them on the
// day their registration window opens. Zero react / firebase / native.
//
// Shared by both phones. Android shows it as a pinned notification with a
// native countdown (registration-day-android.js); iOS can draw the same
// summary on the Lock Screen. The countdown itself is drawn by the platform
// (it has to tick without the app running); this file supplies everything
// around it: whether it is time to show anything, the order to register in,
// and the words.
//
// The list and its order are NOT decided here: they come from
// registration-plan.js (classesToRegister), the one place every surface takes
// "your registration list" from, so the notification, the iOS widget and the
// app agree. This file adds what a notification needs on top: seats left, and
// sentences.

export const SHOW_FROM_HOURS = 24; // start showing a day ahead
export const KEEP_AFTER_HOURS = 3; // and keep it up while they are registering
const HOUR_MS = 3600000;

const isDate = (d) => d instanceof Date && !Number.isNaN(d.getTime());

/**
 * Where `now` is relative to the window.
 * -> 'none'   no window to plan against
 *    'early'  more than SHOW_FROM_HOURS away: nothing to show yet
 *    'soon'   inside the last day before it opens
 *    'open'   it has opened, within the last KEEP_AFTER_HOURS
 *    'over'   later than that
 */
export function registrationDayPhase(opensAt, now = new Date()) {
  if (!isDate(opensAt)) return 'none';
  const ms = opensAt - now;
  if (ms > SHOW_FROM_HOURS * HOUR_MS) return 'early';
  if (ms > 0) return 'soon';
  if (-ms <= KEEP_AFTER_HOURS * HOUR_MS) return 'open';
  return 'over';
}

/** Seats left, or null when LOCUS gave no capacity. */
function seatsLeft(c) {
  const cap = Number(c.enrollmentCap) || 0;
  if (cap <= 0) return null;
  return Math.max(0, cap - (Number(c.enrollmentTotal) || 0));
}

/** '3 seats', '1 seat', 'Full', 'Wait list', 'Closed', or '' when unknown. */
export function seatText(c) {
  const status = String((c && c.status) || '').toLowerCase();
  const left = c ? seatsLeft(c) : null;
  if (left === 0) return 'Full';
  if (status.includes('wait')) return 'Wait list';
  if (status.includes('closed')) return 'Closed';
  if (left == null) return status === 'open' ? 'Open' : '';
  return `${left} ${left === 1 ? 'seat' : 'seats'}`;
}

/**
 * One class as a line: 'COMP 271 #4127: 3 seats'. The class number is what
 * LOCUS asks for, so it is on the line when there is one. Seats are left off
 * when they are not known: 'COMP 271 #4127', or just 'COMP 271'.
 */
export function classLine(c) {
  const name = c.classNumber ? `${c.code} #${c.classNumber}` : String(c.code);
  const seats = seatText(c);
  return seats ? `${name}: ${seats}` : name;
}

const clock = (d) => {
  const h = d.getHours();
  const m = d.getMinutes();
  return `${h % 12 === 0 ? 12 : h % 12}:${m < 10 ? `0${m}` : m} ${h >= 12 ? 'PM' : 'AM'}`;
};

/**
 * Everything the platform needs to show registration day.
 *
 * @param {object} p
 * @param {Date} p.opensAt the student's window (registration-window.js)
 * @param {string} p.termLabel 'Fall 2027'
 * @param {Array} p.classes registration-plan.classesToRegister's list, already
 *   in the order to register, each optionally with enrollmentCap,
 *   enrollmentTotal and status (the section's seats)
 * @param {Array} [p.watching] sections on the watch list that are not on the
 *   schedule, same shape; listed after the classes
 * @param {Date|null} [p.seatsAsOf] when the seat counts were read
 * @param {Date} [p.now]
 * @param {boolean} [p.ahead] prepare the summary before the last day starts
 * @returns {null | { phase: 'soon'|'open', opensAtMs: number, title: string,
 *   titleWhenOpen: string, body: string, lines: string[], firstCode: string|null }}
 *   null when there is nothing to show (no window, too early, or over).
 *   title is what sits beside the countdown now; titleWhenOpen is what it
 *   becomes the moment the window opens (the platform makes that switch
 *   itself, with the app closed). lines are the classes in the
 *   order to register; body is the same thing as one sentence, for a
 *   collapsed notification.
 */
export function registrationDaySummary({
  opensAt, termLabel, classes, watching, seatsAsOf, now = new Date(), ahead = false,
} = {}) {
  let phase = registrationDayPhase(opensAt, now);
  // ahead: the caller is preparing what to show once the last day begins
  // (to hand to an alarm), so "too early" is written as "soon".
  if (ahead && phase === 'early') phase = 'soon';
  if (phase !== 'soon' && phase !== 'open') return null;

  const ordered = Array.isArray(classes) ? classes : [];
  const watched = Array.isArray(watching) ? watching : [];
  const lines = [...ordered.map(classLine), ...watched.map((c) => `Watching ${classLine(c)}`)];
  const term = termLabel ? `${termLabel} registration` : 'Registration';
  const titleWhenOpen = `${term} is open for you`;
  const title = phase === 'open' ? titleWhenOpen : `${term} opens at ${clock(opensAt)}`;

  let body;
  if (ordered.length === 0) {
    body = 'Add classes to your schedule in the app to see them here.';
  } else {
    const first = `Register ${ordered[0].code} first`;
    const shown = ordered.slice(0, 4).map((c) => {
      const seats = seatText(c);
      return seats ? `${c.code}: ${seats}` : String(c.code);
    });
    const more = ordered.length > 4 ? `, and ${ordered.length - 4} more` : '';
    body = `${first}. ${shown.join(', ')}${more}.`;
  }
  if (isDate(seatsAsOf) && [...ordered, ...watched].some((c) => seatText(c))) {
    body += ` Seats as of ${clock(seatsAsOf)}.`;
  }

  return {
    phase,
    opensAtMs: opensAt.getTime(),
    title,
    titleWhenOpen,
    body,
    lines,
    firstCode: ordered.length ? String(ordered[0].code) : null,
  };
}
