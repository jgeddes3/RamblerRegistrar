import {
  buildSeatWatchSnapshot, sameSeatWatchSnapshot, seatWatchDisplay, whenText, SEAT_WATCH_VERSION,
} from '../seat-watch';
import { loadSeatWatch } from '../seat-watch-loader';

const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
const NOW = at(2027, 4, 14, 10, 5);

const section = (subject, catalog_number, class_number, total, over = {}) => ({
  subject, catalog_number, class_number, section_number: '001', status: 'Closed',
  enrollment_cap: 30, enrollment_total: total, enrollment_read_at: at(2027, 4, 14, 10, 0).toISOString(), ...over,
});
const SECTIONS = [
  section('PHIL', '181', '5310', 30),
  section('COMP', '271', '4127', 27, { status: 'Open' }),
  section('MATH', '162', '6001', 30, { status: 'Wait List', section_number: '002' }),
];

describe('buildSeatWatchSnapshot', () => {
  it('lists each watched section with what LOCUS last said, open ones first', () => {
    const snap = buildSeatWatchSnapshot({ sections: SECTIONS, now: NOW });
    expect(snap.v).toBe(SEAT_WATCH_VERSION);
    expect(snap.generatedAt).toBe(NOW.toISOString());
    expect(snap.rows).toEqual([
      { code: 'COMP 271', section: '001', classNumber: '4127', state: 'open', seatsLeft: 3, readAt: at(2027, 4, 14, 10, 0).toISOString() },
      { code: 'MATH 162', section: '002', classNumber: '6001', state: 'waitlist', seatsLeft: 0, readAt: at(2027, 4, 14, 10, 0).toISOString() },
      { code: 'PHIL 181', section: '001', classNumber: '5310', state: 'full', seatsLeft: 0, readAt: at(2027, 4, 14, 10, 0).toISOString() },
    ]);
  });

  it('reads the state from the counts first, then from what LOCUS calls it', () => {
    const state = (over) => buildSeatWatchSnapshot({ sections: [section('A', '1', '1', 0, over)] }).rows[0].state;
    expect(state({ enrollment_total: 30, status: 'Open' })).toBe('full'); // Open but no seat left
    expect(state({ enrollment_total: 10, status: 'Closed' })).toBe('full'); // seats, but LOCUS closed it
    expect(state({ enrollment_cap: 0, status: 'Open' })).toBe('open');
    expect(state({ enrollment_cap: 0, status: 'Closed' })).toBe('full');
    expect(state({ enrollment_cap: 0, status: '' })).toBe('unknown');
  });

  it('carries no account id, and is empty for no sections', () => {
    expect(JSON.stringify(buildSeatWatchSnapshot({ sections: SECTIONS, now: NOW }))).not.toMatch(/uid|user/i);
    expect(buildSeatWatchSnapshot({ now: NOW }).rows).toEqual([]);
  });

  it('two snapshots differing only in when they were made are the same', () => {
    const a = buildSeatWatchSnapshot({ sections: SECTIONS, now: NOW });
    const b = buildSeatWatchSnapshot({ sections: SECTIONS, now: at(2027, 4, 14, 11, 0) });
    expect(sameSeatWatchSnapshot(a, b)).toBe(true);
    const c = buildSeatWatchSnapshot({ sections: [SECTIONS[0]], now: NOW });
    expect(sameSeatWatchSnapshot(a, c)).toBe(false);
    expect(sameSeatWatchSnapshot(null, null)).toBe(true);
    expect(sameSeatWatchSnapshot(a, null)).toBe(false);
  });
});

