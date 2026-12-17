// registration-alarm.test.js — the phone alarm before registration: when it
// may be offered, and the hand-off to Android's clock app.
import { Platform } from 'react-native';

let mockModule = null;
const mockRequire = jest.fn(() => mockModule);
jest.mock('expo', () => ({ requireOptionalNativeModule: (...a) => mockRequire(...a) }));

import {
  registrationAlarm, setClockAlarm, clockAlarmSupported, ALARM_LEAD_MINUTES, __resetRegistrationAlarmForTests,
} from '../registration-alarm';

const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
const OPENS = at(2027, 4, 14, 16, 0); // Wed Apr 14, 2027 at 4:00 PM

const realOS = Platform.OS;
beforeEach(() => {
  Platform.OS = 'android';
  mockModule = { setClockAlarm: jest.fn(async () => true) };
  mockRequire.mockClear();
  __resetRegistrationAlarmForTests();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  Platform.OS = realOS;
  console.log.mockRestore();
});

describe('registrationAlarm', () => {
  it('is ten minutes before the window, labelled with what it is for', () => {
    expect(registrationAlarm({ opensAt: OPENS, termLabel: 'Fall 2027', now: at(2027, 4, 14, 9, 0) })).toEqual({
      at: at(2027, 4, 14, 15, 50),
      hour: 15,
      minute: 50,
      timeText: '3:50 PM',
      label: 'Fall 2027 registration opens at 4:00 PM',
    });
    expect(ALARM_LEAD_MINUTES).toBe(10);
  });

  it('is offered the evening before, when the next 3:50 PM is registration day', () => {
    expect(registrationAlarm({ opensAt: OPENS, now: at(2027, 4, 13, 15, 51) })).not.toBeNull();
    expect(registrationAlarm({ opensAt: OPENS, now: at(2027, 4, 13, 20, 0) }).label).toBe('Registration opens at 4:00 PM');
  });

  it('is not offered earlier: a clock alarm would ring a day too soon', () => {
    expect(registrationAlarm({ opensAt: OPENS, now: at(2027, 4, 13, 15, 50) })).toBeNull(); // exactly 24 hours
    expect(registrationAlarm({ opensAt: OPENS, now: at(2027, 4, 10, 9, 0) })).toBeNull();
  });

  it('is not offered once the alarm time has passed: it would ring tomorrow', () => {
    expect(registrationAlarm({ opensAt: OPENS, now: at(2027, 4, 14, 15, 50) })).toBeNull();
    expect(registrationAlarm({ opensAt: OPENS, now: at(2027, 4, 14, 16, 30) })).toBeNull();
  });

  it('crosses midnight correctly for an early window', () => {
    const early = at(2027, 4, 14, 0, 5);
    const alarm = registrationAlarm({ opensAt: early, now: at(2027, 4, 13, 12, 0) });
    expect(alarm.at).toEqual(at(2027, 4, 13, 23, 55));
    expect([alarm.hour, alarm.minute, alarm.timeText]).toEqual([23, 55, '11:55 PM']);
  });

  it('is null without a window', () => {
    expect(registrationAlarm({ opensAt: null })).toBeNull();
    expect(registrationAlarm({ opensAt: new Date('nope') })).toBeNull();
    expect(registrationAlarm()).toBeNull();
  });
});

describe('setClockAlarm', () => {
  const alarm = registrationAlarm({ opensAt: OPENS, termLabel: 'Fall 2027', now: at(2027, 4, 14, 9, 0) });

  it("asks the phone's clock app for the alarm", async () => {
    expect(await setClockAlarm(alarm)).toBe('set');
    expect(mockModule.setClockAlarm).toHaveBeenCalledWith(15, 50, 'Fall 2027 registration opens at 4:00 PM');
  });

  it('says when nothing on the phone takes alarms', async () => {
    mockModule.setClockAlarm.mockResolvedValue(false);
    expect(await setClockAlarm(alarm)).toBe('no-clock-app');
  });

  it('a native failure, or no alarm to set, is failed and never thrown', async () => {
    mockModule.setClockAlarm.mockRejectedValue(new Error('boom'));
    expect(await setClockAlarm(alarm)).toBe('failed');
    expect(await setClockAlarm(null)).toBe('failed');
  });

  it('iOS, web, or a build without the call: unsupported', async () => {
    for (const os of ['ios', 'web']) {
      __resetRegistrationAlarmForTests();
      Platform.OS = os;
      expect(clockAlarmSupported()).toBe(false);
      expect(await setClockAlarm(alarm)).toBe('unsupported');
    }
    __resetRegistrationAlarmForTests();
    Platform.OS = 'android';
    mockModule = {}; // an older build of the native module
    expect(clockAlarmSupported()).toBe(false);
    __resetRegistrationAlarmForTests();
    mockModule = null;
    expect(clockAlarmSupported()).toBe(false);
  });
});
