// ShortcutGate — renders nothing; takes a shortcut chosen under the app icon
// ("My schedule", "Search classes") to its tab. The list itself is in
// app-shortcuts.js.
//
// Two halves, because a shortcut can be chosen before anyone is signed in:
//
//   startAppShortcuts()  once, when the app starts (App.js). Hands the phone
//     the list and starts listening. A shortcut chosen while the tabs aren't
//     there yet (the app is still opening, or the login page is showing) is
//     kept.
//   <ShortcutGate />     mounted inside MainTabs, so it only exists once
//     someone is signed in and the tabs are there to navigate. Opens the kept
//     shortcut, if any, and every one chosen after that.
//
// Search opens with the search box ready to type in: the tab is given a
// fresh `focusSearchAt` each time (screens/SearchScreen.js).
//
// Same contract as push.js: does nothing where the phone has no shortcuts
// (web, Expo Go) and never throws.
import { useEffect } from 'react';
import { Platform } from 'react-native';
import { useNavigation } from '@react-navigation/native';
import * as QuickActions from 'expo-quick-actions';
import { shortcutItems, shortcutTab } from '../app-shortcuts';

// A kept shortcut older than this is dropped: someone who chose "Search
// classes", then spent ten minutes signing up, did not ask to be moved now.
export const KEPT_SHORTCUT_MS = 2 * 60 * 1000;

let started = false;
let subscription = null;
let kept = null; // { tab, at }
let openTab = null; // set while <ShortcutGate /> is mounted

function choose(action, now = Date.now()) {
  const tab = shortcutTab(action);
  if (!tab) return;
  if (openTab) openTab(tab);
  else kept = { tab, at: now };
}

export function startAppShortcuts(platform = Platform.OS) {
  if (started) return;
  started = true;
  try {
    const items = shortcutItems(platform);
    if (items.length === 0) return;
    Promise.resolve(QuickActions.setItems(items)).catch(() => {});
    // The shortcut that launched the app, if one did.
    choose(QuickActions.initial);
    subscription = QuickActions.addListener((action) => choose(action));
  } catch (e) {
    // No shortcuts on this device or build: the app works without them.
  }
}

export default function ShortcutGate() {
  const navigation = useNavigation();

  useEffect(() => {
    openTab = (tab) => {
      if (tab === 'Search') navigation.navigate('Search', { focusSearchAt: Date.now() });
      else navigation.navigate(tab);
    };
    if (kept) {
      const { tab, at } = kept;
      kept = null;
      if (Date.now() - at <= KEPT_SHORTCUT_MS) openTab(tab);
    }
    return () => {
      openTab = null;
    };
  }, [navigation]);

  return null;
}

export function __resetShortcutsForTests() {
  if (subscription && subscription.remove) subscription.remove();
  started = false;
  subscription = null;
  kept = null;
  openTab = null;
}
