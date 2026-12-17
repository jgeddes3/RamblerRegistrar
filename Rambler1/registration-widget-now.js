// registration-widget-now.js — PURE: from the registration snapshot
// (registration-plan.js) and a moment, what a registration widget shows, and
// the words for it. Zero react / firebase / native.
//
// The JavaScript twin of the iOS registration widget's Swift core
// (targets/widget/_shared/RegistrationCountdown.swift). The Android widget is
// drawn from JS, so it needs the same answers here: the same snapshot at the
// same moment must read the same on both phones. The tests replay the Swift
// tests' cases against the shared fixture.
//
// One difference, by necessity: iOS runs a live clock in the last day.
// Android's widget cannot tick, so it keeps "Today" / "Tomorrow" with the
// time; the ticking countdown on Android is the registration-day
// notification.

import { REGISTRATION_SNAPSHOT_VERSION } from './registration-plan';
import { timeText } from './widget-now';

export const OPEN_DAYS = 7; // how long "Open now" stays up after the window opens
const APP_NAME = 'Rambler Registrar';
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const ESTIMATE_NOTE = 'Estimate. Check LOCUS.';

const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const daysAway = (date, now) => Math.round((startOfDay(date) - startOfDay(now)) / 86400000);
const isRisky = (c) => c.risk === 'full' || c.risk === 'tight';

/**
 * read: the stored snapshot object, null (nothing stored), or 'unreadable'.
 * -> { kind: 'signedOut' | 'needsApp' | 'noTime' }
 *  | { kind: 'over', termLabel }
 *  | { kind: 'upcoming' | 'open', termLabel, opensAt: Date, isEstimate, classes }
 */
export function registrationContent(read, now = new Date()) {
  if (read == null) return { kind: 'signedOut' };
  if (
    read === 'unreadable' || typeof read !== 'object' ||
    read.v !== REGISTRATION_SNAPSHOT_VERSION || !read.term || !Array.isArray(read.classes)
  ) {
    return { kind: 'needsApp' };
  }
  const opensAt = read.opensAt ? new Date(read.opensAt) : null;
  if (!opensAt || Number.isNaN(opensAt.getTime())) return { kind: 'noTime' };
  const termLabel = read.term.label || '';
  const info = { termLabel, opensAt, isEstimate: read.source !== 'yours', classes: read.classes };
  if (now < opensAt) return { kind: 'upcoming', ...info };
  const end = new Date(opensAt.getFullYear(), opensAt.getMonth(), opensAt.getDate() + OPEN_DAYS,
    opensAt.getHours(), opensAt.getMinutes(), opensAt.getSeconds());
  if (now < end) return { kind: 'open', ...info };
  return { kind: 'over', termLabel };
}

/** 'Wed, Apr 14 at 10:00 AM', the way the app writes it in Profile. */
export const whenLong = (d) => `${WEEKDAYS[d.getDay()]}, ${MONTHS[d.getMonth()]} ${d.getDate()} at ${timeText(d)}`;

/** 'Today', 'Tomorrow', 'In 12 days', by calendar day. */
export function daysUntil(date, now) {
  const days = daysAway(date, now);
  if (days <= 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `In ${days} days`;
}

const count = (n) => (n === 1 ? '1 class' : `${n} classes`);

// classNumber: what to type into LOCUS ('' when no section is picked yet).
// risk: only the ones worth a mark.
const rowOf = (c) => ({
  classNumber: c.classNumber || '',
  label: c.section ? `${c.code} · ${c.section}` : c.code,
  risk: isRisky(c) ? c.risk : null,
});

/**
 * Content -> what is written on the widget.
 * -> { kind: 'message', title, detail }
 *  | { kind: 'info', eyebrow, term, headline, when, isEstimate, summary,
 *      summaryWarns, estimateNote, rows: [{ classNumber, label, risk }] }
 */
export function registrationDisplay(content, now = new Date()) {
  switch (content.kind) {
    case 'signedOut':
      return { kind: 'message', title: APP_NAME, detail: 'Open the app and sign in to see when you register.' };
    case 'needsApp':
      return { kind: 'message', title: APP_NAME, detail: 'Open the app to refresh your registration time.' };
    case 'noTime':
      return { kind: 'message', title: 'Registration', detail: 'Add your class year or your registration time in Profile.' };
    case 'over':
      return {
        kind: 'message', title: 'Registration',
        detail: `${content.termLabel} registration week is over. Open the app for the next one.`,
      };
    default:
      break;
  }

  const { classes } = content;
  if (content.kind === 'open') {
    return {
      kind: 'info',
      eyebrow: 'REGISTRATION OPEN',
      term: content.termLabel,
      headline: 'Open now',
      when: `Since ${whenLong(content.opensAt)}`,
      isEstimate: content.isEstimate,
      summary: classes.length === 0 ? 'No classes planned yet' : `${count(classes.length)} to register`,
      summaryWarns: false,
      estimateNote: null,
      rows: classes.map(rowOf),
    };
  }

  const atRisk = classes.filter(isRisky).length;
  let summary;
  if (classes.length === 0) summary = 'No classes planned yet';
  else if (atRisk > 0) summary = `${count(classes.length)}, ${atRisk} may be full`;
  else summary = count(classes.length);
  return {
    kind: 'info',
    eyebrow: 'REGISTRATION',
    term: content.termLabel,
    headline: daysUntil(content.opensAt, now),
    when: whenLong(content.opensAt),
    isEstimate: content.isEstimate,
    summary,
    summaryWarns: atRisk > 0,
    estimateNote: content.isEstimate ? ESTIMATE_NOTE : null,
    rows: classes.map(rowOf),
  };
}
