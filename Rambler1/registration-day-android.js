// registration-day-android.js — hands registration day to Android's native
// notification (modules/rambler-android): pinned, counting down to the
// student's window, their classes in the order to register, and a button to
// LOCUS.
//
// JS decides what it says and when it starts (registration-day.js); the
// native side keeps the countdown ticking and makes it appear on the day
// without the app running. Same contract as widget-bridge.js: nothing here
// throws, and where the native module is missing (iOS, web, Expo Go, an older
// build) every call is a no-op that says so.

import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { registrationDaySummary, SHOW_FROM_HOURS } from './registration-day';
import { LOCUS_URL } from './seat-alert';

const HOUR_MS = 3600000;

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

export const registrationDaySupported = () => !!native();

/** Take the notification down and forget its alarm. */
export async function cancelRegistrationDay() {
  const mod = native();
  if (!mod) return false;
  try {
    return (await mod.cancelRegistrationCountdown()) === true;
  } catch (e) {
    console.log('[registration-day] cancel skipped:', e.message || String(e));
    return false;
  }
}

/**
 * Bring the notification in line with the student's window and classes.
 * window: resolveWindow()'s result, or null. classes, watching: what
 * registration-day-data.loadRegistrationDay resolved.
 * Resolves what happened:
 *   'unsupported'  no native module in this build
 *   'cancelled'    no window, or it closed a while ago: nothing is shown
 *   'shown'        it is on screen now
 *   'scheduled'    it will appear a day before the window opens
 *   'failed'       the native call failed: what was there is left alone
 * Never throws.
 */
export async function refreshRegistrationDay({
  window, termLabel, classes, watching, seatsAsOf, now = new Date(),
} = {}) {
  const mod = native();
  if (!mod) return 'unsupported';
  try {
    const opensAt = window && window.opensAt;
    const summary = opensAt
      ? registrationDaySummary({ opensAt, termLabel, classes, watching, seatsAsOf, now, ahead: true })
      : null;
    if (!summary) {
      await cancelRegistrationDay();
      return 'cancelled';
    }
    const showAtMs = summary.opensAtMs - SHOW_FROM_HOURS * HOUR_MS;
    const result = await mod.scheduleRegistrationCountdown(
      summary.opensAtMs, showAtMs, summary.title, summary.titleWhenOpen, summary.body, summary.lines, LOCUS_URL
    );
    if (result === 'over') return 'cancelled';
    return result === 'shown' || result === 'scheduled' ? result : 'failed';
  } catch (e) {
    console.log('[registration-day] not handed over:', e.message || String(e));
    return 'failed';
  }
}

export function __resetRegistrationDayAndroidForTests() {
  _native = undefined;
}
