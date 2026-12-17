// startup.js — what the app waits for before its first screen, and for how long.
//
// Three things happen before the first screen: the typeface loads, the
// anonymous or saved sign-in settles, and the local course catalog opens.
// None of them is required: the app runs on system fonts, signs in again
// later (AppContext), and reads the catalog from the server without its local
// copy. So none of them may hold the app back for good. Each gets a time
// limit, and when it is up the app opens without waiting any longer. The
// work itself is not cancelled: it finishes behind the app.
//
// Zero react: App.js runs this and components/StartupScreen.js shows it.

// In the order the loading screen names them.
export const STARTUP_STEPS = [
  { key: 'signIn', label: 'Signing in' },
  { key: 'catalog', label: 'Opening the course catalog' },
  { key: 'fonts', label: 'Loading the typeface' },
];

export const STARTUP_LIMITS_MS = { signIn: 10000, catalog: 8000, fonts: 6000 };

// The launch screen's bar and words appear only if startup takes longer than
// this, so an ordinary launch looks the way it always has.
export const SHOW_PROGRESS_AFTER_MS = 700;
// From here the loading screen adds that it is taking longer than usual.
export const SLOW_AFTER_MS = 5000;
// If nothing of ours has been drawn by now, the launch screen comes down
// anyway (index.js): whatever is underneath is more use than a logo.
export const LAUNCH_SCREEN_LIMIT_MS = 15000;

/**
 * Wait for `work()` for at most `ms`. Never rejects.
 * -> { status: 'done', value } | { status: 'failed', error } | { status: 'slow' }
 * 'slow' means the limit passed; the work carries on by itself.
 */
// The default timers are called as plain functions. A browser's setTimeout
// throws "Illegal invocation" when it is called as a method of another object
// (timers.setTimeout(...) with the raw function stored on it), which left the
// web app on "Signing in" for good.
const OWN_TIMERS = {
  setTimeout: (fn, ms) => setTimeout(fn, ms),
  clearTimeout: (id) => clearTimeout(id),
};

export function within(work, ms, timers = OWN_TIMERS) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      timers.clearTimeout(timer);
      resolve(result);
    };
    const timer = timers.setTimeout(() => finish({ status: 'slow' }), ms);
    let promise;
    try {
      promise = Promise.resolve(work());
    } catch (error) {
      finish({ status: 'failed', error });
      return;
    }
    promise.then(
      (value) => finish({ status: 'done', value }),
      (error) => finish({ status: 'failed', error }),
    );
  });
}

/**
 * Sign in, then open the catalog, telling `onStep(key, status)` as each one
 * starts ('running') and ends ('done' | 'failed' | 'slow'). Never rejects,
 * and always finishes within the two limits added together.
 *
 * `afterSignIn` (settling which term has sections) is started and not waited
 * for; a throw from it is swallowed.
 */
export async function runStartup({
  signIn, openCatalog, afterSignIn = () => {}, onStep = () => {}, limits = STARTUP_LIMITS_MS, timers,
}) {
  const results = {};
  onStep('signIn', 'running');
  results.signIn = await within(signIn, limits.signIn, timers);
  onStep('signIn', results.signIn.status);

  try {
    const pending = afterSignIn();
    if (pending && typeof pending.catch === 'function') pending.catch(() => {});
  } catch (e) {
    // Not needed to open the app.
  }

  onStep('catalog', 'running');
  results.catalog = await within(openCatalog, limits.catalog, timers);
  onStep('catalog', results.catalog.status);
  return results;
}

const FINISHED = new Set(['done', 'failed', 'slow']);
export const stepFinished = (status) => FINISHED.has(status);

/**
 * What the loading screen shows for these step statuses ({ key: status }).
 * -> { fraction (0..1), label, ready }
 * The label is the first step still to finish, in STARTUP_STEPS order.
 */
export function startupProgress(statuses = {}) {
  const finished = STARTUP_STEPS.filter((s) => stepFinished(statuses[s.key]));
  const next = STARTUP_STEPS.find((s) => !stepFinished(statuses[s.key]));
  return {
    fraction: finished.length / STARTUP_STEPS.length,
    label: next ? next.label : 'Opening the app',
    ready: !next,
  };
}

/** A short, one-line account of an error for the failure screen. */
export function errorDetail(error) {
  const text = error && (error.message || String(error));
  if (!text) return '';
  const line = String(text).split('\n')[0].trim();
  return line.length > 240 ? `${line.slice(0, 237)}...` : line;
}
