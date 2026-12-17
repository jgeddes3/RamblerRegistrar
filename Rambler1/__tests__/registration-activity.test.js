// registration-activity.test.js — whether, and when, the registration
// countdown goes on the Lock Screen, and asking the native side for it.
import { Platform } from 'react-native';
import { countdownPlan, START_BEFORE_MS, SCHEDULE_WITHIN_MS, MAX_ROWS } from '../registration-activity';

let mockModule = null;
jest.mock('expo', () => ({ requireOptionalNativeModule: () => mockModule }));
import { syncRegistrationCountdown, __resetWidgetBridgeForTests } from '../widget-bridge';

const OPENS = new Date(2027, 3, 14, 10, 0); // Wed Apr 14 2027, 10:00 AM
const cls = (n, code, section) => ({ code, title: '', section, classNumber: String(n), risk: null });
const SNAP = (over = {}) => ({
  v: 1, generatedAt: '2027-03-01T15:00:00.000Z', term: { code: '1276', label: 'Fall 2027' },
  opensAt: OPENS.toISOString(), source: 'yours',
  classes: [cls(4821, 'COMP 271', '002'), cls(4822, 'COMP 271', '02L'), cls(2718, 'MATH 162', '001'),
    cls(3301, 'PHIL 130', '004'), cls(3120, 'UCWR 110', '012')],
  ...over,
});
const before = (ms) => new Date(OPENS.getTime() - ms);
const HOUR = 3600 * 1000;

describe('countdownPlan', () => {
  test('in the week before: start it two hours ahead, with the first classes and their numbers', () => {
    const plan = countdownPlan(SNAP(), before(3 * 24 * HOUR));
    expect(plan.action).toBe('start');
    expect(plan.payload).toEqual({
      termLabel: 'Fall 2027',
      opensAtMs: OPENS.getTime(),
      startAtMs: OPENS.getTime() - START_BEFORE_MS,
      isEstimate: false,
      rows: [
        { classNumber: '4821', label: 'COMP 271 · 002' },
        { classNumber: '4822', label: 'COMP 271 · 02L' },
        { classNumber: '2718', label: 'MATH 162 · 001' },
        { classNumber: '3301', label: 'PHIL 130 · 004' },
      ],
      alertTitle: 'Registration opens at 10:00 AM',
      alertBody: 'Your class numbers are on your Lock Screen.',
    });
    expect(plan.payload.rows).toHaveLength(MAX_ROWS);
  });

  test('inside the last two hours it starts now', () => {
    const now = before(45 * 60 * 1000);
    expect(countdownPlan(SNAP(), now).payload.startAtMs).toBe(now.getTime());
  });

  test('already open: leave what is showing alone', () => {
    expect(countdownPlan(SNAP(), OPENS)).toEqual({ action: 'none' });
    expect(countdownPlan(SNAP(), new Date(OPENS.getTime() + HOUR))).toEqual({ action: 'none' });
  });

  test('more than a week out: nothing should be scheduled, so anything that is comes down', () => {
    // A student who moves their time from this week to next month must not
    // get the countdown at the old time.
    expect(countdownPlan(SNAP(), before(SCHEDULE_WITHIN_MS + 1))).toEqual({ action: 'end' });
    expect(countdownPlan(SNAP(), before(SCHEDULE_WITHIN_MS)).action).toBe('start');
  });

  test('nobody signed in, or no time to count down to: take it down', () => {
    expect(countdownPlan(null, before(HOUR))).toEqual({ action: 'end' });
    expect(countdownPlan(SNAP({ opensAt: null }), before(HOUR))).toEqual({ action: 'end' });
    expect(countdownPlan(SNAP({ opensAt: 'next week' }), before(HOUR))).toEqual({ action: 'end' });
  });

  test('an estimated time is flagged; classes without numbers change the alert', () => {
    const plan = countdownPlan(SNAP({
      source: 'estimate', classes: [{ code: 'COMP 271', title: '', section: '', classNumber: '', risk: 'full' }],
    }), before(HOUR));
    expect(plan.payload.isEstimate).toBe(true);
    expect(plan.payload.rows).toEqual([{ classNumber: '', label: 'COMP 271' }]);
    expect(plan.payload.alertBody).toBe('Fall 2027 registration is counting down on your Lock Screen.');
    expect(countdownPlan(SNAP({ classes: [] }), before(HOUR)).payload.rows).toEqual([]);
  });

  test('no dashes in what the alert says', () => {
    const { alertTitle, alertBody } = countdownPlan(SNAP(), before(HOUR)).payload;
    expect(alertTitle + alertBody).not.toMatch(/[–—]/);
  });
});

