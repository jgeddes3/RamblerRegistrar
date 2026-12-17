// seat-alert.test.js — reading a tapped seat alert, and the one-at-a-time
// store SeatAlertBanner draws from.
import {
  seatAlertFromResponse, seatAlertLabel, sentLabel, claimResponse, releaseResponse,
  getSeatAlert, setSeatAlert, clearSeatAlert, subscribeSeatAlert, __resetSeatAlertForTests,
} from '../seat-alert';

// The shape expo-notifications hands a response listener, with the payload
// backend/watch-poller.js sends.
const response = (over = {}) => ({
  actionIdentifier: 'expo.modules.notifications.actions.DEFAULT',
  notification: {
    date: 1797430440, // seconds, as iOS reports it
    request: {
      identifier: 'abc-123',
      content: {
        title: 'Seat opened: COMP 271',
        body: 'COMP 271 Sec 002 (MoWeFr 10:25AM) is now Open',
        data: { classNumber: '4821', termCode: '1272' },
        ...over,
      },
    },
  },
});

beforeEach(() => __resetSeatAlertForTests());

describe('seatAlertFromResponse', () => {
  test('reads the class, term, text and time from a seat alert', () => {
    expect(seatAlertFromResponse(response())).toEqual({
      id: 'abc-123',
      classNumber: '4821',
      termCode: '1272',
      courseCode: '',
      sectionNumber: '',
      title: 'Seat opened: COMP 271',
      body: 'COMP 271 Sec 002 (MoWeFr 10:25AM) is now Open',
      sentAt: 1797430440000,
      action: 'expo.modules.notifications.actions.DEFAULT',
      kind: '',
    });
  });

  test('a notification without a class and term is not a seat alert', () => {
    expect(seatAlertFromResponse(response({ data: {} }))).toBeNull();
    expect(seatAlertFromResponse(response({ data: { classNumber: '4821' } }))).toBeNull();
    expect(seatAlertFromResponse(response({ data: { classNumber: {}, termCode: '1272' } }))).toBeNull();
    expect(seatAlertFromResponse(response({ data: null }))).toBeNull();
    expect(seatAlertFromResponse(null)).toBeNull();
    expect(seatAlertFromResponse({})).toBeNull();
  });

  test('numbers are accepted and kept as strings', () => {
    const alert = seatAlertFromResponse(response({ data: { classNumber: 4821, termCode: 1272 } }));
    expect(alert.classNumber).toBe('4821');
    expect(alert.termCode).toBe('1272');
  });

  test('reads data that arrives as a JSON string (Android, app killed)', () => {
    const alert = seatAlertFromResponse(
      response({ data: undefined, dataString: '{"classNumber":"4821","termCode":"1272"}' }));
    expect(alert.classNumber).toBe('4821');
    expect(seatAlertFromResponse(response({ data: undefined, dataString: 'not json' }))).toBeNull();
  });

  test('a millisecond date (Android) is left alone; a missing one is null', () => {
    const ms = response();
    ms.notification.date = 1797430440000;
    expect(seatAlertFromResponse(ms).sentAt).toBe(1797430440000);
    const none = response();
    delete none.notification.date;
    expect(seatAlertFromResponse(none).sentAt).toBeNull();
  });

  test('reads the course and section the newer backend sends, and names the section', () => {
    const data = { classNumber: '4821', termCode: '1272', courseCode: 'COMP 271', sectionNumber: '002' };
    const alert = seatAlertFromResponse(response({ data }));
    expect(alert).toMatchObject({ courseCode: 'COMP 271', sectionNumber: '002' });
    expect(seatAlertLabel(alert)).toBe('COMP 271 Sec 002');
    expect(seatAlertLabel({ ...alert, sectionNumber: '' })).toBe('COMP 271');
    // An alert from a backend that doesn't send them yet.
    expect(seatAlertLabel(seatAlertFromResponse(response()))).toBe('that section');
  });

  test('a button press carries which button', () => {
    const pressed = { ...response(), actionIdentifier: 'stop-watching' };
    expect(seatAlertFromResponse(pressed).action).toBe('stop-watching');
  });

  test('a missing title falls back to plain words', () => {
    expect(seatAlertFromResponse(response({ title: undefined })).title).toBe('A seat opened');
  });
});

describe('sentLabel', () => {
  const now = new Date(2026, 11, 15, 16, 0);
  test('today, yesterday and older', () => {
    expect(sentLabel(new Date(2026, 11, 15, 14, 14).getTime(), now)).toBe('Sent 2:14 PM today');
    expect(sentLabel(new Date(2026, 11, 14, 9, 5).getTime(), now)).toBe('Sent yesterday, 9:05 AM');
    expect(sentLabel(new Date(2026, 11, 3, 9, 5).getTime(), now)).toBe('Sent Dec 3');
  });
  test('no time, no label', () => {
    expect(sentLabel(null, now)).toBe('');
    expect(sentLabel(NaN, now)).toBe('');
  });
});

describe('the current alert', () => {
  test('set, replace and clear notify listeners', () => {
    const seen = [];
    const stop = subscribeSeatAlert(() => seen.push(getSeatAlert()));
    const a = seatAlertFromResponse(response());
    setSeatAlert(a);
    clearSeatAlert();
    clearSeatAlert(); // nothing to clear: no second notice
    stop();
    setSeatAlert(a);
    expect(seen).toEqual([a, null]);
  });

  test('a response counts once; the same notification with another button counts again', () => {
    const tap = seatAlertFromResponse(response());
    expect(claimResponse(tap)).toBe(true);
    expect(claimResponse(tap)).toBe(false);
    expect(claimResponse({ ...tap, action: 'stop-watching' })).toBe(true);
  });

  test('a claim handed back lets the same button be tried again', () => {
    const press = { ...seatAlertFromResponse(response()), action: 'stop-watching' };
    expect(claimResponse(press)).toBe(true);
    releaseResponse(press);
    expect(claimResponse(press)).toBe(true);
    expect(claimResponse(press)).toBe(false);
  });

  test("one of the app's own notices is named, and a seat alert is not", () => {
    expect(seatAlertFromResponse(response()).kind).toBe('');
    const notice = response({ data: { classNumber: '4821', termCode: '1272', kind: 'stopped' } });
    expect(seatAlertFromResponse(notice).kind).toBe('stopped');
  });
});
