// TestToolsScreen.test.js — the tester's switches (test builds only).
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { Platform } from 'react-native';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('../AppContext', () => ({ useAppContext: () => ({ user: { uid: 'u1', isAnonymous: false } }) }));
const SECTION = {
  class_number: '4821', subject: 'COMP', catalog_number: '271', section_number: '002',
  meeting_days: 'MoWeFr', meeting_time_start: '10:25AM', meeting_time_end: '11:15AM',
};
const WATCHED = {
  class_number: '5150', subject: 'MATH', catalog_number: '162', section_number: '004',
  meeting_days: 'TuTh', meeting_time_start: '1:00PM', meeting_time_end: '2:15PM',
};
const mockFetchSchedule = jest.fn();
const mockFetchWatches = jest.fn();
jest.mock('../firestore-data', () => ({
  fetchSchedule: (...a) => mockFetchSchedule(...a),
  fetchWatches: (...a) => mockFetchWatches(...a),
  getSectionsByClassNumbers: jest.fn(async (term, ids) => (ids[0] === '5150' ? [WATCHED] : [SECTION])),
}));
let mockPermission = 'granted';
const mockSchedule = jest.fn(async () => 'id');
const mockChannel = jest.fn(async () => ({}));
jest.mock('expo-notifications', () => ({
  SchedulableTriggerInputTypes: { TIME_INTERVAL: 'timeInterval' },
  AndroidImportance: { LOW: 2, MAX: 5 },
  setNotificationChannelAsync: (...a) => mockChannel(...a),
  getPermissionsAsync: jest.fn(async () => ({ status: mockPermission })),
  requestPermissionsAsync: jest.fn(async () => ({ status: mockPermission })),
  scheduleNotificationAsync: (...a) => mockSchedule(...a),
}));

import AsyncStorage from '@react-native-async-storage/async-storage';
import TestToolsScreen from '../screens/TestToolsScreen';
import { getTestTools, TEST_TOOLS_KEY, __setTestToolsForTests } from '../test-tools';

const realOS = Platform.OS;
beforeEach(async () => {
  Platform.OS = 'ios';
  await AsyncStorage.clear();
  __setTestToolsForTests({ enabled: true });
  mockPermission = 'granted';
  mockSchedule.mockClear();
  mockChannel.mockClear();
  mockFetchSchedule.mockReset().mockResolvedValue({ section_ids: ['4821'] });
  mockFetchWatches.mockReset().mockResolvedValue([]);
});
afterEach(() => {
  Platform.OS = realOS;
  __setTestToolsForTests({ enabled: false });
});

test('says plainly that it is for testing and what it leaves alone', async () => {
  await render(<TestToolsScreen />);
  expect(screen.getByText(/For testing only\./)).toBeTruthy();
  expect(screen.getByText(/Home, Profile and the fill warnings keep the real date\./)).toBeTruthy();
});

test('choosing a term to pretend stores it, and "The real date" clears it', async () => {
  await render(<TestToolsScreen />);
  const real = screen.getByRole('radio', { name: 'The real date' });
  expect(real.props.accessibilityState.checked).toBe(true);

  // The two terms nearest today are offered by name.
  expect(screen.getAllByText(/^(Fall|Spring) \d{4}$/).length).toBe(2);
  await fireEvent.press(screen.getAllByText(/^(Fall|Spring) \d{4}$/)[1]);
  expect(getTestTools().termCode).toMatch(/^1\d{2}[26]$/);
  await waitFor(async () => expect(JSON.parse(await AsyncStorage.getItem(TEST_TOOLS_KEY)).termCode).toBe(getTestTools().termCode));

  await fireEvent.press(screen.getByText('The real date'));
  expect(getTestTools().termCode).toBeNull();
});

test('pretending the window says when it opens and what to expect', async () => {
  await render(<TestToolsScreen />);
  const before = Date.now();
  await fireEvent.press(screen.getByText('In 2 hours 3 minutes'));
  const at = getTestTools().windowAt;
  expect(at - before).toBeGreaterThanOrEqual(123 * 60000 - 1000);
  expect(at - before).toBeLessThanOrEqual(123 * 60000 + 5000);
  expect(screen.getByText(/Pretending the window opens at \d+:\d\d [AP]M\. The countdown should appear by itself in about 3 minutes/)).toBeTruthy();

  await fireEvent.press(screen.getByText('The real time'));
  expect(getTestTools().windowAt).toBeNull();
  expect(screen.queryByText(/Pretending the window/)).toBeNull();
});

