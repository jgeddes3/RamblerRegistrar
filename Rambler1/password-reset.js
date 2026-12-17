// password-reset.js — "Forgot password" on the login page: what to ask
// Firebase for, and what to tell the student.
//
// The one rule that shapes the wording: the page says the SAME thing whether
// or not an account uses the address. Otherwise anyone could type addresses
// into the login page to find out who has an account. So "no account found"
// is never said here, and a reset that Firebase refuses for that reason
// reads exactly like one it sent.
//
// requestPasswordReset(email, send) -> { state, message }
//   state: 'sent'       asked for (or would have been): check your email
//          'need-email' nothing typed in the email box yet
//          'bad-email'  what is typed is not an email address
//          'wait'       too many tries: Firebase is holding this phone off
//          'offline'    no connection
//          'failed'     anything else
// `send` is auth.js sendPasswordReset (a parameter so this has no Firebase
// in it and is tested without it). Never throws.

import { EMAIL_SHAPE } from './signup-validation';

export const sentMessage = (email) =>
  `If an account uses ${email}, an email with a link to choose a new password is on its way. `
  + 'Check your inbox and your spam folder.';

const MESSAGES = {
  'need-email': 'Type your email in the box above, then press Forgot password.',
  'bad-email': "That doesn't look like an email address.",
  wait: 'Too many tries. Wait a few minutes, then try again.',
  offline: 'The email could not be sent. Check your connection and try again.',
  failed: 'The email could not be sent. Please try again.',
};

const answer = (state, email) => ({ state, message: state === 'sent' ? sentMessage(email) : MESSAGES[state] });

export async function requestPasswordReset(email, send) {
  const address = String(email == null ? '' : email).trim();
  if (!address) return answer('need-email');
  if (!EMAIL_SHAPE.test(address)) return answer('bad-email');
  try {
    await send(address);
    return answer('sent', address);
  } catch (error) {
    const code = error && error.code;
    // No such account: say what a sent one says.
    if (code === 'auth/user-not-found') return answer('sent', address);
    if (code === 'auth/invalid-email' || code === 'auth/missing-email') return answer('bad-email');
    if (code === 'auth/too-many-requests') return answer('wait');
    if (code === 'auth/network-request-failed') return answer('offline');
    return answer('failed');
  }
}
