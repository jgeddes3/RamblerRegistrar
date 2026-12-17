// seat-alert.js — the seat alert the user just tapped.
//
// The backend's watch poller pushes "Seat opened: COMP 271" with
// data { classNumber, termCode } (backend/watch-poller.js). Until now a tap
// only opened the app. SeatAlertGate turns the tap into the alert below and
// SeatAlertBanner shows it under the top bar.
//
// Why a banner and not the course pop-up straight away: on iOS a Modal can't
// be presented while another one is up (see modal-sequencing.js), and a tap
// can arrive with anything on screen. A banner waits underneath; its button
// opens the section once the user can reach it.
//
// One alert at a time, held in memory: a newer tap replaces an older one, and
// a restart clears it.

import { useSyncExternalStore } from 'react';

// The buttons under a seat alert. The backend sends categoryId 'seat-open'
// (backend/watch-poller.js SEAT_OPEN_CATEGORY: keep the two in step) and
// push.js registers the category with these two actions.
export const SEAT_OPEN_CATEGORY = 'seat-open';
export const ACTION_OPEN_LOCUS = 'open-locus';
export const ACTION_STOP_WATCHING = 'stop-watching';

// On Android "Stop watching" works without opening the app
// (seat-alert-background.js). The answer is a notice of the app's own, in this
// category, with one button that puts the watch back.
export const SEAT_WATCH_NOTICE_CATEGORY = 'seat-watch-stopped';
export const ACTION_UNDO_STOP = 'undo-stop-watching';

// Where students register. The app can't do it for them.
export const LOCUS_URL = 'https://locus.luc.edu';

const clean = (v, max) => (typeof v === 'string' || typeof v === 'number' ? String(v).trim().slice(0, max) : '');

// Android can hand a killed app its data as a JSON string.
const dataOf = (content) => {
  if (content && content.data && typeof content.data === 'object') return content.data;
  if (content && typeof content.dataString === 'string') {
    try {
      const parsed = JSON.parse(content.dataString);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch (e) {
      return {};
    }
  }
  return {};
};

// notification.date is seconds on iOS and milliseconds on Android.
const sentAtOf = (date) => {
  const n = Number(date);
  if (!Number.isFinite(n) || n <= 0) return null;
  return n < 1e12 ? Math.round(n * 1000) : n;
};

/**
 * A notification response (a tap on a notification, or on one of its
 * buttons) -> the seat alert it carries, or null when it isn't one.
 * { id, classNumber, termCode, courseCode, sectionNumber, title, body,
 *   sentAt (ms | null), action, kind }
 * courseCode and sectionNumber are '' on alerts from a backend that doesn't
 * send them yet. kind is '' on a seat alert and names the notice on one of the
 * app's own ("Stopped watching ..."), which is not news of a seat.
 */
export function seatAlertFromResponse(response) {
  const notification = response && response.notification;
  const request = notification && notification.request;
  const content = request && request.content;
  if (!content) return null;
  const data = dataOf(content);
  const classNumber = clean(data.classNumber, 12);
  const termCode = clean(data.termCode, 12);
  if (!classNumber || !termCode) return null;
  return {
    id: clean(request.identifier, 200) || `${termCode}_${classNumber}_${notification.date || ''}`,
    classNumber,
    termCode,
    courseCode: clean(data.courseCode, 20),
    sectionNumber: clean(data.sectionNumber, 12),
    title: clean(content.title, 120) || 'A seat opened',
    body: clean(content.body, 300),
    sentAt: sentAtOf(notification.date),
    action: clean(response.actionIdentifier, 120),
    kind: clean(data.kind, 20),
  };
}

// "COMP 271 Sec 002" / "COMP 271" / "that section": what to call the
// alert's section in a sentence.
export function seatAlertLabel(alert) {
  if (!alert || !alert.courseCode) return 'that section';
  return alert.sectionNumber ? `${alert.courseCode} Sec ${alert.sectionNumber}` : alert.courseCode;
}

// Built by hand for the same reason as seat-age.js: ICU versions differ on
// the space before AM/PM, and this text is read aloud and tested.
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const clock = (d) => {
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};
const sameDay = (a, b) =>
  a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();

// "Sent 2:14 PM today" / "Sent yesterday, 2:14 PM" / "Sent Dec 3", or '' when
// the alert carries no usable time. An alert tapped hours later is old news:
// the seat may be gone, so the banner says when it was sent.
export function sentLabel(sentAt, now = new Date()) {
  if (!sentAt) return '';
  const d = new Date(sentAt);
  if (Number.isNaN(d.getTime())) return '';
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (sameDay(d, now)) return `Sent ${clock(d)} today`;
  if (sameDay(d, yesterday)) return `Sent yesterday, ${clock(d)}`;
  return `Sent ${MONTHS[d.getMonth()]} ${d.getDate()}`;
}

// ---- the current alert -------------------------------------------------------
let _alert = null;
const _listeners = new Set();
// Responses already acted on. The OS keeps "the last response" around, so the
// same tap is offered again on every mount; each one counts once.
const _handled = new Set();

const emit = () => _listeners.forEach((l) => l());

export const getSeatAlert = () => _alert;

export function setSeatAlert(alert) {
  _alert = alert || null;
  emit();
}

export function clearSeatAlert() {
  if (_alert === null) return;
  _alert = null;
  emit();
}

export function subscribeSeatAlert(listener) {
  _listeners.add(listener);
  return () => _listeners.delete(listener);
}

// True the first time a response is seen, false after that.
export function claimResponse(alert) {
  const key = `${alert.id}|${alert.action}`;
  if (_handled.has(key)) return false;
  _handled.add(key);
  return true;
}

// Hand a claim back when the work failed, so the same button can be tried
// again.
export function releaseResponse(alert) {
  _handled.delete(`${alert.id}|${alert.action}`);
}

export function useSeatAlert() {
  return useSyncExternalStore(subscribeSeatAlert, getSeatAlert, getSeatAlert);
}

export function __resetSeatAlertForTests() {
  _alert = null;
  _handled.clear();
  _listeners.clear();
}
