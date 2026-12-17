// app-shortcuts.test.js — the shortcuts under the app icon: what the phone is
// handed, and which tab each one opens.
import { shortcutItems, shortcutTab, SCHEDULE_SHORTCUT, SEARCH_SHORTCUT } from '../app-shortcuts';

const appJson = require('../app.json');

test('the phone is handed "My schedule" then "Search classes"', () => {
  for (const platform of ['ios', 'android']) {
    const items = shortcutItems(platform);
    expect(items.map((i) => i.title)).toEqual(['My schedule', 'Search classes']);
    expect(items.map((i) => i.id)).toEqual([SCHEDULE_SHORTCUT, SEARCH_SHORTCUT]);
  }
});

test('iOS gets SF Symbols, Android gets its own drawables', () => {
  expect(shortcutItems('ios').map((i) => i.icon)).toEqual(['symbol:calendar', 'symbol:magnifyingglass']);
  expect(shortcutItems('android').map((i) => i.icon)).toEqual(['shortcut_schedule', 'shortcut_search']);
});

test('web and anything else get no shortcuts', () => {
  expect(shortcutItems('web')).toEqual([]);
  expect(shortcutItems(undefined)).toEqual([]);
});

test('each shortcut opens its tab', () => {
  expect(shortcutTab({ id: 'schedule', title: 'My schedule' })).toBe('Schedule');
  expect(shortcutTab({ id: 'search' })).toBe('Search');
});

test('anything that is not one of ours opens nothing', () => {
  expect(shortcutTab(null)).toBeNull();
  expect(shortcutTab(undefined)).toBeNull();
  expect(shortcutTab('search')).toBeNull();
  expect(shortcutTab({})).toBeNull();
  expect(shortcutTab({ id: 'compose' })).toBeNull();
});

// The Android icon names are written in two places: app-shortcuts.js and the
// plugin's "androidIcons" in app.json, which builds the drawables. A name in
// one and not the other is a shortcut with a blank icon.
test('every Android icon is built by the plugin entry in app.json, from a file that exists', () => {
  const fs = require('fs');
  const path = require('path');
  const entry = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-quick-actions');
  expect(entry).toBeTruthy();
  const built = entry[1].androidIcons;
  for (const item of shortcutItems('android')) {
    expect(Object.keys(built)).toContain(item.icon);
    const file = path.join(__dirname, '..', built[item.icon].foregroundImage);
    expect(fs.existsSync(file)).toBe(true);
  }
  expect(Object.keys(built).sort()).toEqual(shortcutItems('android').map((i) => i.icon).sort());
});
