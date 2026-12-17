// ScheduleMapModal.test.js — the day map opened from Home: fixed on today,
// with the campus events saved for the day.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { Linking, Platform } from 'react-native';
import { render, screen, fireEvent } from '@testing-library/react-native';

const mockDayMap = jest.fn();
jest.mock('../components/DayMap', () => (props) => { mockDayMap(props); return null; });
jest.mock('../cta', () => ({
  transitEstimate: jest.fn(() => null),
  getTrainArrivals: jest.fn(async () => []),
}));

import ScheduleMapModal from '../components/ScheduleMapModal';

const BUILDINGS = [
  { id: 1, name: 'Damen Student Center', campus: 'LSC', latitude: 42.0, longitude: -87.66 },
  { id: 2, name: 'Cuneo Hall', campus: 'LSC', latitude: 42.001, longitude: -87.659 },
];
const SECTION = {
  subject: 'COMP', catalog_number: '271', class_number: 2841, building: 'Cuneo Hall',
  meeting_days: 'Sa', meeting_time_start: '10:00AM', meeting_time_end: '11:15AM',
};
const EVENTS = [
  { kind: 'event', key: 'event:jazz', title: 'Jazz Night', location: 'Damen Student Center, Ballroom',
    allDay: false, startMin: 19 * 60, endMin: 20 * 60 + 30, url: null },
  { kind: 'event', key: 'event:panel', title: 'Virtual Panel', location: 'Zoom',
    allDay: true, startMin: null, endMin: null, url: null },
];

beforeEach(() => mockDayMap.mockClear());

test('from the Schedule tab: the weekday chips and the usual title', async () => {
  await render(<ScheduleMapModal visible onClose={() => {}} sections={[]} buildings={BUILDINGS} home={null} />);
  expect(screen.getByText('Day Map')).toBeTruthy();
  expect(screen.getByRole('tab', { name: 'Show Mon' })).toBeTruthy();
  expect(screen.getByText('No classes this day.')).toBeTruthy();
  expect(screen.queryByText('Your events')).toBeNull();
});

test('fixed on a day: no chips, that day’s classes (a Saturday works)', async () => {
  await render(
    <ScheduleMapModal
      visible onClose={() => {}} title="Today's Map" fixedDay="Sa"
      sections={[SECTION]} buildings={BUILDINGS} home={null}
    />
  );
  expect(screen.getByText("Today's Map")).toBeTruthy();
  expect(screen.queryByRole('tab', { name: 'Show Mon' })).toBeNull();
  expect(screen.getByText('COMP 271')).toBeTruthy();
  expect(mockDayMap.mock.calls.at(-1)[0].stops).toHaveLength(1);
});

test('saved events are listed; one whose location names a building is pinned', async () => {
  await render(
    <ScheduleMapModal
      visible onClose={() => {}} fixedDay="Sa"
      sections={[SECTION]} events={EVENTS} buildings={BUILDINGS} home={null}
    />
  );
  expect(screen.getByText('Your events')).toBeTruthy();
  expect(screen.getByText('Jazz Night')).toBeTruthy();
  expect(screen.getByText('7:00 PM – 8:30 PM · Damen Student Center, Ballroom')).toBeTruthy();
  expect(screen.getByText('All day · Zoom')).toBeTruthy();
  // Only the Zoom event has no place on the map.
  expect(screen.getAllByText('Not on the map')).toHaveLength(1);

  const { stops, extras } = mockDayMap.mock.calls.at(-1)[0];
  expect(stops).toHaveLength(1); // the class: events stay out of the route
  expect(extras).toEqual([{
    latitude: 42.0, longitude: -87.66, title: 'Jazz Night',
    description: '7:00 PM – 8:30 PM · Damen Student Center',
  }]);
});

test('events on a day with no classes still get the map and the list', async () => {
  await render(
    <ScheduleMapModal
      visible onClose={() => {}} fixedDay="Su"
      sections={[SECTION]} events={EVENTS} buildings={BUILDINGS} home={null}
    />
  );
  expect(screen.getByText('No classes this day.')).toBeTruthy();
  expect(screen.getByText('Jazz Night')).toBeTruthy();
  expect(mockDayMap.mock.calls.at(-1)[0].extras).toHaveLength(1);
  // The home-address nudge is about the first class: not shown without one.
  expect(screen.queryByText(/Add your home address/)).toBeNull();
});

// ---- arriving from the widget: the next class marked, and directions ---------
const MONDAY_CLASSES = [
  { subject: 'COMP', catalog_number: '271', class_number: 1, building: 'Cuneo Hall',
    meeting_days: 'Mo', meeting_time_start: '10:25AM', meeting_time_end: '11:15AM' },
  { subject: 'PHIL', catalog_number: '130', class_number: 2, building: 'Damen Student Center',
    meeting_days: 'Mo', meeting_time_start: '2:00PM', meeting_time_end: '3:15PM' },
  { subject: 'UCWR', catalog_number: '110', class_number: 3, building: 'Somewhere Unknown',
    meeting_days: 'Mo', meeting_time_start: '4:00PM', meeting_time_end: '5:15PM' },
];
const monday = (h, m) => new Date(2026, 10, 2, h, m); // Mon Nov 2 2026
const dayMap = (over = {}) => (
  <ScheduleMapModal visible onClose={() => {}} fixedDay="Mo" sections={MONDAY_CLASSES}
    buildings={BUILDINGS} home={null} markNext now={monday(9, 0)} {...over} />
);

