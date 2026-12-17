// startup.test.js — nothing the app waits for at launch can hold it for good.
import fs from 'fs';
import path from 'path';
import {
  within, runStartup, startupProgress, errorDetail, stepFinished,
  STARTUP_STEPS, STARTUP_LIMITS_MS, SHOW_PROGRESS_AFTER_MS, LAUNCH_SCREEN_LIMIT_MS,
} from '../startup';

const ROOT = path.join(__dirname, '..');
const never = () => new Promise(() => {});

describe('within: a time limit on one piece of work', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('work that finishes in time is done, with its value', async () => {
    await expect(within(async () => 'user', 1000)).resolves.toEqual({ status: 'done', value: 'user' });
  });

  test('work that rejects, or throws before returning, has failed: it never rejects', async () => {
    const boom = new Error('disk full');
    await expect(within(() => Promise.reject(boom), 1000)).resolves.toEqual({ status: 'failed', error: boom });
    await expect(within(() => { throw boom; }, 1000)).resolves.toEqual({ status: 'failed', error: boom });
  });

  test('work that never finishes is given up on when the limit passes', async () => {
    const waiting = within(never, 8000);
    let result = null;
    waiting.then((r) => { result = r; });
    await jest.advanceTimersByTimeAsync(7999);
    expect(result).toBeNull();
    await jest.advanceTimersByTimeAsync(1);
    expect(result).toEqual({ status: 'slow' });
  });

  test('finishing after the limit changes nothing; finishing before it cancels the timer', async () => {
    let finish;
    const waiting = within(() => new Promise((r) => { finish = r; }), 100);
    await jest.advanceTimersByTimeAsync(100);
    finish('late');
    await expect(waiting).resolves.toEqual({ status: 'slow' });

    await within(async () => 'quick', 100);
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('within: in a browser', () => {
  // A browser's setTimeout and clearTimeout throw "Illegal invocation" unless
  // they are called as plain functions (or on window). Node and the phone do
  // not mind, so this stands in for the browser's rule.
  test('the default timers are called as plain functions, never as methods of another object', async () => {
    const realSet = global.setTimeout;
    const realClear = global.clearTimeout;
    const strict = (real) => function strictTimer(...args) {
      if (this !== undefined && this !== globalThis) throw new TypeError('Illegal invocation');
      return real(...args);
    };
    global.setTimeout = strict(realSet);
    global.clearTimeout = strict(realClear);
    try {
      await expect(within(async () => 'user', 1000)).resolves.toEqual({ status: 'done', value: 'user' });
      const results = await runStartup({ signIn: async () => 'u', openCatalog: async () => 'c' });
      expect(results.signIn.status).toBe('done');
      expect(results.catalog.status).toBe('done');
    } finally {
      global.setTimeout = realSet;
      global.clearTimeout = realClear;
    }
  });
});

describe('runStartup: sign in, then open the catalog', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  test('an ordinary launch: each step is announced as it starts and ends, in order', async () => {
    const steps = [];
    const order = [];
    const results = await runStartup({
      signIn: async () => { order.push('signIn'); return { uid: 'u1' }; },
      afterSignIn: () => { order.push('term'); },
      openCatalog: async () => { order.push('catalog'); },
      onStep: (key, status) => steps.push(`${key}:${status}`),
    });
    expect(order).toEqual(['signIn', 'term', 'catalog']);
    expect(steps).toEqual(['signIn:running', 'signIn:done', 'catalog:running', 'catalog:done']);
    expect(results.signIn).toEqual({ status: 'done', value: { uid: 'u1' } });
  });

  test('sign-in that never answers and a catalog that never opens: the app still gets through', async () => {
    const steps = [];
    const openCatalog = jest.fn(never);
    let finished = false;
    runStartup({ signIn: never, openCatalog, onStep: (k, s) => steps.push(`${k}:${s}`) }).then(() => { finished = true; });

    await jest.advanceTimersByTimeAsync(STARTUP_LIMITS_MS.signIn - 1);
    expect(openCatalog).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(steps).toEqual(['signIn:running', 'signIn:slow', 'catalog:running']);
    expect(openCatalog).toHaveBeenCalledTimes(1); // the catalog is tried even so

    await jest.advanceTimersByTimeAsync(STARTUP_LIMITS_MS.catalog);
    expect(finished).toBe(true);
    expect(steps[steps.length - 1]).toBe('catalog:slow');
  });

  test('a catalog that fails to open is reported, not thrown', async () => {
    const error = new Error('no such table');
    const results = await runStartup({ signIn: async () => null, openCatalog: () => Promise.reject(error) });
    expect(results.catalog).toEqual({ status: 'failed', error });
  });

  test('the term lookup throwing, or rejecting later, cannot stop the catalog opening', async () => {
    const openCatalog = jest.fn(async () => {});
    await runStartup({ signIn: async () => null, afterSignIn: () => { throw new Error('boom'); }, openCatalog });
    await runStartup({ signIn: async () => null, afterSignIn: () => Promise.reject(new Error('later')), openCatalog });
    expect(openCatalog).toHaveBeenCalledTimes(2);
  });

  test('whatever happens, startup is over within the limits added together', () => {
    const worst = STARTUP_LIMITS_MS.signIn + STARTUP_LIMITS_MS.catalog;
    expect(worst).toBeLessThanOrEqual(20000);
    expect(STARTUP_LIMITS_MS.fonts).toBeLessThan(worst); // fonts load alongside, not after
    expect(SHOW_PROGRESS_AFTER_MS).toBeLessThan(1000); // the bar appears within a second
    expect(LAUNCH_SCREEN_LIMIT_MS).toBeGreaterThan(SHOW_PROGRESS_AFTER_MS);
  });
});

describe('startupProgress: what the loading screen says', () => {
  test('names the first step still to finish, and fills by steps finished', () => {
    expect(startupProgress({})).toEqual({ fraction: 0, label: 'Signing in', ready: false });
    expect(startupProgress({ signIn: 'running' })).toMatchObject({ fraction: 0, label: 'Signing in' });
    expect(startupProgress({ signIn: 'done', fonts: 'done' })).toMatchObject({ label: 'Opening the course catalog', ready: false });
    expect(startupProgress({ signIn: 'done', fonts: 'done' }).fraction).toBeCloseTo(2 / 3);
    expect(startupProgress({ signIn: 'done', catalog: 'done' })).toMatchObject({ label: 'Loading the typeface', ready: false });
  });

  test('done, failed and given-up-on all count as finished: the app opens', () => {
    expect(['done', 'failed', 'slow'].every(stepFinished)).toBe(true);
    expect(stepFinished('running')).toBe(false);
    expect(startupProgress({ signIn: 'slow', catalog: 'failed', fonts: 'done' })).toMatchObject({ fraction: 1, ready: true });
    expect(STARTUP_STEPS.map((s) => s.key).sort()).toEqual(Object.keys(STARTUP_LIMITS_MS).sort());
  });

  test('the words are plain: no dashes, no ellipses', () => {
    for (const { label } of STARTUP_STEPS) expect(label).not.toMatch(/[—–…]|\.\.\./);
  });
});

describe('errorDetail', () => {
  test('the first line of the message, kept short', () => {
    expect(errorDetail(new Error('Cannot find native module\n  at foo'))).toBe('Cannot find native module');
    expect(errorDetail('plain text')).toBe('plain text');
    expect(errorDetail(null)).toBe('');
    expect(errorDetail(new Error('x'.repeat(500))).length).toBe(240);
  });
});

describe('how the app is wired to it', () => {
  const app = fs.readFileSync(path.join(ROOT, 'App.js'), 'utf8');
  const entry = fs.readFileSync(path.join(ROOT, 'index.js'), 'utf8');

  test('the app never draws nothing while it starts', () => {
    // The old gate returned null until fonts and the database were ready,
    // which left the launch screen up for as long as either took.
    expect(app).not.toMatch(/return null;\s*}\s*return \(\s*<AppProvider>/);
    expect(app).toContain('return <StartupScreen statuses={statuses} />;');
    expect(app).toContain('runStartup({');
  });

  test('a font that fails or never loads does not hold the app', () => {
    expect(app).toContain('const [fontsLoaded, fontError] = useFonts(');
    expect(app).toMatch(/if \(fontError\) \{ setStep\('fonts', 'failed'\)/);
    expect(app).toMatch(/setTimeout\(\(\) => setStep\('fonts', 'slow'\), STARTUP_LIMITS_MS\.fonts\)/);
  });

  test('the app is drawn inside the error screen, and each background part is fenced off', () => {
    expect(app).toMatch(/<AppErrorBoundary>\s*<AppProvider>/);
    for (const gate of ['PushTokenGate', 'SeatAlertGate', 'DeviceScheduleGate', 'CalendarSyncGate',
      'RegistrationWidgetGate', 'RegistrationDayGate', 'SeatWatchWidgetGate']) {
      expect(app).toMatch(new RegExp(`<QuietBoundary name="[^"]+"><${gate} /></QuietBoundary>`));
    }
  });

  test('what runs as the app loads cannot stop it loading', () => {
    for (const call of ['setupNotificationHandler()', 'setupSeatAlertCategory()', 'initWalkTimes(AsyncStorage)',
      'hydrateTestTools(AsyncStorage)', 'startAppShortcuts()']) {
      expect(app).toContain(`() => ${call});`);
    }
    // Nothing is called bare at the top of the file any more.
    expect(app).not.toMatch(/^(setup|init|hydrate|start)\w+\(/m);
  });

  test('the entry point loads Expo and the app inside a try and takes the launch screen down regardless', () => {
    expect(entry).toMatch(/try \{\s*registerRootComponent = require\('expo'\)\.registerRootComponent;\s*require\('\.\/seat-alert-task'\);\s*Root = require\('\.\/App'\)\.default;\s*\} catch \(e\) \{/);
    expect(entry).toContain('Root = failureRoot(errorDetail(e));');
    // With Expo broken, the failure screen is registered the plain way.
    expect(entry).toContain("else AppRegistry.registerComponent('main', () => Root);");
    expect(entry).toContain('setTimeout(hideLaunchScreen, LAUNCH_SCREEN_LIMIT_MS);');
    // Outside the try, the entry point imports only React Native and two
    // files that import nothing of Expo's or the app's as they load.
    const staticImports = (source) => [...source.matchAll(/^import .* from '([^']+)';$/gm)].map((m) => m[1]).sort();
    expect(staticImports(entry)).toEqual(['./components/StartupFailure', './startup', 'react-native']);
    expect(staticImports(fs.readFileSync(path.join(ROOT, 'components', 'StartupFailure.js'), 'utf8'))).toEqual(['react', 'react-native']);
    expect(staticImports(fs.readFileSync(path.join(ROOT, 'startup.js'), 'utf8'))).toEqual([]);
  });

  test('every permission text a bundled library checks at launch is present (TestFlight build 10)', () => {
    // expo-calendar checks for the reminders text as the app starts, even in
    // an app that never touches reminders. With "remindersPermission": false
    // the text is left out, the check fails, no Expo library is registered,
    // and the app never gets past its launch screen. The text must stay.
    const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')).expo;
    const calendar = config.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-calendar')[1];
    for (const key of ['calendarPermission', 'remindersPermission']) {
      expect(typeof calendar[key]).toBe('string');
      expect(calendar[key].length).toBeGreaterThan(10);
    }
    const picker = config.plugins.find((p) => Array.isArray(p) && p[0] === 'expo-image-picker')[1];
    for (const key of ['cameraPermission', 'photosPermission']) expect(typeof picker[key]).toBe('string');
  });
});
