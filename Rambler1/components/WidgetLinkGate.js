// WidgetLinkGate — renders nothing; takes the address the app was opened
// with (a tap on the Home Screen widget) to the right page.
//
// Mounted inside MainTabs, so it only exists once someone is signed in and
// the tabs are there to navigate. It handles the address that launched the
// app once per launch, and any that arrive while the app is running.
//
// It navigates to a page (More > day map for the Next Class widget, the
// Schedule tab for the registration widget), never opens a pop-up: see
// screens/DayMapScreen.js.
import { useEffect } from 'react';
import { Linking } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import { parseWidgetLink } from '../widget-link';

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
    return () => {
      active = false;
      sub.remove();
    };
  }, [navigation]);

  return null;
}

export function __resetWidgetLinkGateForTests() {
  launchHandled = false;
}
