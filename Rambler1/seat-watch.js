// seat-watch.js — PURE: the classes a student is watching for a seat, as the
// small document a widget draws from, and the words on its face.
// Zero react / firebase / native.
//
// A watch is a section the student wants and could not get (the bell on a
// full section). The Android seat-watch widget lists them with what LOCUS
// last said about each, and has a refresh button (widget-android.js).
//
// What is NOT in the snapshot: the account id. Only class codes and seats.

export const SEAT_WATCH_VERSION = 1;

const text = (v, max) => (v == null ? '' : String(v).trim().slice(0, max));
const isDate = (d) => d instanceof Date && !Number.isNaN(d.getTime());

// 'open' | 'full' | 'waitlist' | 'unknown', from a section row.
function stateOf(section) {
  const status = String(section.status || '').toLowerCase();
  const cap = Number(section.enrollment_cap) || 0;
  const left = cap > 0 ? cap - (Number(section.enrollment_total) || 0) : null;
  if (status.includes('wait')) return 'waitlist';
  if (left !== null) return left > 0 && !status.includes('closed') ? 'open' : 'full';
  if (status === 'open') return 'open';
  if (status.includes('closed')) return 'full';
  return 'unknown';
}

const STATE_ORDER = { open: 0, waitlist: 1, full: 2, unknown: 3 };

/**
 * sections: the watched sections' rows (firestore-data's snake_case rows).
 * -> { v, generatedAt (ISO), rows: [{ code, section, classNumber, state,
 *      seatsLeft: number|null, readAt: ISO|null }] }
 * Open sections first (that is what the student is waiting for), then by code.
 * readAt is when LOCUS was last read for that section, when the row says.
 */
export function buildSeatWatchSnapshot({ sections, now = new Date() } = {}) {
  const rows = (sections || [])
    .map((s) => {
      const code = text(`${s.subject || ''} ${s.catalog_number || ''}`, 20).toUpperCase();
      if (!code) return null;
      const cap = Number(s.enrollment_cap) || 0;
      const state = stateOf(s);
      return {
        code,
        section: text(s.section_number, 12),
        classNumber: text(s.class_number, 12),
        state,
        seatsLeft: cap > 0 ? Math.max(0, cap - (Number(s.enrollment_total) || 0)) : null,
        readAt: typeof s.enrollment_read_at === 'string' && s.enrollment_read_at ? s.enrollment_read_at : null,
      };
    })
    .filter(Boolean)
    .sort(
      (a, b) =>
        STATE_ORDER[a.state] - STATE_ORDER[b.state] ||
        a.code.localeCompare(b.code) ||
        a.section.localeCompare(b.section)
    );
  return { v: SEAT_WATCH_VERSION, generatedAt: now.toISOString(), rows };
}

// The same snapshot apart from when it was made?
export function sameSeatWatchSnapshot(a, b) {
  if (!a || !b) return a === b;
  const strip = ({ generatedAt, ...rest }) => rest;
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

// ---- words ---------------------------------------------------------------------
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const clock = (d) => {
  const h = d.getHours();
  const m = d.getMinutes();
  return `${h % 12 === 0 ? 12 : h % 12}:${m < 10 ? `0${m}` : m} ${h >= 12 ? 'PM' : 'AM'}`;
};
const sameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

/** '10:02 AM' today, 'yesterday 4:10 PM', 'Apr 9, 4:10 PM' before that. */
export function whenText(date, now = new Date()) {
  if (sameDay(date, now)) return clock(date);
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(date, yesterday)) return `yesterday ${clock(date)}`;
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${clock(date)}`;
}

function seatsText(row) {
  if (row.state === 'open') {
    if (row.seatsLeft == null) return 'Open';
    return `${row.seatsLeft} ${row.seatsLeft === 1 ? 'seat' : 'seats'} open`;
  }
  if (row.state === 'waitlist') return 'Wait list';
  if (row.state === 'full') return 'Full';
  return 'Not known';
}

/**
 * What the widget shows.
 * read: the stored snapshot, null (nothing stored: signed out, or the app
 * has not run since install), or 'unreadable'.
 * -> { kind: 'message', title, detail }
 *  | { kind: 'list', headline, asOf, rows: [{ title, seats, state }] }
 * headline counts what matters: '1 of 3 has a seat' / 'No seats yet'.
 * asOf is when LOCUS was last read for these sections (the newest reading),
 * or when the list was last checked if the rows carry no reading time.
 */
export function seatWatchDisplay(read, now = new Date()) {
  if (read == null) {
    return { kind: 'message', title: 'Seat watch', detail: 'Open the app and sign in to see the classes you are watching.' };
  }
  if (read === 'unreadable' || typeof read !== 'object' || read.v !== SEAT_WATCH_VERSION || !Array.isArray(read.rows)) {
    return { kind: 'message', title: 'Seat watch', detail: 'Open the app to refresh your watched classes.' };
  }
  if (read.rows.length === 0) {
    return { kind: 'message', title: 'No classes watched', detail: 'In the app, tap the bell on a full section to watch it for a seat.' };
  }

  const open = read.rows.filter((r) => r.state === 'open').length;
  const total = read.rows.length;
  let headline;
  if (open === 0) headline = 'No seats yet';
  else if (total === 1) headline = 'A seat is open';
  else headline = `${open} of ${total} ${open === 1 ? 'has' : 'have'} a seat`;

  const readings = read.rows.map((r) => (r.readAt ? new Date(r.readAt) : null)).filter(isDate);
  const newest = readings.length ? new Date(Math.max(...readings.map((d) => d.getTime()))) : null;
  const checked = new Date(read.generatedAt);
  const asOf = newest
    ? `LOCUS read ${whenText(newest, now)}`
    : isDate(checked) ? `Checked ${whenText(checked, now)}` : '';

  return {
    kind: 'list',
    headline,
    asOf,
    rows: read.rows.map((r) => ({
      title: r.section ? `${r.code}-${r.section}` : r.code,
      seats: seatsText(r),
      state: r.state,
    })),
  };
}
