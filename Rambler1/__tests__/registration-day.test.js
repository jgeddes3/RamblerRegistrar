import {
  registrationDayPhase, registrationOrder, seatText, classLine, registrationDaySummary,
  SHOW_FROM_HOURS, KEEP_AFTER_HOURS,
} from '../registration-day';

const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
const OPENS = at(2027, 4, 14, 16, 0); // Wed Apr 14, 2027 at 4:00 PM

const cls = (code, level, total, cap = 30, over = {}) => ({
  code, risk: level ? { level } : null, enrollmentTotal: total, enrollmentCap: cap, status: 'Open', ...over,
});

describe('registrationDayPhase', () => {
  it('shows from a day before until a few hours after the window opens', () => {
    expect(registrationDayPhase(OPENS, at(2027, 4, 13, 15, 59))).toBe('early');
    expect(registrationDayPhase(OPENS, at(2027, 4, 13, 16, 0))).toBe('soon');
    expect(registrationDayPhase(OPENS, at(2027, 4, 14, 15, 59))).toBe('soon');
    expect(registrationDayPhase(OPENS, at(2027, 4, 14, 16, 0))).toBe('open');
    expect(registrationDayPhase(OPENS, at(2027, 4, 14, 19, 0))).toBe('open');
    expect(registrationDayPhase(OPENS, at(2027, 4, 14, 19, 1))).toBe('over');
    expect(SHOW_FROM_HOURS).toBe(24);
    expect(KEEP_AFTER_HOURS).toBe(3);
  });

  it('is none without a real date', () => {
    expect(registrationDayPhase(null)).toBe('none');
    expect(registrationDayPhase(new Date('nope'))).toBe('none');
  });
});

describe('seatText', () => {
  it('says how many seats are left', () => {
    expect(seatText(cls('A 1', null, 27))).toBe('3 seats');
    expect(seatText(cls('A 1', null, 29))).toBe('1 seat');
    expect(seatText(cls('A 1', null, 30))).toBe('Full');
    expect(seatText(cls('A 1', null, 34))).toBe('Full'); // over-enrolled is still full
  });

  it('falls back to what LOCUS says when there are no counts', () => {
    expect(seatText(cls('A 1', null, 0, 0))).toBe('Open');
    expect(seatText(cls('A 1', null, 0, 0, { status: 'Closed' }))).toBe('Closed');
    expect(seatText(cls('A 1', null, 5, 30, { status: 'Wait List' }))).toBe('Wait list');
    expect(seatText(cls('A 1', null, 0, 0, { status: '' }))).toBe('');
    expect(seatText(null)).toBe('');
  });
});

describe('registrationOrder', () => {
  it('puts the classes most likely to be gone first', () => {
    const order = registrationOrder([
      cls('OPEN 100', 'open', 5),
      cls('TIGHT 200', 'tight', 20),
      cls('NONE 300', null, 28),
      cls('FULL 400', 'full', 10),
    ]).map((c) => c.code);
    expect(order).toEqual(['FULL 400', 'TIGHT 200', 'NONE 300', 'OPEN 100']);
  });

  it('inside one risk level, fewest seats left first, unknown counts last', () => {
    const order = registrationOrder([
      cls('B 2', 'full', 10),
      cls('A 1', 'full', 28),
      cls('C 3', 'full', 0, 0),
      cls('D 4', 'full', 28),
    ]).map((c) => c.code);
    expect(order).toEqual(['A 1', 'D 4', 'B 2', 'C 3']);
  });

  it('does not change the list it was given', () => {
    const input = [cls('Z 9', 'open', 1), cls('A 1', 'full', 1)];
    registrationOrder(input);
    expect(input.map((c) => c.code)).toEqual(['Z 9', 'A 1']);
    expect(registrationOrder(null)).toEqual([]);
  });
});

