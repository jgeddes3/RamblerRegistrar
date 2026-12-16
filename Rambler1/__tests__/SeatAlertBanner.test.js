// SeatAlertBanner.test.js — the tapped seat alert, under the top bar.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { Linking } from 'react-native';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react-native';

const mockGetSections = jest.fn();
jest.mock('../firestore-data', () => ({
  getSectionsByClassNumbers: (...a) => mockGetSections(...a),
}));
const mockDetail = jest.fn(() => null);
jest.mock('../CourseDetailModal', () => (props) => mockDetail(props));

import SeatAlertBanner from '../components/SeatAlertBanner';
import { setSeatAlert, getSeatAlert, __resetSeatAlertForTests } from '../seat-alert';
import { __resetTermForTests } from '../term';

const NOV_2026 = new Date(2026, 10, 18); // registering for Spring 2027 = 1272
const ALERT = {
  id: 'n1', classNumber: '4821', termCode: '1272',
  title: 'Seat opened: COMP 271', body: 'COMP 271 Sec 002 (MoWeFr 10:25AM) is now Open',
  sentAt: null, action: 'expo.modules.notifications.actions.DEFAULT',
};
const SECTION = {
  class_number: '4821', subject: 'COMP', catalog_number: '271', section_number: '002',
  title: 'Data Structures', status: 'Closed',
};

const lastDetailProps = () => mockDetail.mock.calls[mockDetail.mock.calls.length - 1][0];

beforeEach(() => {
  jest.useFakeTimers({ now: NOV_2026, doNotFake: [
    'setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'setImmediate', 'clearImmediate',
    'nextTick', 'queueMicrotask', 'requestAnimationFrame', 'cancelAnimationFrame',
    'requestIdleCallback', 'cancelIdleCallback', 'performance', 'hrtime',
  ] });
  __resetTermForTests(NOV_2026);
  __resetSeatAlertForTests();
  mockGetSections.mockReset().mockResolvedValue([SECTION]);
  mockDetail.mockClear();
});
afterEach(() => jest.useRealTimers());

test('no alert: nothing on screen and nothing read', async () => {
  await render(<SeatAlertBanner />);
  expect(screen.queryByText(/Seat opened/)).toBeNull();
  expect(mockGetSections).not.toHaveBeenCalled();
});

test('shows what the alert said, when it was sent, and to confirm in LOCUS', async () => {
  await render(<SeatAlertBanner />);
  await act(async () => setSeatAlert({ ...ALERT, sentAt: new Date(2026, 10, 18, 14, 14).getTime() }));
  expect(screen.getByRole('header', { name: 'Seat opened: COMP 271' })).toBeTruthy();
  expect(screen.getByText('COMP 271 Sec 002 (MoWeFr 10:25AM) is now Open')).toBeTruthy();
  expect(screen.getByText(/Sent \d+:\d\d [AP]M today\. Seat counts in the app are read once a day, so confirm in LOCUS\./)).toBeTruthy();
  expect(mockGetSections).toHaveBeenCalledWith('1272', ['4821']);
});

test('View section opens that section in the course pop-up, and closing it keeps the banner', async () => {
  await render(<SeatAlertBanner />);
  await act(async () => setSeatAlert(ALERT));
  const button = await screen.findByRole('button', { name: 'View COMP 271 section 002' });
  expect(lastDetailProps().visible).toBe(false);

  await fireEvent.press(button);
  expect(lastDetailProps()).toMatchObject({
    visible: true,
    course: { code: 'COMP 271', name: 'Data Structures' },
    section: SECTION,
  });

  await act(async () => lastDetailProps().onClose());
  expect(lastDetailProps().visible).toBe(false);
  expect(screen.getByText('Seat opened: COMP 271')).toBeTruthy();
});

test('a section that cannot be read still shows the alert, without the button', async () => {
  mockGetSections.mockResolvedValue([]);
  await render(<SeatAlertBanner />);
  await act(async () => setSeatAlert(ALERT));
  await waitFor(() => expect(mockGetSections).toHaveBeenCalled());
  expect(screen.getByText('Seat opened: COMP 271')).toBeTruthy();
  expect(screen.queryByText('View section')).toBeNull();
});

test('an alert from another term shows without the button', async () => {
  await render(<SeatAlertBanner />);
  await act(async () => setSeatAlert({ ...ALERT, termCode: '1266' }));
  await waitFor(() => expect(mockGetSections).toHaveBeenCalledWith('1266', ['4821']));
  expect(screen.getByText('Seat opened: COMP 271')).toBeTruthy();
  expect(screen.queryByText('View section')).toBeNull();
});

test('a newer alert replaces the banner but leaves an open pop-up alone', async () => {
  await render(<SeatAlertBanner />);
  await act(async () => setSeatAlert(ALERT));
  await fireEvent.press(await screen.findByRole('button', { name: 'View COMP 271 section 002' }));

  const other = { ...SECTION, class_number: '5000', catalog_number: '363', section_number: '001', title: 'Algorithms' };
  mockGetSections.mockResolvedValue([other]);
  await act(async () => setSeatAlert({ ...ALERT, id: 'n2', classNumber: '5000', title: 'Seat opened: COMP 363' }));
  await screen.findByRole('button', { name: 'View COMP 363 section 001' });
  expect(screen.getByText('Seat opened: COMP 363')).toBeTruthy();
  expect(lastDetailProps()).toMatchObject({ visible: true, section: SECTION });
});

test('Dismiss takes the banner away, and its close button reaches 44 pt', async () => {
  await render(<SeatAlertBanner />);
  await act(async () => setSeatAlert(ALERT));
  const close = screen.getByRole('button', { name: 'Dismiss seat alert' });
  const slop = close.props.hitSlop;
  expect(24 + slop.left + slop.right).toBeGreaterThanOrEqual(44);
  expect(24 + slop.top + slop.bottom).toBeGreaterThanOrEqual(44);

  await fireEvent.press(close);
  expect(getSeatAlert()).toBeNull();
  expect(screen.queryByText('Seat opened: COMP 271')).toBeNull();
});

test('Open LOCUS is always offered, even when the section cannot be read', async () => {
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
  mockGetSections.mockResolvedValue([]);
  await render(<SeatAlertBanner />);
  await act(async () => setSeatAlert(ALERT));
  await fireEvent.press(screen.getByRole('link', { name: 'Open LOCUS in your browser' }));
  expect(Linking.openURL).toHaveBeenCalledWith('https://locus.luc.edu');
  Linking.openURL.mockRestore();
});
