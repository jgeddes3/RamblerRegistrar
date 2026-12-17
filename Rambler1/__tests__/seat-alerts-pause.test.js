// seat-alerts-pause.test.js — pausing seat alerts, the address the Quick
// Settings tile opens the app with, and what the tile is told to show.
import { Platform } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

let mockModule = null;
const mockRequire = jest.fn(() => mockModule);
jest.mock('expo', () => ({ requireOptionalNativeModule: (...a) => mockRequire(...a) }));

import {
  SEAT_ALERTS_PAUSED_KEY, parseSeatAlertsLink, getSeatAlertsPause, hydrateSeatAlertsPause,
  setSeatAlertsPaused, syncSeatAlertsTile, seatAlertsTileSupported, __resetSeatAlertsPauseForTests,
} from '../seat-alerts-pause';

const api = () => ({
  saveUserProfile: jest.fn(async () => ({ success: true })),
  registerAndSaveToken: jest.fn(async () => 'ExponentPushToken[abc]'),
});

const realOS = Platform.OS;
beforeEach(async () => {
  Platform.OS = 'android';
  mockModule = { setSeatAlertsTile: jest.fn(async () => true) };
  mockRequire.mockClear();
  __resetSeatAlertsPauseForTests();
  await AsyncStorage.clear();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  Platform.OS = realOS;
  console.log.mockRestore();
});

describe('the address the tile opens the app with', () => {
  it('says whether to pause or resume', () => {
    expect(parseSeatAlertsLink('ramblerregistrar://seat-alerts?pause=1')).toEqual({ pause: true });
    expect(parseSeatAlertsLink('ramblerregistrar://seat-alerts?pause=0')).toEqual({ pause: false });
    expect(parseSeatAlertsLink('RamblerRegistrar://Seat-Alerts/?pause=1')).toEqual({ pause: true });
  });

  it('with nothing asked, it just opens the app', () => {
    expect(parseSeatAlertsLink('ramblerregistrar://seat-alerts')).toEqual({ pause: null });
    expect(parseSeatAlertsLink('ramblerregistrar://seat-alerts?pause=maybe')).toEqual({ pause: null });
  });

  it('is null for anything that is not ours', () => {
    expect(parseSeatAlertsLink('ramblerregistrar://day-map?weekday=2')).toBeNull();
    expect(parseSeatAlertsLink('https://example.com/seat-alerts?pause=1')).toBeNull();
    expect(parseSeatAlertsLink(null)).toBeNull();
    expect(parseSeatAlertsLink('not a url')).toBeNull();
  });
});

describe('pausing', () => {
  it('takes the phone off the account, then remembers the choice', async () => {
    const a = api();
    expect(await setSeatAlertsPaused({ uid: 'u1', paused: true, api: a, storage: AsyncStorage })).toBe('paused');
    expect(a.saveUserProfile).toHaveBeenCalledWith('u1', { expoPushToken: null });
    expect(JSON.parse(await AsyncStorage.getItem(SEAT_ALERTS_PAUSED_KEY))).toEqual({ uid: 'u1', paused: true });
    expect(getSeatAlertsPause()).toEqual({ uid: 'u1', paused: true });
    expect(a.registerAndSaveToken).not.toHaveBeenCalled();
  });

  it('if the account could not be changed, alerts are still on and nothing is remembered', async () => {
    const a = api();
    a.saveUserProfile.mockResolvedValue(null);
    expect(await setSeatAlertsPaused({ uid: 'u1', paused: true, api: a, storage: AsyncStorage })).toBe('failed');
    expect(await AsyncStorage.getItem(SEAT_ALERTS_PAUSED_KEY)).toBeNull();
    expect(getSeatAlertsPause().paused).toBe(false);
  });
});

