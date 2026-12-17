// app-shortcuts.js — PURE: the shortcuts under the app icon.
//
// Press and hold the app icon on the Home Screen and the phone lists these.
// The phone hands the chosen one back to the app (components/ShortcutGate.js),
// which opens the tab it names.
//
// Order is the order on screen. Search goes last: that is where iOS apps put
// it, and the first item is the one nearest the icon.
//
// Icons differ by platform. iOS takes an SF Symbol by name. Android takes a
// drawable built from an image at build time: the names below are the keys of
// "androidIcons" in app.json, and __tests__/app-shortcuts.test.js checks the
// two agree.

export const SCHEDULE_SHORTCUT = 'schedule';
export const SEARCH_SHORTCUT = 'search';

const SHORTCUTS = [
  {
    id: SCHEDULE_SHORTCUT,
    title: 'My schedule',
    tab: 'Schedule',
    icon: { ios: 'symbol:calendar', android: 'shortcut_schedule' },
  },
  {
    id: SEARCH_SHORTCUT,
    title: 'Search classes',
    tab: 'Search',
    icon: { ios: 'symbol:magnifyingglass', android: 'shortcut_search' },
  },
];

/** The list to hand the phone, for 'ios' or 'android'. Empty anywhere else. */
export function shortcutItems(platform) {
  if (platform !== 'ios' && platform !== 'android') return [];
  return SHORTCUTS.map(({ id, title, icon }) => ({ id, title, icon: icon[platform] }));
}

/**
 * The shortcut the phone handed back -> the tab it opens ('Schedule' |
 * 'Search'), or null when it isn't one of ours (none chosen, an id from an
 * older version of the app, not an object).
 */
export function shortcutTab(action) {
  const id = action && typeof action === 'object' ? action.id : null;
  const match = SHORTCUTS.find((s) => s.id === id);
  return match ? match.tab : null;
}