describe('syncRegistrationCountdown', () => {
  const realOS = Platform.OS;
  const makeModule = (word = 'scheduled') => ({
    startRegistrationCountdown: jest.fn(async () => word),
    endRegistrationCountdown: jest.fn(async () => true),
  });
  beforeEach(() => {
    Platform.OS = 'ios';
    mockModule = makeModule();
    __resetWidgetBridgeForTests();
    jest.spyOn(console, 'log').mockImplementation(() => {});
  });
  afterEach(() => {
    Platform.OS = realOS;
    console.log.mockRestore();
  });

  test('asks the native side with the plan, and passes its answer back', async () => {
    expect(await syncRegistrationCountdown(SNAP(), before(3 * 24 * HOUR))).toBe('scheduled');
    const sent = JSON.parse(mockModule.startRegistrationCountdown.mock.calls[0][0]);
    expect(sent).toMatchObject({ termLabel: 'Fall 2027', opensAtMs: OPENS.getTime() });
    for (const word of ['started', 'unchanged', 'later', 'disabled', 'failed']) {
      mockModule.startRegistrationCountdown.mockResolvedValue(word);
      expect(await syncRegistrationCountdown(SNAP(), before(HOUR))).toBe(word);
    }
  });

  test('too far out: nothing is started, and anything scheduled is taken down once', async () => {
    expect(await syncRegistrationCountdown(SNAP(), before(30 * 24 * HOUR))).toBe('ended');
    expect(await syncRegistrationCountdown(SNAP(), before(30 * 24 * HOUR))).toBe('ended');
    expect(mockModule.startRegistrationCountdown).not.toHaveBeenCalled();
    expect(mockModule.endRegistrationCountdown).toHaveBeenCalledTimes(1);
  });

  test('already open: the native side is not called', async () => {
    expect(await syncRegistrationCountdown(SNAP(), new Date(OPENS.getTime() + HOUR))).toBe('none');
    expect(mockModule.startRegistrationCountdown).not.toHaveBeenCalled();
    expect(mockModule.endRegistrationCountdown).not.toHaveBeenCalled();
  });

  test('signed out: taken down once, not on every sync; a later start clears that', async () => {
    expect(await syncRegistrationCountdown(null)).toBe('ended');
    expect(await syncRegistrationCountdown(null)).toBe('ended');
    expect(mockModule.endRegistrationCountdown).toHaveBeenCalledTimes(1);
    await syncRegistrationCountdown(SNAP(), before(HOUR));
    await syncRegistrationCountdown(null);
    expect(mockModule.endRegistrationCountdown).toHaveBeenCalledTimes(2);
  });

  test('no module, or a build from before the countdown existed: unsupported', async () => {
    __resetWidgetBridgeForTests();
    mockModule = { writeSnapshot: jest.fn() }; // an older native build
    expect(await syncRegistrationCountdown(SNAP(), before(HOUR))).toBe('unsupported');
    __resetWidgetBridgeForTests();
    mockModule = null;
    expect(await syncRegistrationCountdown(SNAP(), before(HOUR))).toBe('unsupported');
    __resetWidgetBridgeForTests();
    Platform.OS = 'android';
    mockModule = makeModule();
    expect(await syncRegistrationCountdown(SNAP(), before(HOUR))).toBe('unsupported');
  });

  test('a native call that throws, or answers with something odd, is "failed"', async () => {
    mockModule.startRegistrationCountdown.mockRejectedValue(new Error('boom'));
    expect(await syncRegistrationCountdown(SNAP(), before(HOUR))).toBe('failed');
    mockModule.startRegistrationCountdown.mockResolvedValue(undefined);
    expect(await syncRegistrationCountdown(SNAP(), before(HOUR))).toBe('failed');
  });
});
