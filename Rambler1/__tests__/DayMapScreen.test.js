// DayMapScreen.test.js — the day map as a page: where the widget's tap lands.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

const HOME = { is_primary: 1, latitude: 41.996, longitude: -87.657 };
const mockCtx = { user: { uid: 'u1', isAnonymous: false }, userLocations: [HOME] };
jest.mock('../AppContext', () => ({ useAppContext: () => mockCtx }));

const mockSetOptions = jest.fn();
let mockParams;
jest.mock('@react-navigation/native', () => {
  const React = require('react');
  return {
    useNavigation: () => ({ setOptions: mockSetOptions }),
    useRoute: () => ({ params: mockParams }),
    useFocusEffect: (effect) => React.useEffect(effect, [effect]),
  };
});
jest.mock('../firestore-data', () => ({
  fetchSchedule: jest.fn(), getSectionsByClassNumbers: jest.fn(), fetchBuildings: jest.fn(),
}));
const mockLoad = jest.fn();
jest.mock('../in-session-schedule', () => ({ loadInSessionSchedule: (...a) => mockLoad(...a) }));
const mockSavedRows = jest.fn(() => []);
jest.mock('../saved-events', () => ({
  loadSavedEvents: jest.fn(async () => ['saved']),
  savedEventRowsForDay: (...a) => mockSavedRows(...a),
}));
const mockMap = jest.fn(() => null);
jest.mock('../components/ScheduleMapModal', () => (props) => mockMap(props));

import DayMapScreen, { dayMapTitle } from '../screens/DayMapScreen';

const SECTIONS = [{ class_number: '1' }];
const BUILDINGS = [{ id: 'cuneo', name: 'Cuneo Hall' }];
const MONDAY = new Date(2026, 10, 2, 9, 0);
const mapProps = () => mockMap.mock.calls[mockMap.mock.calls.length - 1][0];

beforeEach(() => {
  jest.useFakeTimers({ now: MONDAY, doNotFake: [
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate',
    'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame',
    'requestIdleCallback', 'cancelIdleCallback', 'performance', 'hrtime',
  ] });
  mockParams = undefined;
  mockCtx.userLocations = [HOME];
  mockSetOptions.mockClear();
  mockMap.mockClear();
  mockSavedRows.mockClear().mockReturnValue([{ kind: 'event', key: 'event:jazz' }]);
  mockLoad.mockReset().mockResolvedValue({
    state: 'ok', term: { code: '1266', label: 'Fall 2026' }, sections: SECTIONS, buildings: BUILDINGS,
  });
});
afterEach(() => jest.useRealTimers());

test('no day asked for: today\'s map, as a page, with the next class marked and today\'s saved events', async () => {
  await render(<DayMapScreen />);
  await waitFor(() => expect(mockMap).toHaveBeenCalled());
  expect(mapProps()).toMatchObject({
    asScreen: true, visible: true, fixedDay: 'Mo', markNext: true,
    sections: SECTIONS, buildings: BUILDINGS, home: HOME, events: [{ kind: 'event', key: 'event:jazz' }],
  });
  expect(mapProps().now).toBeInstanceOf(Date);
  expect(mockSetOptions).toHaveBeenLastCalledWith({ title: "Today's Map" });
  expect(mockLoad).toHaveBeenCalledWith(expect.objectContaining({ uid: 'u1' }));
  // One visit, one read of the schedule.
  await new Promise((r) => setTimeout(r, 20));
  expect(mockLoad).toHaveBeenCalledTimes(1);
});

test('the widget asked for another day: that day\'s map, named, without today\'s events', async () => {
  mockParams = { day: 'Tu' };
  await render(<DayMapScreen />);
  await waitFor(() => expect(mockMap).toHaveBeenCalled());
  expect(mapProps()).toMatchObject({ fixedDay: 'Tu', events: [] });
  expect(mockSetOptions).toHaveBeenLastCalledWith({ title: "Tuesday's Map" });
  expect(mockSavedRows).not.toHaveBeenCalled();
});

test('a day that makes no sense falls back to today', async () => {
  mockParams = { day: 'Xx' };
  await render(<DayMapScreen />);
  await waitFor(() => expect(mockMap).toHaveBeenCalled());
  expect(mapProps().fixedDay).toBe('Mo');
});

test('a failed read says so and Try again reloads', async () => {
  mockLoad.mockResolvedValueOnce({ state: 'failed' });
  await render(<DayMapScreen />);
  await screen.findByText("Couldn't load your schedule");
  expect(mockMap).not.toHaveBeenCalled();
  await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
  await waitFor(() => expect(mockMap).toHaveBeenCalled());
});

test('summer says no term is in session', async () => {
  mockLoad.mockResolvedValue({ state: 'summer' });
  await render(<DayMapScreen />);
  await screen.findByText('No term is in session.');
  expect(mockMap).not.toHaveBeenCalled();
});

test('no saved address: the map still shows, without a home', async () => {
  mockCtx.userLocations = [];
  await render(<DayMapScreen />);
  await waitFor(() => expect(mockMap).toHaveBeenCalled());
  expect(mapProps().home).toBeNull();
});

test('titles', () => {
  expect(dayMapTitle('Mo', 'Mo')).toBe("Today's Map");
  expect(dayMapTitle('Fr', 'Mo')).toBe("Friday's Map");
});
