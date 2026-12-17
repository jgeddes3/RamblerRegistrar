// ShortcutGate.test.js — a shortcut chosen under the app icon opens its tab.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { render, act } from '@testing-library/react-native';

const mockNavigate = jest.fn();
jest.mock('@react-navigation/native', () => ({ useNavigation: () => ({ navigate: mockNavigate }) }));

// The phone's side: what it was handed, the shortcut that launched the app,
// and the listener it calls when one is chosen while the app runs.
const mockPhone = { initial: undefined, items: null, listener: null, removed: 0, setItemsFails: false };
jest.mock('expo-quick-actions', () => ({
  get initial() { return mockPhone.initial; },
  setItems: jest.fn((items) => {
    mockPhone.items = items;
    return mockPhone.setItemsFails ? Promise.reject(new Error('unsupported')) : Promise.resolve();
  }),
  addListener: jest.fn((listener) => {
    mockPhone.listener = listener;
    return { remove: () => { mockPhone.removed += 1; } };
  }),
}));

import * as QuickActions from 'expo-quick-actions';
import ShortcutGate, { startAppShortcuts, KEPT_SHORTCUT_MS, __resetShortcutsForTests } from '../components/ShortcutGate';

beforeEach(() => {
  __resetShortcutsForTests();
  mockNavigate.mockReset();
  QuickActions.setItems.mockClear();
  QuickActions.addListener.mockClear();
  Object.assign(mockPhone, { initial: undefined, items: null, listener: null, removed: 0, setItemsFails: false });
});
afterEach(() => {
  jest.restoreAllMocks();
});

const SEARCH = () => ['Search', { focusSearchAt: expect.any(Number) }];

test('starting hands the phone the two shortcuts, once', () => {
  startAppShortcuts('ios');
  startAppShortcuts('ios');
  expect(QuickActions.setItems).toHaveBeenCalledTimes(1);
  expect(mockPhone.items.map((i) => i.title)).toEqual(['My schedule', 'Search classes']);
  expect(QuickActions.addListener).toHaveBeenCalledTimes(1);
});

test('on web nothing is handed over and nothing listens', () => {
  startAppShortcuts('web');
  expect(QuickActions.setItems).not.toHaveBeenCalled();
  expect(QuickActions.addListener).not.toHaveBeenCalled();
});

test('the shortcut that launched the app opens its tab once the tabs are there', async () => {
  mockPhone.initial = { id: 'schedule', title: 'My schedule' };
  startAppShortcuts('android');
  expect(mockNavigate).not.toHaveBeenCalled(); // nobody signed in yet
  await render(<ShortcutGate />);
  expect(mockNavigate).toHaveBeenCalledTimes(1);
  expect(mockNavigate).toHaveBeenCalledWith('Schedule');
});

test('a shortcut chosen while the app is running opens its tab', async () => {
  startAppShortcuts('ios');
  await render(<ShortcutGate />);
  await act(async () => mockPhone.listener({ id: 'schedule' }));
  expect(mockNavigate).toHaveBeenLastCalledWith('Schedule');
  await act(async () => mockPhone.listener({ id: 'search' }));
  expect(mockNavigate).toHaveBeenLastCalledWith(...SEARCH());
  expect(mockNavigate).toHaveBeenCalledTimes(2);
});

test('"Search classes" asks for the search box each time it is chosen', async () => {
  let now = 1000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  startAppShortcuts('ios');
  await render(<ShortcutGate />);
  await act(async () => mockPhone.listener({ id: 'search' }));
  now = 2000;
  await act(async () => mockPhone.listener({ id: 'search' }));
  expect(mockNavigate.mock.calls.map((c) => c[1].focusSearchAt)).toEqual([1000, 2000]);
});

test('a shortcut chosen on the login page waits for sign-in', async () => {
  startAppShortcuts('ios');
  await act(async () => mockPhone.listener({ id: 'search' }));
  expect(mockNavigate).not.toHaveBeenCalled();
  await render(<ShortcutGate />);
  expect(mockNavigate).toHaveBeenCalledWith(...SEARCH());
});

test('but not for long: a stale one is dropped', async () => {
  let now = 1000;
  jest.spyOn(Date, 'now').mockImplementation(() => now);
  startAppShortcuts('ios');
  await act(async () => mockPhone.listener({ id: 'search' }));
  now += KEPT_SHORTCUT_MS + 1;
  await render(<ShortcutGate />);
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('a kept shortcut is used once, not again after signing out and back in', async () => {
  mockPhone.initial = { id: 'search' };
  startAppShortcuts('ios');
  const view = await render(<ShortcutGate />);
  expect(mockNavigate).toHaveBeenCalledTimes(1);
  await view.unmount();
  await render(<ShortcutGate />);
  expect(mockNavigate).toHaveBeenCalledTimes(1);
});

test('shortcuts that are not ours go nowhere', async () => {
  mockPhone.initial = { id: 'left-over-from-an-older-version' };
  startAppShortcuts('ios');
  await render(<ShortcutGate />);
  await act(async () => mockPhone.listener({ id: 'compose' }));
  await act(async () => mockPhone.listener(undefined));
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('a phone that refuses the list is not a crash', async () => {
  mockPhone.setItemsFails = true;
  expect(() => startAppShortcuts('android')).not.toThrow();
  await render(<ShortcutGate />);
  await new Promise((r) => setTimeout(r, 10));
  expect(mockNavigate).not.toHaveBeenCalled();
});

test('a build with no shortcut support is not a crash', async () => {
  QuickActions.setItems.mockImplementationOnce(() => { throw new Error('no native module'); });
  expect(() => startAppShortcuts('ios')).not.toThrow();
  await render(<ShortcutGate />);
  expect(mockNavigate).not.toHaveBeenCalled();
});