describe('classLine', () => {
  it('pairs the class with its seats, or stands alone when nothing is known', () => {
    expect(classLine(cls('COMP 271', 'full', 27))).toBe('COMP 271: 3 seats');
    expect(classLine(cls('COMP 271', 'full', 30))).toBe('COMP 271: Full');
    expect(classLine({ code: 'COMP 271' })).toBe('COMP 271');
  });
});

describe('registrationDaySummary', () => {
  const classes = [
    cls('HIST 101', 'open', 5),
    cls('COMP 271', 'full', 27),
    cls('PHIL 181', 'tight', 12),
  ];

  it('the day before: when it opens and what to register first', () => {
    const s = registrationDaySummary({
      opensAt: OPENS, termLabel: 'Fall 2027', classes, seatsAsOf: at(2027, 4, 14, 9, 30), now: at(2027, 4, 14, 9, 31),
    });
    expect(s).toEqual({
      phase: 'soon',
      opensAtMs: OPENS.getTime(),
      title: 'Fall 2027 registration opens at 4:00 PM',
      titleWhenOpen: 'Fall 2027 registration is open for you',
      body: 'Register COMP 271 first. COMP 271: 3 seats, PHIL 181: 18 seats, HIST 101: 25 seats. Seats as of 9:30 AM.',
      lines: ['COMP 271: 3 seats', 'PHIL 181: 18 seats', 'HIST 101: 25 seats'],
      firstCode: 'COMP 271',
    });
  });

  it('once it has opened, says so', () => {
    const s = registrationDaySummary({ opensAt: OPENS, termLabel: 'Fall 2027', classes, now: at(2027, 4, 14, 16, 5) });
    expect(s.phase).toBe('open');
    expect(s.title).toBe('Fall 2027 registration is open for you');
    expect(s.body).toBe('Register COMP 271 first. COMP 271: 3 seats, PHIL 181: 18 seats, HIST 101: 25 seats.');
  });

  it('a long schedule names the first four and counts the rest', () => {
    const many = ['A 1', 'B 2', 'C 3', 'D 4', 'E 5', 'F 6'].map((code) => ({ code }));
    const s = registrationDaySummary({ opensAt: OPENS, classes: many, now: at(2027, 4, 14, 12) });
    expect(s.title).toBe('Registration opens at 4:00 PM');
    expect(s.body).toBe('Register A 1 first. A 1, B 2, C 3, D 4, and 2 more.');
    expect(s.lines).toHaveLength(6);
  });

  it('with nothing on the schedule, says what to do', () => {
    const s = registrationDaySummary({ opensAt: OPENS, termLabel: 'Fall 2027', classes: [], now: at(2027, 4, 14, 12) });
    expect(s.body).toBe('Add classes to your schedule in the app to see them here.');
    expect(s.firstCode).toBeNull();
    expect(s.lines).toEqual([]);
  });

  it('can be prepared ahead of the last day, to hand to an alarm', () => {
    const now = at(2027, 4, 1);
    expect(registrationDaySummary({ opensAt: OPENS, termLabel: 'Fall 2027', classes, now })).toBeNull();
    const s = registrationDaySummary({ opensAt: OPENS, termLabel: 'Fall 2027', classes, now, ahead: true });
    expect(s.phase).toBe('soon');
    expect(s.title).toBe('Fall 2027 registration opens at 4:00 PM');
    // Still nothing once it is over.
    expect(registrationDaySummary({ opensAt: OPENS, classes, now: at(2027, 4, 14, 20), ahead: true })).toBeNull();
  });

  it('is null when it is too early, over, or there is no window', () => {
    expect(registrationDaySummary({ opensAt: OPENS, classes, now: at(2027, 4, 1) })).toBeNull();
    expect(registrationDaySummary({ opensAt: OPENS, classes, now: at(2027, 4, 14, 20) })).toBeNull();
    expect(registrationDaySummary({ opensAt: null, classes })).toBeNull();
    expect(registrationDaySummary()).toBeNull();
  });
});