test('markNext tags the next class today, and "Now" once it has started', async () => {
  const view = await render(dayMap());
  expect(screen.getAllByText('Next')).toHaveLength(1);
  expect(screen.queryByText('Now')).toBeNull();

  await view.rerender(dayMap({ now: monday(10, 40) }));
  expect(screen.getByText('Now')).toBeTruthy();
  expect(screen.queryByText('Next')).toBeNull();

  // After the last class there is nothing to point at.
  await view.rerender(dayMap({ now: monday(18, 0) }));
  expect(screen.queryByText('Now')).toBeNull();
  expect(screen.queryByText('Next')).toBeNull();
});

test('on another day the first class is the one marked', async () => {
  // Saturday, looking at Monday (what the widget shows over a weekend).
  await render(dayMap({ now: new Date(2026, 10, 7, 12, 0) }));
  expect(screen.getAllByText('Next')).toHaveLength(1);
});

test('without markNext nothing is tagged', async () => {
  await render(dayMap({ markNext: false }));
  expect(screen.queryByText('Next')).toBeNull();
});

test('every class in a known building has walking directions; an unknown building has none', async () => {
  const realOS = Platform.OS;
  Platform.OS = 'ios';
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  try {
    await render(dayMap());
    expect(screen.getAllByText('Directions')).toHaveLength(2);
    expect(screen.queryByRole('link', { name: /Somewhere Unknown/ })).toBeNull();
    await fireEvent.press(screen.getByRole('link', { name: 'Walking directions to Cuneo Hall for COMP 271' }));
    expect(Linking.openURL).toHaveBeenCalledWith('http://maps.apple.com/?daddr=42.001,-87.659&dirflg=w');
  } finally {
    Linking.openURL.mockRestore();
    Platform.OS = realOS;
  }
});

test('as a page: the same content with no title bar or Done of its own', async () => {
  await render(dayMap({ asScreen: true }));
  expect(screen.getByText('COMP 271')).toBeTruthy();
  expect(screen.queryByLabelText('Close day map')).toBeNull();
  expect(screen.queryByText('Day Map')).toBeNull();
});

test('as a page that is not visible it renders nothing', async () => {
  await render(dayMap({ asScreen: true, visible: false }));
  expect(screen.queryByText('COMP 271')).toBeNull();
});

// ---- real walking times -------------------------------------------------------
test('says where the walking times came from only when one is a real route', async () => {
  const { setWalkMinutesLookup } = require('../commute-utils');
  const TWO = [
    { subject: 'COMP', catalog_number: '271', class_number: 1, building: 'Cuneo Hall',
      meeting_days: 'Mo', meeting_time_start: '10:00AM', meeting_time_end: '10:50AM' },
    { subject: 'PHIL', catalog_number: '130', class_number: 2, building: 'Damen Student Center',
      meeting_days: 'Mo', meeting_time_start: '11:00AM', meeting_time_end: '11:50AM' },
  ];
  const view = await render(
    <ScheduleMapModal visible onClose={() => {}} fixedDay="Mo" sections={TWO} buildings={BUILDINGS} home={null} />);
  expect(screen.queryByText('Walking times from Apple Maps.')).toBeNull();
  await view.unmount();

  setWalkMinutesLookup(() => 9);
  try {
    await render(
      <ScheduleMapModal visible onClose={() => {}} fixedDay="Mo" sections={TWO} buildings={BUILDINGS} home={null} />);
    expect(screen.getByText('Walking times from Apple Maps.')).toBeTruthy();
    expect(screen.getByText(/10 min gap · 9 min walk/)).toBeTruthy();
  } finally {
    setWalkMinutesLookup(null);
  }
});

describe('a term in Rome', () => {
  // As Firestore holds a Rome section before rooms are assigned.
  const ROME = {
    subject: 'FNAR', catalog_number: '342', section_number: '03', class_number: 5002, building: 'TBA', room: 'TBA',
    meeting_days: 'We', meeting_time_start: '9:00AM', meeting_time_end: '12:00PM',
  };
  const HOME = { latitude: 42.0, longitude: -87.66, is_primary: true };

  test('the class is pinned at the Rome Center, with no home and no Chicago numbers', async () => {
    await render(
      <ScheduleMapModal visible onClose={() => {}} fixedDay="We" sections={[ROME]} buildings={BUILDINGS} home={HOME} />
    );
    const map = mockDayMap.mock.calls.at(-1)[0];
    expect(map.stops).toHaveLength(1);
    expect(map.stops[0].latitude).toBeCloseTo(41.9296, 3);
    expect(map.stops[0].longitude).toBeCloseTo(12.4376, 3);
    expect(map.home).toBeNull();
    expect(screen.getByText(/Rome classes meet at the John Felice Rome Center, Via Massimi 114-A/)).toBeTruthy();
    expect(screen.getByText(/Some\s+are taught at sites around the city/)).toBeTruthy();
    expect(screen.queryByText(/Leave home by/)).toBeNull();
    expect(screen.queryByText(/Add your home address/)).toBeNull();
  });

  test('a schedule with a Chicago class in it is not treated as a Rome term', async () => {
    await render(
      <ScheduleMapModal
        visible onClose={() => {}} fixedDay="We"
        sections={[ROME, { ...SECTION, meeting_days: 'We' }]} buildings={BUILDINGS} home={null}
      />
    );
    expect(mockDayMap.mock.calls.at(-1)[0].stops).toHaveLength(1); // the Chicago class only
    expect(screen.queryByText(/Rome classes meet at/)).toBeNull();
  });
});
