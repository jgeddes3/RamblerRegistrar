// LoginForgotPassword.test.js — the "Forgot password?" link on the login page.
// RNTL v14: render() and fireEvent are ASYNC — always await them.
import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';

const mockSignIn = jest.fn();
const mockSendReset = jest.fn();
jest.mock('../auth', () => ({
  signIn: (...args) => mockSignIn(...args),
  sendPasswordReset: (...args) => mockSendReset(...args),
}));
jest.mock('../AppContext', () => ({ useAppContext: () => ({}) }));
jest.mock('../onboarding', () => ({
  loadDraft: jest.fn(async () => null),
  resumeRoutes: jest.fn(() => null),
  clearDraft: jest.fn(),
}));
jest.mock('../components/PrivacyPolicyModal', () => () => null);

import Login from '../Login';

const navigation = { navigate: jest.fn(), reset: jest.fn() };
const firebaseError = (code) => Object.assign(new Error(code), { code });
const LINK = 'Forgot password: email me a link to choose a new one';

beforeEach(() => {
  jest.clearAllMocks();
  mockSendReset.mockResolvedValue(undefined);
});

test('the link is on the login page, under the password box', async () => {
  const view = await render(<Login navigation={navigation} />);
  expect(view.getByText('Forgot password?')).toBeTruthy();
  expect(view.getByLabelText(LINK)).toBeTruthy();
});

test('with an email typed, it asks for the reset email and says to check the inbox', async () => {
  const view = await render(<Login navigation={navigation} />);
  await fireEvent.changeText(view.getByLabelText('Email'), 'sam@luc.edu');
  await fireEvent.press(view.getByLabelText(LINK));
  await waitFor(() => expect(view.getByText(/^If an account uses sam@luc\.edu, /)).toBeTruthy());
  expect(mockSendReset).toHaveBeenCalledWith('sam@luc.edu');
  expect(mockSignIn).not.toHaveBeenCalled();
});

test('it says the same when no account uses the address', async () => {
  mockSendReset.mockRejectedValue(firebaseError('auth/user-not-found'));
  const view = await render(<Login navigation={navigation} />);
  await fireEvent.changeText(view.getByLabelText('Email'), 'nobody@luc.edu');
  await fireEvent.press(view.getByLabelText(LINK));
  await waitFor(() => expect(view.getByText(/^If an account uses nobody@luc\.edu, /)).toBeTruthy());
  expect(view.queryByText(/No account found/)).toBeNull();
});

test('with no email typed, it asks for one and sends nothing', async () => {
  const view = await render(<Login navigation={navigation} />);
  await fireEvent.press(view.getByLabelText(LINK));
  await waitFor(() => expect(view.getByText('Type your email in the box above, then press Forgot password.')).toBeTruthy());
  expect(mockSendReset).not.toHaveBeenCalled();
});

test('a failure is shown as an error, and the link can be pressed again', async () => {
  mockSendReset.mockRejectedValueOnce(firebaseError('auth/network-request-failed'));
  const view = await render(<Login navigation={navigation} />);
  await fireEvent.changeText(view.getByLabelText('Email'), 'sam@luc.edu');
  await fireEvent.press(view.getByLabelText(LINK));
  await waitFor(() => expect(view.getByText('The email could not be sent. Check your connection and try again.')).toBeTruthy());
  await fireEvent.press(view.getByLabelText(LINK));
  await waitFor(() => expect(view.getByText(/^If an account uses sam@luc\.edu, /)).toBeTruthy());
  expect(view.queryByText(/could not be sent/)).toBeNull();
  expect(mockSendReset).toHaveBeenCalledTimes(2);
});

test('while the email is being asked for, a second press does nothing', async () => {
  let finish;
  mockSendReset.mockImplementation(() => new Promise((resolve) => { finish = resolve; }));
  const view = await render(<Login navigation={navigation} />);
  await fireEvent.changeText(view.getByLabelText('Email'), 'sam@luc.edu');
  // Not awaited: the press only settles once the send does.
  const firstPress = fireEvent.press(view.getByLabelText(LINK));
  await waitFor(() => expect(view.getByText('Sending the email...')).toBeTruthy());
  expect(view.getByLabelText(LINK).props.accessibilityState).toMatchObject({ disabled: true, busy: true });
  await fireEvent.press(view.getByLabelText(LINK));
  expect(mockSendReset).toHaveBeenCalledTimes(1);
  finish();
  await firstPress;
  await waitFor(() => expect(view.getByText('Forgot password?')).toBeTruthy());
});

test('changing the email clears the "check your inbox" note', async () => {
  const view = await render(<Login navigation={navigation} />);
  await fireEvent.changeText(view.getByLabelText('Email'), 'sam@luc.edu');
  await fireEvent.press(view.getByLabelText(LINK));
  await waitFor(() => expect(view.getByText(/^If an account uses sam@luc\.edu, /)).toBeTruthy());
  await fireEvent.changeText(view.getByLabelText('Email'), 'sam2@luc.edu');
  expect(view.queryByText(/^If an account uses/)).toBeNull();
});
