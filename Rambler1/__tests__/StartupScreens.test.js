// StartupScreens.test.js — the loading screen, the failure screen and the
// error catchers. RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { Text } from 'react-native';
import { render, screen, fireEvent, act } from '@testing-library/react-native';

const mockHide = jest.fn(async () => {});
jest.mock('expo-splash-screen', () => ({ hideAsync: (...a) => mockHide(...a) }));

import StartupScreen from '../components/StartupScreen';
import StartupFailure, { failureRoot, hideLaunchScreen } from '../components/StartupFailure';
import AppErrorBoundary, { QuietBoundary } from '../components/AppErrorBoundary';
import { SHOW_PROGRESS_AFTER_MS, SLOW_AFTER_MS } from '../startup';

beforeEach(() => mockHide.mockClear());

describe('StartupScreen', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('takes the launch screen down as soon as it is laid out', async () => {
    const view = await render(<StartupScreen statuses={{}} />);
    await fireEvent(view.root, 'layout', { nativeEvent: { layout: { width: 390, height: 844 } } });
    expect(mockHide).toHaveBeenCalled();
  });

  test('an ordinary launch shows only the logo: no bar, no words', async () => {
    await render(<StartupScreen statuses={{}} />);
    expect(screen.queryByRole('progressbar')).toBeNull();
    expect(screen.queryByText('Signing in')).toBeNull();
  });

  test('after a moment, a bar and a line saying what is loading', async () => {
    const view = await render(<StartupScreen statuses={{ signIn: 'running' }} />);
    await act(async () => { jest.advanceTimersByTime(SHOW_PROGRESS_AFTER_MS); });
    const bar = screen.getByRole('progressbar');
    expect(bar.props.accessibilityValue).toEqual({ min: 0, max: 100, now: 0 });
    expect(screen.getByText('Signing in')).toBeTruthy();

    await view.rerender(<StartupScreen statuses={{ signIn: 'done', catalog: 'running', fonts: 'done' }} />);
    expect(screen.getByRole('progressbar').props.accessibilityValue.now).toBe(67);
    expect(screen.getByText('Opening the course catalog')).toBeTruthy();
    expect(screen.queryByText(/longer than usual/)).toBeNull();
  });

  test('after five seconds it says so, and that the app will open either way', async () => {
    await render(<StartupScreen statuses={{ signIn: 'running' }} />);
    await act(async () => { jest.advanceTimersByTime(SLOW_AFTER_MS); });
    expect(screen.getByText('This is taking longer than usual. The app will open in a few seconds either way.')).toBeTruthy();
  });
});

describe('StartupFailure', () => {
  test('takes the launch screen down, says what happened and offers to try again', async () => {
    const onRetry = jest.fn();
    await render(<StartupFailure title="Something went wrong" message="Try again." detail="boom" onRetry={onRetry} />);
    expect(mockHide).toHaveBeenCalled();
    expect(screen.getByRole('header', { name: 'Something went wrong' })).toBeTruthy();
    expect(screen.getByText('boom')).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  test('an app that failed to load: no button, since only reopening helps', async () => {
    const Root = failureRoot('Cannot find native module');
    await render(<Root />);
    expect(screen.getByText('Rambler Registrar could not start')).toBeTruthy();
    expect(screen.getByText(/Close the app and open it again\./)).toBeTruthy();
    expect(screen.getByText('Cannot find native module')).toBeTruthy();
    expect(screen.queryByRole('button')).toBeNull();
  });

  test('hiding the launch screen never throws, even when the library does', () => {
    mockHide.mockImplementationOnce(() => { throw new Error('no splash'); });
    expect(() => hideLaunchScreen()).not.toThrow();
    mockHide.mockImplementationOnce(() => Promise.reject(new Error('already hidden')));
    expect(() => hideLaunchScreen()).not.toThrow();
  });
});

describe('the error catchers', () => {
  let quiet;
  beforeEach(() => { quiet = jest.spyOn(console, 'error').mockImplementation(() => {}); });
  afterEach(() => quiet.mockRestore());

  let shouldThrow = true;
  const Flaky = () => {
    if (shouldThrow) throw new Error('schedule was not an array');
    return <Text>Home</Text>;
  };

  test('a screen that throws becomes the failure screen, and "Try again" draws the app afresh', async () => {
    shouldThrow = true;
    await render(<AppErrorBoundary><Flaky /></AppErrorBoundary>);
    expect(screen.getByText('Something went wrong')).toBeTruthy();
    expect(screen.getByText('schedule was not an array')).toBeTruthy();
    expect(mockHide).toHaveBeenCalled(); // never left behind a launch screen

    shouldThrow = false;
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(screen.getByText('Home')).toBeTruthy();
    expect(screen.queryByText('Something went wrong')).toBeNull();
  });

  test('a background part that throws is dropped and the app carries on', async () => {
    shouldThrow = true;
    await render(
      <AppErrorBoundary>
        <QuietBoundary name="the class widget"><Flaky /></QuietBoundary>
        <Text>Schedule</Text>
      </AppErrorBoundary>,
    );
    expect(screen.getByText('Schedule')).toBeTruthy();
    expect(screen.queryByText('Something went wrong')).toBeNull();
  });
});
