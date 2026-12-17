// registration-alarm.js — "Set a phone alarm for my registration": a real
// alarm in the phone's clock app, a few minutes before the student's window
// opens. Android only (modules/rambler-android asks the clock app).
//
// Android's clock alarms have a time of day, not a date: an alarm set for
// 3:50 PM rings the next time it is 3:50 PM. So this is only offered when
// that next time IS registration: inside the 24 hours before the alarm would
// ring. Earlier than that the alarm would go off a day early; later than the
// alarm time it would go off tomorrow.
//
// Nothing here throws, and where the native module is missing every call is
// a no-op that says so.

import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';

export const ALARM_LEAD_MINUTES = 10;
const DAY_MS = 86400000;

const isDate = (d) => d instanceof Date && !Number.isNaN(d.getTime());
const clock = (d) => {
  const h = d.getHours();
  const m = d.getMinutes();
  return `${h % 12 === 0 ? 12 : h % 12}:${m < 10 ? `0${m}` : m} ${h >= 12 ? 'PM' : 'AM'}`;
};

/**
 * The alarm to set for a window, or null when a clock alarm would ring on
 * the wrong day (see above) or there is no window.
 * -> { at: Date, hour, minute, timeText: '3:50 PM', label }
 */
export function registrationAlarm({ opensAt, termLabel, now = new Date(), leadMinutes = ALARM_LEAD_MINUTES } = {}) {
  if (!isDate(opensAt)) return null;
  const at = new Date(opensAt.getTime() - leadMinutes * 60000);
  const until = at - now;
  if (until <= 0 || until >= DAY_MS) return null;
  return {
    at,
    hour: at.getHours(),
    minute: at.getMinutes(),
    timeText: clock(at),
    label: `${termLabel ? `${termLabel} registration` : 'Registration'} opens at ${clock(opensAt)}`,
  };
}

let _native; // undefined = not looked up yet, null = not in this build
function native() {
  if (_native === undefined) {
    try {
      _native = Platform.OS === 'android' ? requireOptionalNativeModule('RamblerAndroid') || null : null;
    } catch (e) {
      _native = null;
    }
  }
  return _native;
}

export const clockAlarmSupported = () => {
  const mod = native();
  return !!mod && typeof mod.setClockAlarm === 'function';
};

/**
 * Ask the phone's clock app to set the alarm.
 * Resolves 'set', 'no-clock-app' (nothing on the phone takes alarms),
 * 'unsupported' (not Android, or an older build), or 'failed'.
 */
export async function setClockAlarm(alarm) {
  if (!clockAlarmSupported()) return 'unsupported';
  if (!alarm) return 'failed';
  try {
    const ok = await native().setClockAlarm(alarm.hour, alarm.minute, alarm.label);
    return ok === true ? 'set' : 'no-clock-app';
  } catch (e) {
    console.log('[alarm] not set:', e.message || String(e));
    return 'failed';
  }
}

export function __resetRegistrationAlarmForTests() {
  _native = undefined;
}