test('the test seat alert is scheduled for a class on the schedule, as the backend would send it', async () => {
  await render(<TestToolsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Send a test seat alert in 5 seconds' }));
  await waitFor(() => expect(mockSchedule).toHaveBeenCalledTimes(1));
  const request = mockSchedule.mock.calls[0][0];
  expect(request.trigger).toEqual({ type: 'timeInterval', seconds: 5 });
  expect(request.content).toMatchObject({
    title: 'Seat opened: COMP 271', categoryIdentifier: 'seat-open',
    data: { classNumber: '4821', courseCode: 'COMP 271', sectionNumber: '002' },
  });
  expect(screen.getByText(/Sent\. It arrives in 5 seconds/)).toBeTruthy();
});

test('a class being watched comes first, and the note says the buttons change a real watch', async () => {
  mockFetchWatches.mockResolvedValue([{ class_number: '5150', term_code: '1272' }]);
  await render(<TestToolsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Send a test seat alert in 5 seconds' }));
  await waitFor(() => expect(mockSchedule).toHaveBeenCalledTimes(1));
  expect(mockFetchWatches).toHaveBeenCalledWith('u1');
  expect(mockSchedule.mock.calls[0][0].content).toMatchObject({
    title: 'Seat opened: MATH 162',
    data: { classNumber: '5150', termCode: '1272', courseCode: 'MATH 162', sectionNumber: '004' },
  });
  expect(screen.getByText(/You are watching MATH 162 Sec 004, so Stop watching removes that watch and Undo puts it back./)).toBeTruthy();
});

test('a schedule class that is not watched: the note says what the buttons will do', async () => {
  await render(<TestToolsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Send a test seat alert in 5 seconds' }));
  await screen.findByText(/You are not watching COMP 271 Sec 002, so Stop watching has nothing to remove and Undo starts a watch on it./);
});

test('a schedule class that is also watched counts as watched', async () => {
  // A watch with no term on it (an old one) cannot be looked up, so the schedule class is used.
  mockFetchWatches.mockResolvedValue([{ class_number: '4821', term_code: '' }]);
  await render(<TestToolsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Send a test seat alert in 5 seconds' }));
  await screen.findByText(/You are watching COMP 271 Sec 002/);
});

test('the watch list failing to load falls back to the schedule', async () => {
  mockFetchWatches.mockRejectedValue(new Error('offline'));
  await render(<TestToolsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Send a test seat alert in 5 seconds' }));
  await waitFor(() => expect(mockSchedule).toHaveBeenCalledTimes(1));
  expect(mockSchedule.mock.calls[0][0].content.title).toBe('Seat opened: COMP 271');
});

test('on Android the alert goes to the channel real seat alerts use', async () => {
  Platform.OS = 'android';
  await render(<TestToolsScreen />);
  expect(screen.getByText(/Leave the app before it arrives to try Stop watching from the notification shade./)).toBeTruthy();
  await fireEvent.press(screen.getByRole('button', { name: 'Send a test seat alert in 5 seconds' }));
  await waitFor(() => expect(mockSchedule).toHaveBeenCalledTimes(1));
  expect(mockChannel).toHaveBeenCalledWith('seat-alerts', expect.objectContaining({ name: 'Seat alerts', importance: 5 }));
  expect(mockSchedule.mock.calls[0][0].trigger).toEqual({ type: 'timeInterval', seconds: 5, channelId: 'seat-alerts' });
});

test('on iPhone there is no channel and no Android advice', async () => {
  await render(<TestToolsScreen />);
  expect(screen.queryByText(/notification shade/)).toBeNull();
  await fireEvent.press(screen.getByRole('button', { name: 'Send a test seat alert in 5 seconds' }));
  await waitFor(() => expect(mockSchedule).toHaveBeenCalledTimes(1));
  expect(mockChannel).not.toHaveBeenCalled();
});

test('no class on the schedule, or notifications off: it says why and sends nothing', async () => {
  mockFetchSchedule.mockResolvedValue({ section_ids: [] });
  await render(<TestToolsScreen />);
  await fireEvent.press(screen.getByRole('button', { name: 'Send a test seat alert in 5 seconds' }));
  await screen.findByText(/Add a class to your schedule first/);

  mockPermission = 'denied';
  await fireEvent.press(screen.getByRole('button', { name: 'Send a test seat alert in 5 seconds' }));
  await screen.findByText(/Notifications are turned off for Rambler Registrar in Settings\./);
  expect(mockSchedule).not.toHaveBeenCalled();
});

test('"Turn everything off" clears both pretends', async () => {
  await render(<TestToolsScreen />);
  await fireEvent.press(screen.getAllByText(/^(Fall|Spring) \d{4}$/)[0]);
  await fireEvent.press(screen.getByText('In 10 minutes'));
  await fireEvent.press(screen.getByRole('button', { name: 'Turn all test tools off' }));
  expect(getTestTools()).toEqual({ termCode: null, windowAt: null });
});
