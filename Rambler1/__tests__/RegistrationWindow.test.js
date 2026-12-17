// RegistrationWindow.test.js — "My registration opens" in Profile: shows the
// estimate, lets the student enter their own time, and goes back to the
// estimate on request.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('../alert', () => jest.fn());

const mockContext = { user: { uid: 'u1' }, classYear: 'Junior', isHonors: false, isAthlete: false };
jest.mock('../AppContext', () => ({ useAppContext: () => mockContext }));

import { RegistrationWindowBlock, RegistrationWindowPanel } from '../components/RegistrationWindow';
import { REGISTRATION_WINDOW_KEY, __resetWindowStoreForTests } from '../registration-window-store';
import showAlert from '../alert';

// 2026-12-17: Spring 2027 registration is over, so the next one is Fall 2027,
// whose week Loyola has not posted (assumed Mon Apr 12, 2027).
const NOW = new Date(2026, 11, 17, 9, 0);

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.setSystemTime(NOW);
  jest.clearAllMocks();
  __resetWindowStoreForTests();
  await AsyncStorage.clear();
  mockContext.classYear = 'Junior';
  mockContext.isHonors = false;
});

afterEach(() => {
  jest.useRealTimers();
});

describe('RegistrationWindowBlock', () => {
  it('shows the estimate for the next registration and says it is one', async () => {
    await render(<RegistrationWindowBlock onEdit={jest.fn()} />);
    expect(screen.getByText('Tue, Apr 13 at 4:00 PM')).toBeTruthy();
    expect(screen.getByText(/An estimate from your class year/)).toBeTruthy();
    expect(screen.getByText(/Loyola has not posted Fall 2027 dates yet/)).toBeTruthy();
    expect(screen.getByText(/LOCUS shows your exact time/)).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Set my time' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Use the estimate' })).toBeNull();
  });

  it('moves an Honors student to the first slot of their day', async () => {
    mockContext.isHonors = true;
    await render(<RegistrationWindowBlock onEdit={jest.fn()} />);
    expect(screen.getByText('Tue, Apr 13 at 9:00 AM')).toBeTruthy();
  });

  it('says the time is not set when there is no class year to estimate from', async () => {
    mockContext.classYear = '';
    await render(<RegistrationWindowBlock onEdit={jest.fn()} />);
    expect(screen.getByText('Not set for Fall 2027')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Set my time' })).toBeTruthy();
  });

  it('shows a saved time as the student’s own, and can go back to the estimate', async () => {
    await AsyncStorage.setItem(REGISTRATION_WINDOW_KEY, JSON.stringify({
      uid: 'u1', termCode: '1276', opensAt: new Date(2027, 3, 13, 10, 30).toISOString(),
    }));
    await render(<RegistrationWindowBlock onEdit={jest.fn()} />);
    await waitFor(() => expect(screen.getByText('Tue, Apr 13 at 10:30 AM')).toBeTruthy());
    expect(screen.getByText('The time you entered for Fall 2027 registration.')).toBeTruthy();
    expect(screen.queryByText(/LOCUS shows your exact time/)).toBeNull();

    await fireEvent.press(screen.getByRole('button', { name: 'Use the estimate' }));
    await waitFor(() => expect(screen.getByText('Tue, Apr 13 at 4:00 PM')).toBeTruthy());
    expect(await AsyncStorage.getItem(REGISTRATION_WINDOW_KEY)).toBeNull();
  });

  it('opens the picker from "Set my time"', async () => {
    const onEdit = jest.fn();
    await render(<RegistrationWindowBlock onEdit={onEdit} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Set my time' }));
    expect(onEdit).toHaveBeenCalledTimes(1);
  });
});

describe('RegistrationWindowPanel', () => {
  it('starts on the estimate and saves the day and time the student picks', async () => {
    const onBack = jest.fn();
    await render(<RegistrationWindowPanel visible onBack={onBack} />);

    // Opens on the estimate, so the save button already names it.
    expect(screen.getByRole('button', { name: 'Save Tue, Apr 13 at 4:00 PM' })).toBeTruthy();

    await fireEvent.press(screen.getByRole('radio', { name: 'Mon, Apr 12' }));
    await fireEvent.press(screen.getByRole('radio', { name: '1:30 PM' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Save Mon, Apr 12 at 1:30 PM' }));

    await waitFor(() => expect(onBack).toHaveBeenCalledTimes(1));
    expect(JSON.parse(await AsyncStorage.getItem(REGISTRATION_WINDOW_KEY))).toEqual({
      uid: 'u1', termCode: '1276', opensAt: new Date(2027, 3, 12, 13, 30).toISOString(),
    });
    expect(showAlert).not.toHaveBeenCalled();
  });

  it('will not save until both a day and a time are picked', async () => {
    mockContext.classYear = ''; // nothing to start from
    const onBack = jest.fn();
    await render(<RegistrationWindowPanel visible onBack={onBack} />);

    const save = screen.getByRole('button', { name: 'Pick a day and a time' });
    expect(save.props.accessibilityState.disabled).toBe(true);
    await fireEvent.press(save);
    expect(onBack).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByRole('radio', { name: 'Wed, Apr 14' }));
    expect(screen.getByRole('button', { name: 'Pick a day and a time' })).toBeTruthy();
    await fireEvent.press(screen.getByRole('radio', { name: '9:00 AM' }));
    expect(screen.getByRole('button', { name: 'Save Wed, Apr 14 at 9:00 AM' })).toBeTruthy();
  });

  it('says so when the time could not be kept on the phone', async () => {
    const setItem = jest.spyOn(AsyncStorage, 'setItem').mockRejectedValueOnce(new Error('disk full'));
    const onBack = jest.fn();
    await render(<RegistrationWindowPanel visible onBack={onBack} />);
    await fireEvent.press(screen.getByRole('button', { name: 'Save Tue, Apr 13 at 4:00 PM' }));
    await waitFor(() => expect(showAlert).toHaveBeenCalledWith("Couldn't save your time", expect.any(String)));
    expect(onBack).toHaveBeenCalledTimes(1);
    setItem.mockRestore();
  });

  it('Back leaves without saving', async () => {
    const onBack = jest.fn();
    await render(<RegistrationWindowPanel visible onBack={onBack} />);
    await fireEvent.press(screen.getByRole('radio', { name: 'Fri, Apr 16' }));
    await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
    expect(await AsyncStorage.getItem(REGISTRATION_WINDOW_KEY)).toBeNull();
  });
});
