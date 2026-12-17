// WidgetLinkGate — renders nothing; takes the address the app was opened
// with (a tap on the Home Screen widget) to the right page.
//
// It also picks up the address an App Intent asked for ("Open today's map"
// from Siri, Shortcuts or Control Center).
//
// Mounted inside MainTabs, so it only exists once someone is signed in and
// the tabs are there to navigate. It handles the address that launched the
// app once per launch, and any that arrive while the app is running.
//
// It navigates to a page (More > day map for the Next Class widget, the
// Schedule tab for the registration widget), never opens a pop-up: see
// screens/DayMapScreen.js.
import { useEffect } from 'react';
import { AppState, Linking } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { parseWidgetLink } from '../widget-link';
import { takePendingWidgetLink } from '../widget-bridge';

// The launch address stays readable for the life of the process; act on it
// once, not on every sign-out and back in.
let launchHandled = false;

export default function WidgetLinkGate() {
  const navigation = useNavigation();

  useEffect(() => {
    let active = true;
    const open = (url) => {
      const link = parseWidgetLink(url);
      if (!link) return; // not ours
      if (link.screen === 'registration') {
        navigation.navigate('Schedule');
        return;
      }
      // initial: false keeps the More hub underneath, so Back has somewhere to go.
      navigation.navigate('More', { screen: 'DayMap', initial: false, params: { day: link.day } });
    };

    if (!launchHandled) {
      launchHandled = true;
      Promise.resolve()
        .then(() => Linking.getInitialURL())
        .then((url) => { if (active && url) open(url); })
        .catch(() => {});
    }
    const sub = Linking.addEventListener('url', (event) => open(event && event.url));

    // Siri, Shortcuts and Control Center can't hand the app an address the
    // way a widget tap does. Their intent leaves a note instead and brings
    // the app forward; pick the note up now and each time the app becomes
    // active. (A no-op where there is no widget module.)
    const takeNote = () => {
      takePendingWidgetLink().then((url) => { if (active && url) open(url); });
    };
    takeNote();
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') takeNote();
    });

    return () => {
      active = false;
      sub.remove();
      appState.remove();
    };
  }, [navigation]);

  return null;
}

export function __resetWidgetLinkGateForTests() {
  launchHandled = false;
}
