// auth.test.js — creating the account does not wait on work it doesn't need,
// and an anonymous session made in this launch is known to be one.

jest.mock('../firebaseConfig', () => ({ auth: { currentUser: null } }));
jest.mock('firebase/auth', () => ({
  createUserWithEmailAndPassword: jest.fn(),
  signInWithEmailAndPassword: jest.fn(),
  signInAnonymously: jest.fn(),
  linkWithCredential: jest.fn(),
  EmailAuthProvider: { credential: jest.fn((email, password) => ({ email, password })) },
  signOut: jest.fn(async () => {}),
  // No session saved on the phone. Called back later, as the SDK does.
  onAuthStateChanged: jest.fn((_auth, next) => { Promise.resolve().then(() => next(null)); return () => {}; }),
  updateProfile: jest.fn(async () => {}),
  reauthenticateWithCredential: jest.fn(),
  deleteUser: jest.fn(),
}));

import * as fb from 'firebase/auth';
import { auth } from '../firebaseConfig';
import { upgradeAnonymousAccount, ensureAnonymousSignIn, isFreshAnonymous, signOut } from '../auth';

beforeEach(() => {
  auth.currentUser = null;
  fb.linkWithCredential.mockReset();
  fb.signInAnonymously.mockReset();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => console.log.mockRestore());

describe('upgradeAnonymousAccount', () => {
  test('returns once the account is linked: the follow-up reload runs behind it', async () => {
    const user = { uid: 'a1', email: 'sam@example.edu', isAnonymous: false, reload: jest.fn(() => new Promise(() => {})) };
    auth.currentUser = { uid: 'a1', isAnonymous: true };
    fb.linkWithCredential.mockResolvedValue({ user });
    const out = await Promise.race([
      upgradeAnonymousAccount('sam@example.edu', 'hunter22'),
      new Promise((r) => setTimeout(() => r('still waiting on reload'), 50)),
    ]);
    expect(out).toBe(user);
    expect(user.reload).toHaveBeenCalledTimes(1);
  });

  test('a reload that fails does not fail the sign-up', async () => {
    const user = { uid: 'a1', reload: jest.fn(async () => { throw new Error('offline'); }) };
    auth.currentUser = { uid: 'a1', isAnonymous: true };
    fb.linkWithCredential.mockResolvedValue({ user });
    await expect(upgradeAnonymousAccount('sam@example.edu', 'hunter22')).resolves.toBe(user);
    await new Promise((r) => setTimeout(r, 0));
  });

  test('an email already in use still surfaces to the form', async () => {
    auth.currentUser = { uid: 'a1', isAnonymous: true };
    fb.linkWithCredential.mockRejectedValue(Object.assign(new Error('x'), { code: 'auth/email-already-in-use' }));
    await expect(upgradeAnonymousAccount('sam@example.edu', 'hunter22')).rejects.toMatchObject({ code: 'auth/email-already-in-use' });
  });
});

describe('isFreshAnonymous', () => {
  test('a session created by this launch is fresh, already while the sign-in is settling', async () => {
    const minted = { uid: 'new', isAnonymous: true };
    let seenDuring;
    fb.signInAnonymously.mockImplementation(async () => {
      seenDuring = isFreshAnonymous(minted); // when the SDK tells listeners, before the call returns
      return { user: minted };
    });
    expect(await ensureAnonymousSignIn()).toBe(minted);
    expect(seenDuring).toBe(true);
    expect(isFreshAnonymous(minted)).toBe(true);
  });

  test('a session restored from the phone is not', async () => {
    const restored = { uid: 'old', isAnonymous: true };
    auth.currentUser = restored;
    expect(await ensureAnonymousSignIn()).toBe(restored);
    expect(fb.signInAnonymously).not.toHaveBeenCalled();
    expect(isFreshAnonymous(restored)).toBe(false);
    expect(isFreshAnonymous(null)).toBe(false);
  });

  test('the anonymous session made after signing out is fresh too', async () => {
    const minted = { uid: 'after-signout', isAnonymous: true };
    fb.signInAnonymously.mockResolvedValue({ user: minted });
    await signOut();
    expect(isFreshAnonymous(minted)).toBe(true);
  });

  test('once upgraded to a real account it is no longer listed', async () => {
    const minted = { uid: 'up', isAnonymous: true };
    fb.signInAnonymously.mockResolvedValue({ user: minted });
    await ensureAnonymousSignIn();
    auth.currentUser = minted;
    fb.linkWithCredential.mockResolvedValue({ user: { uid: 'up', isAnonymous: false, reload: jest.fn(async () => {}) } });
    await upgradeAnonymousAccount('sam@example.edu', 'hunter22');
    expect(isFreshAnonymous({ uid: 'up', isAnonymous: true })).toBe(false);
  });
});
