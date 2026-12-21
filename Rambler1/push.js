// push.js — Expo push notifications for seat alerts: registration, and the
// taps on them.
//
// GRACEFUL DEGRADATION IS THE CONTRACT. Every export resolves to null / no-ops
// instead of throwing, because push is unavailable in several normal setups:
//   - web                    -> null (remote push not wired up for web)
//   - simulators/emulators   -> null (Device.isDevice is false)
//   - permission denied      -> null
//   - no EAS projectId yet   -> null + console hint (user runs `eas init` later;
//                               remote push also does not work in Expo Go on
//                               SDK 53+, so this is the Expo Go path too)
// The static import of expo-notifications is safe on web (the package ships
// web stubs); we additionally never CALL its APIs on web (Platform.OS guard).

import { Platform } from 'react-native';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as Notifications from 'expo-notifications';
import { saveUserProfile } from './firestore-data';
import { MAROON } from './theme';
import {
  SEAT_OPEN_CATEGORY, ACTION_OPEN_LOCUS, ACTION_STOP_WATCHING, SEAT_WATCH_NOTICE_CATEGORY, ACTION_UNDO_STOP,
} from './seat-alert';

// Show notifications as banners even while the app is foregrounded (the OS
// default is to silently swallow them). Call ONCE at app startup.
// shouldShowBanner/shouldShowList are the SDK 54 names; shouldShowAlert kept
// for older runtime compatibility.
export function setupNotificationHandler() {
  if (Platform.OS === 'web') return;
  try {
    Notifications.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowAlert: true,
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
  } catch (error) {
    // Never let notification plumbing break app startup.
    console.log('[push] notification handler setup skipped:', error.message || String(error));
  }
}

// ---- buttons ----------------------------------------------------------------
// Whether a button can do its work without opening the app. Android only, and
// only once the task that does the work is registered (seat-alert-task.js):
// without it a press with the app closed would do nothing at all.
let backgroundActions = Promise.resolve(false);

// Register the task Android runs for a button pressed with the app closed or
// out of sight. Resolves true when it is in place. Never throws.
export function registerSeatAlertTask(taskName) {
  if (Platform.OS !== 'android') return backgroundActions;
  backgroundActions = Promise.resolve()
    .then(() => Notifications.registerTaskAsync(taskName))
    .then(() => true)
    .catch((error) => {
      console.log('[push] background buttons skipped:', error.message || String(error));
      return false;
    });
  return backgroundActions;
}

function applySeatAlertCategories(background) {
  const skipped = (error) => console.log('[push] seat alert buttons skipped:', error.message || String(error));
  try {
    Promise.resolve(
      Notifications.setNotificationCategoryAsync(SEAT_OPEN_CATEGORY, [
        { identifier: ACTION_OPEN_LOCUS, buttonTitle: 'Open LOCUS', options: { opensAppToForeground: true } },
        {
          identifier: ACTION_STOP_WATCHING,
          buttonTitle: 'Stop watching',
          options: { opensAppToForeground: !background, isDestructive: true },
        },
      ])
    ).catch(skipped);
    if (!background) return;
    // The app's own "Stopped watching ..." notice.
    Promise.resolve(
      Notifications.setNotificationCategoryAsync(SEAT_WATCH_NOTICE_CATEGORY, [
        { identifier: ACTION_UNDO_STOP, buttonTitle: 'Undo', options: { opensAppToForeground: false } },
      ])
    ).catch(skipped);
  } catch (error) {
    skipped(error);
  }
}

// The two buttons under a seat alert (long-press or pull down on it). The
// backend tags its alerts with this category; an alert without the tag, or a
// phone where this didn't register, just shows no buttons.
//   Open LOCUS     opens the app: SeatAlertGate shows the banner and LOCUS.
//   Stop watching  opens the app on iOS, where SeatAlertGate does the work.
//                  On Android it works from the notification shade
//                  (seat-alert-background.js), unless the task behind it
//                  could not be registered: then it opens the app as before.
// Call ONCE at app startup.
export function setupSeatAlertCategory() {
  if (Platform.OS === 'web') return;
  if (Platform.OS !== 'android') {
    applySeatAlertCategories(false);
    return;
  }
  backgroundActions.then(applySeatAlertCategories, () => applySeatAlertCategories(false));
}

// Take a notification out of the shade. A button that does not open the app
// leaves its notification up, so whoever handles the press removes it.
export async function dismissNotification(identifier) {
  if (Platform.OS === 'web' || !identifier) return;
  try {
    await Notifications.dismissNotificationAsync(identifier);
  } catch (error) {
    // Already gone, or unavailable here.
  }
}

