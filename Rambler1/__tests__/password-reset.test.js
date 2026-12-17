// password-reset.test.js — "Forgot password": what is asked of Firebase and
// what the student is told.
import { requestPasswordReset, sentMessage } from '../password-reset';

const firebaseError = (code) => Object.assign(new Error(code), { code });
const SENT = sentMessage('sam@luc.edu');

test('asks Firebase to email the address typed, trimmed', async () => {
  const send = jest.fn(async () => {});
  expect(await requestPasswordReset('  sam@luc.edu ', send)).toEqual({ state: 'sent', message: SENT });
  expect(send).toHaveBeenCalledTimes(1);
  expect(send).toHaveBeenCalledWith('sam@luc.edu');
});

test('says the same thing when no account uses the address', async () => {
  const send = jest.fn(async () => { throw firebaseError('auth/user-not-found'); });
  expect(await requestPasswordReset('sam@luc.edu', send)).toEqual({ state: 'sent', message: SENT });
});

test('the message names the address, so a typo shows, and never says whether an account exists', () => {
  expect(SENT).toMatch(/^If an account uses sam@luc\.edu, /);
  expect(SENT).toMatch(/spam folder/);
  expect(SENT).not.toMatch(/no account|not found|doesn't exist|does not exist/i);
  expect(SENT).not.toMatch(/—/); // no em dash: the app shows it as is
});

test('nothing typed asks for the email first, and sends nothing', async () => {
  const send = jest.fn();
  for (const v of ['', '   ', null, undefined]) {
    expect((await requestPasswordReset(v, send)).state).toBe('need-email');
  }
  expect((await requestPasswordReset('', send)).message).toBe('Type your email in the box above, then press Forgot password.');
  expect(send).not.toHaveBeenCalled();
});

test('something that is not an email address is not sent', async () => {
  const send = jest.fn();
  for (const v of ['sam', 'sam@', 'sam@luc', 'sam luc@luc.edu', '@luc.edu']) {
    expect(await requestPasswordReset(v, send)).toEqual({ state: 'bad-email', message: "That doesn't look like an email address." });
  }
  expect(send).not.toHaveBeenCalled();
});

test('an address Firebase rejects reads the same as one the app rejects', async () => {
  for (const code of ['auth/invalid-email', 'auth/missing-email']) {
    const send = jest.fn(async () => { throw firebaseError(code); });
    expect((await requestPasswordReset('sam@luc.edu', send)).state).toBe('bad-email');
  }
});

test('too many tries says to wait', async () => {
  const send = jest.fn(async () => { throw firebaseError('auth/too-many-requests'); });
  expect(await requestPasswordReset('sam@luc.edu', send))
    .toEqual({ state: 'wait', message: 'Too many tries. Wait a few minutes, then try again.' });
});

test('no connection says so', async () => {
  const send = jest.fn(async () => { throw firebaseError('auth/network-request-failed'); });
  expect(await requestPasswordReset('sam@luc.edu', send))
    .toEqual({ state: 'offline', message: 'The email could not be sent. Check your connection and try again.' });
});

test('anything else is a plain failure, not a crash', async () => {
  for (const thrown of [firebaseError('auth/internal-error'), new Error('boom'), null, 'x']) {
    const send = jest.fn(async () => { throw thrown; });
    expect(await requestPasswordReset('sam@luc.edu', send))
      .toEqual({ state: 'failed', message: 'The email could not be sent. Please try again.' });
  }
});