describe('seatWatchDisplay', () => {
  it('counts the seats, says when LOCUS was read, and lists every class', () => {
    const d = seatWatchDisplay(buildSeatWatchSnapshot({ sections: SECTIONS, now: NOW }), NOW);
    expect(d).toEqual({
      kind: 'list',
      headline: '1 of 3 has a seat',
      asOf: 'LOCUS read 10:00 AM',
      rows: [
        { title: 'COMP 271-001', seats: '3 seats open', state: 'open' },
        { title: 'MATH 162-002', seats: 'Wait list', state: 'waitlist' },
        { title: 'PHIL 181-001', seats: 'Full', state: 'full' },
      ],
    });
  });

  it('words the count for none, one class, and several', () => {
    const head = (sections) => seatWatchDisplay(buildSeatWatchSnapshot({ sections, now: NOW }), NOW).headline;
    expect(head([SECTIONS[0], SECTIONS[2]])).toBe('No seats yet');
    expect(head([SECTIONS[1]])).toBe('A seat is open');
    expect(head([SECTIONS[1], section('HIST', '101', '9', 29, { status: 'Open' }), SECTIONS[0]])).toBe('2 of 3 have a seat');
    const one = seatWatchDisplay(buildSeatWatchSnapshot({ sections: [section('HIST', '101', '9', 29, { status: 'Open' })], now: NOW }), NOW);
    expect(one.rows[0].seats).toBe('1 seat open');
  });

  it('falls back to when the list was checked if the rows carry no reading time', () => {
    const noTimes = SECTIONS.map((s) => ({ ...s, enrollment_read_at: null }));
    const d = seatWatchDisplay(buildSeatWatchSnapshot({ sections: noTimes, now: at(2027, 4, 13, 16, 10) }), NOW);
    expect(d.asOf).toBe('Checked yesterday 4:10 PM');
  });

  it('with nothing to list, says why and what to do', () => {
    expect(seatWatchDisplay(null, NOW).detail).toBe('Open the app and sign in to see the classes you are watching.');
    expect(seatWatchDisplay('unreadable', NOW).detail).toBe('Open the app to refresh your watched classes.');
    expect(seatWatchDisplay({ v: 9, rows: [] }, NOW).detail).toBe('Open the app to refresh your watched classes.');
    expect(seatWatchDisplay(buildSeatWatchSnapshot({ sections: [], now: NOW }), NOW)).toEqual({
      kind: 'message', title: 'No classes watched',
      detail: 'In the app, tap the bell on a full section to watch it for a seat.',
    });
  });

  it('times read as today, yesterday, or a date', () => {
    expect(whenText(at(2027, 4, 14, 0, 5), NOW)).toBe('12:05 AM');
    expect(whenText(at(2027, 4, 13, 16, 10), NOW)).toBe('yesterday 4:10 PM');
    expect(whenText(at(2027, 4, 9, 12, 0), NOW)).toBe('Apr 9, 12:00 PM');
  });
});

describe('loadSeatWatch', () => {
  const api = () => ({
    fetchWatches: jest.fn(async () => [
      { class_number: '4127', term_code: '1276' }, { class_number: '5310', term_code: '1276' },
      { class_number: '7001', term_code: '1272' }, { class_number: '8001', term_code: '' },
    ]),
    getSectionsByClassNumbers: jest.fn(async (term, numbers) =>
      numbers.map((n) => section('SUBJ', n, n, 30, { term_code: term }))),
  });

  it('reads each watched section under its own term', async () => {
    const a = api();
    const got = await loadSeatWatch({ uid: 'u1', api: a, fallbackTermCode: '1276', now: NOW });
    expect(got.state).toBe('ok');
    expect(a.fetchWatches).toHaveBeenCalledWith('u1');
    expect(a.getSectionsByClassNumbers).toHaveBeenCalledWith('1276', ['4127', '5310', '8001']); // 8001 had no term
    expect(a.getSectionsByClassNumbers).toHaveBeenCalledWith('1272', ['7001']);
    expect(got.snapshot.rows.map((r) => r.classNumber).sort()).toEqual(['4127', '5310', '7001', '8001']);
  });

  it('nothing watched is ok, with no rows', async () => {
    const a = api();
    a.fetchWatches.mockResolvedValue([]);
    const got = await loadSeatWatch({ uid: 'u1', api: a, now: NOW });
    expect(got).toEqual({ state: 'ok', snapshot: { v: 1, generatedAt: NOW.toISOString(), rows: [] } });
    expect(a.getSectionsByClassNumbers).not.toHaveBeenCalled();
  });

  it('watches whose sections cannot be read is a failure, not an empty list', async () => {
    const a = api();
    a.getSectionsByClassNumbers.mockResolvedValue([]);
    expect(await loadSeatWatch({ uid: 'u1', api: a, fallbackTermCode: '1276', now: NOW })).toEqual({ state: 'failed' });
    const b = api();
    b.fetchWatches.mockRejectedValue(new Error('offline'));
    expect(await loadSeatWatch({ uid: 'u1', api: b, now: NOW })).toEqual({ state: 'failed' });
    expect(await loadSeatWatch({ uid: null, api: api(), now: NOW })).toEqual({ state: 'failed' });
  });
});
