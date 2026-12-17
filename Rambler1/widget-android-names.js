// widget-android-names.js — the two names the Android widget is known by.
// In a file of their own so they can be read (by tests, by anything on iOS)
// without loading the widget library, whose native module only exists in an
// Android build.
//
// ANDROID_WIDGET_NAME must match app.json's react-native-android-widget entry
// (widgets[0].name); __tests__/widget-constants.test.js checks it.
export const ANDROID_WIDGET_NAME = 'Today';
export const ANDROID_SNAPSHOT_KEY = '@rambler_widget_snapshot';
