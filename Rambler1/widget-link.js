// widget-link.js — PURE: the addresses the widget opens the app with.
//
// A widget can't open a screen directly; tapping it opens the app with a
// URL, and the app decides where that goes (components/WidgetLinkGate.js).
// The Next Class widget's address:
//
//   ramblerregistrar://day-map?weekday=2
//
// "The map of the day my next class is on." weekday is 1 = Sunday ... 7 =
// Saturday, the same numbering as the widget's snapshot (widget-snapshot.js),
// because the widget's next class can be on another day (Monday's, seen on
// a Saturday). No weekday means today.
//
// The scheme is written down in three places that must agree: here,
// app.json ("scheme"), and the widget's Swift (targets/widget/_shared/
// WidgetLink.swift). __tests__/widget-constants.test.js checks them.

export const LINK_SCHEME = 'ramblerregistrar';
export const DAY_MAP_HOST = 'day-map';
// ramblerregistrar://registration — the registration widget's tap: the
// Schedule tab, where the classes to register for are.
export const REGISTRATION_HOST = 'registration';

// Weekday number -> LOCUS day token (what schedule-utils and the day map use).
const DAY_TOKEN = { 1: 'Su', 2: 'Mo', 3: 'Tu', 4: 'We', 5: 'Th', 6: 'Fr', 7: 'Sa' };
const WEEKDAY_OF = { Su: 1, Mo: 2, Tu: 3, We: 4, Th: 5, Fr: 6, Sa: 7 };

export const dayTokenFor = (date) => DAY_TOKEN[date.getDay() + 1];

// The link for a day (a LOCUS token), or for today when none is given.
export function dayMapLink(dayToken) {
  const weekday = WEEKDAY_OF[dayToken];
  return `${LINK_SCHEME}://${DAY_MAP_HOST}${weekday ? `?weekday=${weekday}` : ''}`;
}

/**
 * A URL the app was opened with -> where it points, or null when it isn't
 * one of ours (another scheme, an unknown address, not a string).
 * -> { screen: 'day-map', day: 'Mo' | null }   (day null = today)
 *    { screen: 'registration' }
 * Parsed by hand: the URL class is not dependable across React Native
 * versions, and there is one address with one optional number.
 */
export function parseWidgetLink(url) {
  if (typeof url !== 'string') return null;
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)\/?(?:\?([^#]*))?(?:#.*)?$/i.exec(url.trim());
  if (!match) return null;
  const [, scheme, host, query = ''] = match;
  if (scheme.toLowerCase() !== LINK_SCHEME) return null;
  if (host.toLowerCase() === REGISTRATION_HOST) return { screen: 'registration' };
  if (host.toLowerCase() !== DAY_MAP_HOST) return null;
  let day = null;
  for (const pair of query.split('&')) {
    const [key, value] = pair.split('=');
    if (key === 'weekday') day = DAY_TOKEN[Number(value)] || null;
  }
  return { screen: 'day-map', day };
}
