// index.js — the app's entry point.
//
// It replaces expo/AppEntry.js (package.json "main") for one reason: the
// Android Home Screen widget is drawn by a JS task that Android starts on its
// own, without the app open, and that task has to be registered next to the
// root component. Everything else is what AppEntry.js did.
//
// seat-alert-task.js comes before the app on purpose: see that file.
//
// Everything of the app's and of Expo's is loaded inside a try. If any of it
// throws while loading, a store build draws nothing, and the launch screen
// stays up for good with no word of why. That happened in TestFlight build
// 10: one library's startup check failed on the phone, which left every Expo
// library missing, so the first import threw. Here the phone gets a screen
// that says the app could not start and what went wrong
// (components/StartupFailure.js, which needs nothing but React Native).
import { AppRegistry, Platform } from 'react-native';
import { failureRoot, hideLaunchScreen } from './components/StartupFailure';
import { errorDetail, LAUNCH_SCREEN_LIMIT_MS } from './startup';

let Root;
let registerRootComponent = null;
try {
  registerRootComponent = require('expo').registerRootComponent;
  require('./seat-alert-task');
  Root = require('./App').default;
} catch (e) {
  console.error('[app] the app failed to load:', e);
  Root = failureRoot(errorDetail(e));
  // Expo itself may be what failed: register the plain React Native way.
  registerRootComponent = null;
}

if (registerRootComponent) registerRootComponent(Root);
else AppRegistry.registerComponent('main', () => Root);

// The last line of defence: the app takes the launch screen down itself as
// soon as it has drawn anything, well inside a second. If that has not
// happened by now, something is wrong, and whatever is underneath is more use
// than a logo that never goes away.
setTimeout(hideLaunchScreen, LAUNCH_SCREEN_LIMIT_MS);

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
