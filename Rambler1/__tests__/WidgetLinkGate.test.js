// WidgetLinkGate.test.js — a tap on the widget opens the day map page.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { Linking } from 'react-native';
import { render, act, waitFor } from '@testing-library/react-native';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));

import WidgetLinkGate, { __resetWidgetLinkGateForTests } from '../components/WidgetLinkGate';

let urlListener = null;
const mockRemove = jest.fn();
let initialUrl = null;

beforeEach(() => {
  __resetWidgetLinkGateForTests();
  mockNavigate.mockReset();
  mockRemove.mockReset();
  urlListener = null;
  initialUrl = null;
  jest.spyOn(Linking, 'getInitialURL').mockImplementation(async () => initialUrl);
  jest.spyOn(Linking, 'addEventListener').mockImplementation((type, listener) => {
    if (type === 'url') urlListener = listener;
    return { remove: mockRemove };
  });
});
afterEach(() => {
  Linking.getInitialURL.mockRestore();
  Linking.addEventListener.mockRestore();
});

const DAY_MAP = (day) => ['More', { screen: 'DayMap', initial: false, params: { day } }];

test('the address that launched the app opens that day\'s map, with the More hub underneath', async () => {
  initialUrl = 'ramblerregistrar://day-map?weekday=2';
  await render(<WidgetLinkGate />);
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledWith(...DAY_MAP('Mo')));
  expect(mockNavigate).toHaveBeenCalledTimes(1);
});

test('a tap while the app is running opens it too', async () => {
  await render(<WidgetLinkGate />);
  await act(async () => urlListener({ url: 'ramblerregistrar://day-map?weekday=6' }));
  expect(mockNavigate).toHaveBeenCalledWith(...DAY_MAP('Fr'));
  await act(async () => urlListener({ url: 'ramblerregistrar://day-map' }));
  expect(mockNavigate).toHaveBeenLastCalledWith(...DAY_MAP(null));
});

test('the registration widget\'s tap opens the Schedule tab', async () => {
  await render(<WidgetLinkGate />);
  await act(async () => urlListener({ url: 'ramblerregistrar://registration' }));
  expect(mockNavigate).toHaveBeenCalledTimes(1);
  expect(mockNavigate).toHaveBeenCalledWith('Schedule');
});

test('addresses that are not ours go nowhere', async () => {
  initialUrl = 'exp+ramblerregistrar://expo-development-client/?url=http%3A%2F%2F10.0.0.2%3A8081';
  await render(<WidgetLinkGate />);
  await act(async () => urlListener({ url: 'https://locus.luc.edu' }));
  await act(async () => urlListener({}));
  await act(async () => urlListener(undefined));
  await new Promise((r) => setTimeout(r, 10));
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('the launch address is acted on once per launch, not again after signing out and back in', async () => {
  initialUrl = 'ramblerregistrar://day-map?weekday=2';
  const view = await render(<WidgetLinkGate />);
  await waitFor(() => expect(mockNavigate).toHaveBeenCalledTimes(1));
  await view.unmount();
  expect(mockRemove).toHaveBeenCalledTimes(1);
  await render(<WidgetLinkGate />);
  await new Promise((r) => setTimeout(r, 10));
  expect(mockNavigate).toHaveBeenCalledTimes(1);
});

test('a launch address that cannot be read is not a crash', async () => {
  Linking.getInitialURL.mockRejectedValue(new Error('unavailable'));
  await render(<WidgetLinkGate />);
  await new Promise((r) => setTimeout(r, 10));
  expect(mockNavigate).not.toHaveBeenCalled();
});