// A quiet notice of the app's own ("Stopped watching COMP 271"): no sound, no
// pop-up, because it answers a button the user just pressed in the shade.
// Posting under an identifier already showing replaces that notice.
// Android only. Resolves true when it was posted. Never throws.
export const SEAT_WATCH_NOTICE_CHANNEL = 'seat-watch-changes';
export async function postSeatWatchNotice({ identifier, title, body, data, categoryIdentifier } = {}) {
  if (Platform.OS !== 'android') return false;
  try {
    await Notifications.setNotificationChannelAsync(SEAT_WATCH_NOTICE_CHANNEL, {
      name: 'Seat watch changes',
      importance: Notifications.AndroidImportance.LOW,
    });
    await Notifications.scheduleNotificationAsync({
      identifier,
      content: { title, body, data: data || {}, color: MAROON, ...(categoryIdentifier ? { categoryIdentifier } : {}) },
      trigger: { channelId: SEAT_WATCH_NOTICE_CHANNEL },
    });
    return true;
  } catch (error) {
    console.log('[push] notice skipped:', error.message || String(error));
    return false;
  }
}

// The Android channel seat alerts arrive on (app.json names it as the default
// for pushes). It must exist for an alert to pop up over other apps. Safe to
// call repeatedly, and before permission is granted. Android only. Resolves
// true when the channel is in place. Never throws.
export const SEAT_ALERT_CHANNEL = 'seat-alerts';
export async function ensureSeatAlertChannel() {
  if (Platform.OS !== 'android') return false;
  try {
    await Notifications.setNotificationChannelAsync(SEAT_ALERT_CHANNEL, {
      name: 'Seat alerts',
      importance: Notifications.AndroidImportance.MAX,
      vibrationPattern: [0, 250, 250, 250],
      lightColor: MAROON,
    });
    return true;
  } catch (error) {
    console.log('[push] seat alert channel skipped:', error.message || String(error));
    return false;
  }
}

// Full registration chain -> Expo push token string, or null when any link is
// unavailable. Never throws.
export async function registerForPushNotifications() {
  if (Platform.OS === 'web') return null;
  try {
    // Simulators/emulators cannot receive remote push.
    if (!Device.isDevice) return null;

    await ensureSeatAlertChannel();

    let { status } = await Notifications.getPermissionsAsync();
    if (status !== 'granted') {
      ({ status } = await Notifications.requestPermissionsAsync());
    }
    if (status !== 'granted') return null;

    // Remote push token requires an EAS projectId (app.json extra.eas.projectId,
    // minted by `eas init`). This app does not have one yet — degrade quietly.
    const projectId = Constants?.expoConfig?.extra?.eas?.projectId;
    if (!projectId) {
      console.log('[push] no EAS projectId yet — run eas init');
      return null;
    }

    const tokenResponse = await Notifications.getExpoPushTokenAsync({ projectId });
    const token = tokenResponse && tokenResponse.data;
    return typeof token === 'string' && token ? token : null;
  } catch (error) {
    console.log('[push] registration skipped:', error.message || String(error));
    return null;
  }
}

// Register and persist the token onto users/{uid}.expoPushToken via
// saveUserProfile (include-when-provided semantics — the token field is only
// written when a real token string exists, so the null paths above write
// nothing). Fire-and-forget safe: resolves to the token string or null.
export async function registerAndSaveToken(uid) {
  try {
    if (!uid) return null;
    const token = await registerForPushNotifications();
    if (!token) return null;
    // saveUserProfile resolves to null (not a throw) on failure — surface that
    // as null so callers can't mistake an unsaved token for a successful save.
    const saved = await saveUserProfile(uid, { expoPushToken: token });
    if (!saved) return null;
    return token;
  } catch (error) {
    console.log('[push] token save skipped:', error.message || String(error));
    return null;
  }
}

// ---- taps -------------------------------------------------------------------
// A "response" is a tap on a notification or on one of its buttons. Same
// contract as above: nothing here throws, and web gets no-ops.

// The tap that opened the app (or the latest one since), or null.
export function lastNotificationResponse() {
  if (Platform.OS === 'web') return null;
  try {
    return Notifications.getLastNotificationResponse() || null;
  } catch (error) {
    return null;
  }
}

// Once a tap is handled, stop the OS offering it again on the next mount.
export function forgetLastNotificationResponse() {
  if (Platform.OS === 'web') return;
  try {
    Notifications.clearLastNotificationResponse();
  } catch (error) {
    // Unavailable here: seat-alert.js also remembers what it handled.
  }
}

// Calls listener(response) for every tap while the app runs. Returns the
// function that stops listening.
export function onNotificationResponse(listener) {
  if (Platform.OS === 'web') return () => {};
  try {
    const sub = Notifications.addNotificationResponseReceivedListener(listener);
    return () => {
      try { sub.remove(); } catch (error) { /* already gone */ }
    };
  } catch (error) {
    console.log('[push] tap listener skipped:', error.message || String(error));
    return () => {};
  }
}
