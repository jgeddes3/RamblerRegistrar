// seat-alert-task.js — registers the task behind "Stop watching" on Android
// (seat-alert-background.js does the work).
//
// index.js imports this before the app itself, for two reasons. Android
// starts the app's JS on its own to run the task, with no screen, so the task
// has to be defined as the bundle loads. And App.js registers a seat alert's
// buttons as it loads: by then push.js must know whether the task is in place,
// because only then may "Stop watching" stop opening the app.
//
// The task library's native half only exists in an Android build that
// includes it. Anywhere else this does nothing, and the button opens the app
// as it always has.
import { Platform } from 'react-native';
import { registerSeatAlertTask } from './push';
import { SEAT_ALERT_TASK, seatAlertTask } from './seat-alert-background';

if (Platform.OS === 'android') {
  try {
    const TaskManager = require('expo-task-manager');
    TaskManager.defineTask(SEAT_ALERT_TASK, seatAlertTask);
    registerSeatAlertTask(SEAT_ALERT_TASK);
  } catch (e) {
    console.log('[seat-alert] background buttons not registered:', e.message || String(e));
  }
}
