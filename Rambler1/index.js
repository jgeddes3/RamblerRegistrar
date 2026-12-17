// index.js — the app's entry point.
//
// It replaces expo/AppEntry.js (package.json "main") for one reason: the
// Android Home Screen widget is drawn by a JS task that Android starts on its
// own, without the app open, and that task has to be registered next to the
// root component. Everything else is what AppEntry.js did.
//
// seat-alert-task.js comes first on purpose: see that file.
import './seat-alert-task';
import { registerRootComponent } from 'expo';
import { Platform } from 'react-native';

import App from './App';

registerRootComponent(App);

// The widget library's native module only exists in an Android build that
// includes it. Requiring it anywhere else (iOS, web, Expo Go) throws, so it is
// loaded here, on Android only, and a build without it simply has no widget.
if (Platform.OS === 'android') {
  try {
    const { registerWidgetTaskHandler } = require('react-native-android-widget');
    const { widgetTaskHandler } = require('./widget-android');
    registerWidgetTaskHandler(widgetTaskHandler);
  } catch (e) {
    console.log('[widget] android widget not registered:', e.message || String(e));
  }
}
