import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInAnonymously,
  linkWithCredential,
  EmailAuthProvider,
  signOut as firebaseSignOut,
  onAuthStateChanged,
  updateProfile,
  reauthenticateWithCredential,
  deleteUser,
  sendPasswordResetEmail,
} from 'firebase/auth';
import { auth } from './firebaseConfig';

export const signUp = async (email, password, displayName) => {
  const credential = await createUserWithEmailAndPassword(auth, email, password);
  if (displayName) {
    await updateProfile(credential.user, { displayName });
  }
  return credential.user;
};

export const signIn = async (email, password) => {
  const credential = await signInWithEmailAndPassword(auth, email, password);
  return credential.user;
};

// Ask Firebase to email a link for choosing a new password. Firebase sends
// it and hosts the page it opens; the app never sees the new password.
// Throws the Firebase error (auth/invalid-email, auth/too-many-requests,
// auth/network-request-failed, and on some projects auth/user-not-found):
// password-reset.js turns those into what the login page says.
export const sendPasswordReset = async (email) => {
  await sendPasswordResetEmail(auth, String(email || '').trim());
};

export const signOut = async () => {
  await firebaseSignOut(auth);
  // Re-establish anonymous auth so Firestore catalog reads (which require any
  // auth) keep working while the user is signed out. The resulting anonymous
  // user fires onAuthStateChanged with isAnonymous:true, which AppContext
  // treats as logged out. Never throw — sign-out itself already succeeded.
  try {
    await signInFreshAnonymous();
  } catch (error) {
    console.log('Anonymous re-sign-in after sign-out skipped:', error.message);
  }
};

const signedInAccount = () => {
  const user = auth.currentUser;
  if (!user || user.isAnonymous || !user.email) {
    throw Object.assign(new Error('No signed-in account'), { code: 'auth/no-current-user' });
  }
  return user;
};

// Confirm the password of the signed-in account. Firebase refuses to delete
// an account that hasn't signed in recently (auth/requires-recent-login);
// this counts as a fresh sign-in. Throws the Firebase error (e.g.
// auth/invalid-credential) when the password is wrong.
export const reauthenticate = async (password) => {
  const user = signedInAccount();
  await reauthenticateWithCredential(user, EmailAuthProvider.credential(user.email, password));
};

// Delete the signed-in account's login, after its data is gone
// (firestore-data deleteAllUserData). Then sign in anonymously, as signOut
// does, so catalog reads keep working on the logged-out screens.
export const deleteCurrentAccount = async () => {
  await deleteUser(signedInAccount());
  try {
    await signInFreshAnonymous();
  } catch (error) {
    console.log('Anonymous sign-in after account deletion skipped:', error.message);
  }
};

export const getCurrentUser = () => {
  return auth.currentUser;
};

export const onAuthChange = (callback) => {
  return onAuthStateChanged(auth, callback);
};

// Helper to get the ID token for backend API calls
export const getIdToken = async () => {
  const user = auth.currentUser;
  if (!user) return null;
  return await user.getIdToken();
};

// Wait for Firebase to finish restoring any persisted session (fires once).
const waitForAuthReady = () =>
  new Promise((resolve) => {
    const unsubscribe = onAuthStateChanged(
      auth,
      (user) => {
        unsubscribe();
        resolve(user);
      },
      () => {
        unsubscribe();
        resolve(null);
      }
    );
  });

// Anonymous sessions created in this launch. AppContext checks a restored
// session that looks anonymous with the server (it may be a stale copy of a
// real account, B11); one created here a moment ago is what it looks like,
// and that check is a round trip the first launch and every sign-out waited on.
// `minting` covers the moment between the SDK telling its listeners about the
// new user and signInAnonymously returning it to us: no session existed when
// the sign-in started, so an anonymous user seen meanwhile is the new one.
const freshAnonymous = new Set();
let minting = 0;
export const isFreshAnonymous = (user) =>
  !!user && user.isAnonymous === true && (minting > 0 || freshAnonymous.has(user.uid));

// Only call with no session at all: signInAnonymously hands back an existing
// anonymous user as it is.
const signInFreshAnonymous = async () => {
  minting += 1;
  try {
    const credential = await signInAnonymously(auth);
    if (credential.user) freshAnonymous.add(credential.user.uid);
    return credential.user;
  } finally {
    minting -= 1;
  }
};

// Sign in anonymously at app launch so Firestore catalog reads are permitted
// (security rules require any auth, anonymous counts). Waits for persisted
// session restore first so we never mint a duplicate anonymous account over a
// real one. Never throws — offline launch must not crash the app.
export const ensureAnonymousSignIn = async () => {
  try {
    const existing = auth.currentUser || (await waitForAuthReady());
    if (existing) return existing;
    return await signInFreshAnonymous();
  } catch (error) {
    console.log('Anonymous sign-in skipped:', error.message);
    return null;
  }
};

// Upgrade the current anonymous session into a real email/password account,
// preserving the uid (and any Firestore data already written under it).
// Falls back to a plain createUserWithEmailAndPassword if there is no
// anonymous user to upgrade. Throws Firebase auth errors (auth/email-already-in-use,
// auth/credential-already-in-use, auth/invalid-email, auth/weak-password) so
// callers can show the same error messages as before.
export const upgradeAnonymousAccount = async (email, password, displayName) => {
  const current = auth.currentUser;
  let user;
  const linked = !!(current && current.isAnonymous);
  if (linked) {
    const emailCredential = EmailAuthProvider.credential(email, password);
    const result = await linkWithCredential(current, emailCredential);
    user = result.user;
    freshAnonymous.delete(user.uid);
  } else {
    const credential = await createUserWithEmailAndPassword(auth, email, password);
    user = credential.user;
  }
  if (displayName) {
    await updateProfile(user, { displayName });
  }
  // A server reload so the persisted session snapshot records
  // isAnonymous:false. If the pre-link ANONYMOUS snapshot survived in
  // storage, the next cold start would restore a user that still looks
  // anonymous and AppContext would treat it as logged out ("I signed up but
  // it didn't keep me signed in", B11). linkWithCredential already reloads
  // and re-persists the user itself (firebase/auth: _forOperation ->
  // _updateTokensIfNecessary(response, reload)), so this is a second pass,
  // and sign-up no longer waits for it: it runs behind the app. AppContext
  // repeats the check on a cold start if it never lands.
  if (linked) {
    Promise.resolve()
      .then(() => user.reload())
      .catch((e) => console.log('Post-link reload skipped:', e.message));
  }
  return user;
};
