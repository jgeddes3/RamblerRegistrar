// widget-link.test.js — the address a widget tap opens the app with, and
// which of a day's classes the map points at.
import { parseWidgetLink, dayMapLink, dayTokenFor, LINK_SCHEME } from '../widget-link';
import { classToPointAt } from '../next-class';
import { walkingDirectionsUrl } from '../directions';

describe('parseWidgetLink', () => {
  test('the day map, with the weekday as the widget numbers it (1 = Sunday)', () => {
    expect(parseWidgetLink('ramblerregistrar://day-map?weekday=2')).toEqual({ screen: 'day-map', day: 'Mo' });
    expect(parseWidgetLink('ramblerregistrar://day-map?weekday=1')).toEqual({ screen: 'day-map', day: 'Su' });
    expect(parseWidgetLink('ramblerregistrar://day-map?weekday=7')).toEqual({ screen: 'day-map', day: 'Sa' });
  });

  test('no weekday, or one that makes no sense, means today', () => {
    for (const url of [
      'ramblerregistrar://day-map', 'ramblerregistrar://day-map/', 'ramblerregistrar://day-map?weekday=0',
      'ramblerregistrar://day-map?weekday=9', 'ramblerregistrar://day-map?weekday=abc', 'ramblerregistrar://day-map?x=1',
    ]) {
      expect(parseWidgetLink(url)).toEqual({ screen: 'day-map', day: null });
    }
  });

  test('case and stray whitespace do not matter', () => {
    expect(parseWidgetLink('  RamblerRegistrar://Day-Map?weekday=3 ')).toEqual({ screen: 'day-map', day: 'Tu' });
  });

  test('the registration widget\'s address', () => {
    expect(parseWidgetLink('ramblerregistrar://registration')).toEqual({ screen: 'registration' });
    expect(parseWidgetLink('ramblerregistrar://registration/')).toEqual({ screen: 'registration' });
    expect(parseWidgetLink('RamblerRegistrar://Registration?x=1')).toEqual({ screen: 'registration' });
  });

  test('anything else is not ours', () => {
    for (const url of [
      'https://locus.luc.edu', 'ramblerregistrar://something-else', 'otherapp://day-map?weekday=2',
      'exp+ramblerregistrar://expo-development-client/?url=x', 'day-map', '', null, undefined, 42, {},
    ]) {
      expect(parseWidgetLink(url)).toBeNull();
    }
  });

  test('dayMapLink writes what parseWidgetLink reads', () => {
    expect(dayMapLink('Mo')).toBe('ramblerregistrar://day-map?weekday=2');
    expect(dayMapLink()).toBe('ramblerregistrar://day-map');
    for (const day of ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa']) {
      expect(parseWidgetLink(dayMapLink(day))).toEqual({ screen: 'day-map', day });
    }
    expect(LINK_SCHEME).toBe('ramblerregistrar');
  });

  test('dayTokenFor names a date by its LOCUS day', () => {
    expect(dayTokenFor(new Date(2026, 10, 2))).toBe('Mo');
    expect(dayTokenFor(new Date(2026, 10, 8))).toBe('Su');
  });
});

describe('classToPointAt', () => {
  const blocks = [
    { key: 'b', startMin: 840, endMin: 915 },
    { key: 'a', startMin: 625, endMin: 675 },
  ];
  test('today: the class in progress, else the next to start, else nothing', () => {
    expect(classToPointAt(blocks, { isToday: true, nowMin: 420 })).toEqual({ block: blocks[1], state: 'next' });
    expect(classToPointAt(blocks, { isToday: true, nowMin: 625 })).toEqual({ block: blocks[1], state: 'now' });
    expect(classToPointAt(blocks, { isToday: true, nowMin: 674 })).toEqual({ block: blocks[1], state: 'now' });
    expect(classToPointAt(blocks, { isToday: true, nowMin: 675 })).toEqual({ block: blocks[0], state: 'next' });
    expect(classToPointAt(blocks, { isToday: true, nowMin: 915 })).toBeNull();
  });
  test('another day: its first class', () => {
    expect(classToPointAt(blocks, { isToday: false, nowMin: 1000 })).toEqual({ block: blocks[1], state: 'next' });
  });
  test('no classes: nothing', () => {
    expect(classToPointAt([], { isToday: true, nowMin: 0 })).toBeNull();
    expect(classToPointAt(null)).toBeNull();
  });
});

describe('walkingDirectionsUrl', () => {
  const cuneo = { name: 'Cuneo Hall', latitude: 41.999, longitude: -87.657 };
  test('iPhone: Apple Maps, on foot, to the coordinates', () => {
    expect(walkingDirectionsUrl(cuneo, 'ios')).toBe('http://maps.apple.com/?daddr=41.999,-87.657&dirflg=w');
  });
  test('Android and web: Google Maps walking directions', () => {
    const url = 'https://www.google.com/maps/dir/?api=1&destination=41.999,-87.657&travelmode=walking';
    expect(walkingDirectionsUrl(cuneo, 'android')).toBe(url);
    expect(walkingDirectionsUrl(cuneo, 'web')).toBe(url);
  });
  test('coordinates stored as strings still work', () => {
    expect(walkingDirectionsUrl({ latitude: '41.999', longitude: '-87.657' }, 'ios')).toContain('daddr=41.999,-87.657');
  });
  test('no usable coordinates: no link', () => {
    for (const place of [null, undefined, {}, { latitude: 41.9 }, { latitude: null, longitude: null },
      { latitude: 'x', longitude: 'y' }, { latitude: 141, longitude: -87 }]) {
      expect(walkingDirectionsUrl(place, 'ios')).toBeNull();
    }
  });
});