describe('resuming', () => {
  it('forgets the pause and registers the phone again', async () => {
    const a = api();
    await setSeatAlertsPaused({ uid: 'u1', paused: true, api: a, storage: AsyncStorage });
    expect(await setSeatAlertsPaused({ uid: 'u1', paused: false, api: a, storage: AsyncStorage })).toBe('resumed');
    expect(a.registerAndSaveToken).toHaveBeenCalledWith('u1');
    expect(await AsyncStorage.getItem(SEAT_ALERTS_PAUSED_KEY)).toBeNull();
    expect(getSeatAlertsPause()).toEqual({ uid: 'u1', paused: false });
  });

  it('says so when the phone could not be registered', async () => {
    const a = api();
    a.registerAndSaveToken.mockResolvedValue(null);
    expect(await setSeatAlertsPaused({ uid: 'u1', paused: false, api: a, storage: AsyncStorage })).toBe('no-token');
    expect(getSeatAlertsPause().paused).toBe(false); // no longer paused, just not reachable
  });

  it('a thrown error is reported as failed, never thrown', async () => {
    const a = api();
    a.registerAndSaveToken.mockRejectedValue(new Error('boom'));
    expect(await setSeatAlertsPaused({ uid: 'u1', paused: false, api: a, storage: AsyncStorage })).toBe('failed');
    expect(await setSeatAlertsPaused({ uid: null, paused: true, api: a, storage: AsyncStorage })).toBe('failed');
  });
});

describe('the saved choice', () => {
  it('is read back for the account it belongs to', async () => {
    await AsyncStorage.setItem(SEAT_ALERTS_PAUSED_KEY, JSON.stringify({ uid: 'u1', paused: true }));
    expect(await hydrateSeatAlertsPause(AsyncStorage, 'u1')).toBe(true);
    expect(getSeatAlertsPause()).toEqual({ uid: 'u1', paused: true });
  });

  it("another account's pause on the same phone is not this one's", async () => {
    await AsyncStorage.setItem(SEAT_ALERTS_PAUSED_KEY, JSON.stringify({ uid: 'someone-else', paused: true }));
    expect(await hydrateSeatAlertsPause(AsyncStorage, 'u1')).toBe(false);
    expect(getSeatAlertsPause()).toEqual({ uid: 'u1', paused: false });
  });

  it('unreadable data, a failed read, or nobody signed in counts as not paused', async () => {
    await AsyncStorage.setItem(SEAT_ALERTS_PAUSED_KEY, '{not json');
    expect(await hydrateSeatAlertsPause(AsyncStorage, 'u1')).toBe(false);
    expect(await hydrateSeatAlertsPause({ getItem: async () => { throw new Error('disk'); } }, 'u1')).toBe(false);
    expect(await hydrateSeatAlertsPause(AsyncStorage, null)).toBe(false);
    expect(getSeatAlertsPause()).toEqual({ uid: null, paused: false });
  });
});

describe('the Quick Settings tile', () => {
  it('is told who is signed in, whether alerts are paused, and how many classes are watched', async () => {
    expect(await syncSeatAlertsTile({ signedIn: true, paused: false, watching: 3 })).toBe(true);
    expect(mockModule.setSeatAlertsTile).toHaveBeenCalledWith(true, false, 3);
    await syncSeatAlertsTile({ signedIn: false, paused: false, watching: undefined });
    expect(mockModule.setSeatAlertsTile).toHaveBeenLastCalledWith(false, false, 0);
  });

  it('a native failure is reported, never thrown', async () => {
    mockModule.setSeatAlertsTile.mockRejectedValueOnce(new Error('boom'));
    expect(await syncSeatAlertsTile({ signedIn: true, paused: true, watching: 1 })).toBe(false);
  });

  it('iOS, web, or a build without the module: no tile, and nothing is called', async () => {
    for (const os of ['ios', 'web']) {
      __resetSeatAlertsPauseForTests();
      Platform.OS = os;
      expect(seatAlertsTileSupported()).toBe(false);
      expect(await syncSeatAlertsTile({ signedIn: true, paused: false, watching: 1 })).toBe(false);
    }
    expect(mockRequire).not.toHaveBeenCalled();
    __resetSeatAlertsPauseForTests();
    Platform.OS = 'android';
    mockModule = null;
    expect(seatAlertsTileSupported()).toBe(false);
  });
});
