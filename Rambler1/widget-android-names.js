// widget-android-names.js — the two names the Android widget is known by.
// In a file of their own so they can be read (by tests, by anything on iOS)
// without loading the widget library, whose native module only exists in an
// Android build.
//
// ANDROID_WIDGET_NAME must match app.json's react-native-android-widget entry
// (widgets[0].name); __tests__/widget-constants.test.js checks it.
export const ANDROID_WIDGET_NAME = 'Today';
export const ANDROID_SNAPSHOT_KEY = '@rambler_widget_snapshot';

// The key widget-bridge.js stores the next-class snapshot under (its
// SNAPSHOT_KEY). Repeated here, not imported, because widget-bridge.js loads
// widget-android.js; the constants test checks the two agree.
export const NEXT_CLASS_SNAPSHOT_KEY = 'nextClassSnapshot';

// The seat-watch widget (seat-watch-android.js): its name in app.json's
// react-native-android-widget entry, where its snapshot is kept, and the
// action its refresh button sends to the widget task.
export const SEAT_WATCH_WIDGET_NAME = 'SeatWatch';
export const SEAT_WATCH_SNAPSHOT_KEY = '@rambler_widget_snapshot:seatWatch';
export const REFRESH_SEAT_WATCH = 'REFRESH_SEAT_WATCH';

// The registration widget (registration-android.js): its name in app.json,
// the key widget-bridge.js stores the registration snapshot under (its
// REGISTRATION_KEY, repeated here for the same reason as above), and where
// that lands in AsyncStorage on Android.
export const REGISTRATION_ANDROID_WIDGET_NAME = 'Registration';
export const REGISTRATION_BRIDGE_KEY = 'registrationSnapshot';
export const REGISTRATION_STORAGE_KEY = `${ANDROID_SNAPSHOT_KEY}:${REGISTRATION_BRIDGE_KEY}`;
