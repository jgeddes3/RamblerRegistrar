import {
  registrationDayPhase, seatText, classLine, registrationDaySummary,
  SHOW_FROM_HOURS, KEEP_AFTER_HOURS,
} from '../registration-day';

const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
const OPENS = at(2027, 4, 14, 16, 0); // Wed Apr 14, 2027 at 4:00 PM

// A class as registration-plan.classesToRegister lists it, with seats added.
const cls = (code, classNumber, total, cap = 30, over = {}) => ({
  code, title: '', section: '001', classNumber, risk: null,
  enrollmentTotal: total, enrollmentCap: cap, status: 'Open', ...over,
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
    expect(seatText(cls('A 1', '1', 27))).toBe('3 seats');
    expect(seatText(cls('A 1', '1', 29))).toBe('1 seat');
    expect(seatText(cls('A 1', '1', 30))).toBe('Full');
    expect(seatText(cls('A 1', '1', 34))).toBe('Full'); // over-enrolled is still full
  });

  it('falls back to what LOCUS says when there are no counts', () => {
    expect(seatText(cls('A 1', '1', 0, 0))).toBe('Open');
    expect(seatText(cls('A 1', '1', 0, 0, { status: 'Closed' }))).toBe('Closed');
    expect(seatText(cls('A 1', '1', 5, 30, { status: 'Wait List' }))).toBe('Wait list');
    expect(seatText(cls('A 1', '1', 0, 0, { status: '' }))).toBe('');
    expect(seatText({ code: 'A 1' })).toBe(''); // seats never read
    expect(seatText(null)).toBe('');
  });
});

describe('classLine', () => {
  it('gives the class number LOCUS asks for, then the seats', () => {
    expect(classLine(cls('COMP 271', '4127', 27))).toBe('COMP 271 #4127: 3 seats');
    expect(classLine(cls('COMP 271', '4127', 30))).toBe('COMP 271 #4127: Full');
  });

  it('leaves out what is not known', () => {
    expect(classLine({ code: 'COMP 271', classNumber: '4127' })).toBe('COMP 271 #4127');
    expect(classLine({ code: 'COMP 271', classNumber: '' })).toBe('COMP 271'); // from the plan: no section yet
  });
});

describe('registrationDaySummary', () => {
  // Already in the order to register (registration-plan.js decides it).
  const classes = [
    cls('COMP 271', '4127', 27, 30, { risk: 'full' }),
    cls('PHIL 181', '5310', 12, 30, { risk: 'tight' }),
    cls('HIST 101', '2203', 5),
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
      lines: ['COMP 271 #4127: 3 seats', 'PHIL 181 #5310: 18 seats', 'HIST 101 #2203: 25 seats'],
      firstCode: 'COMP 271',
    });
  });

  it('keeps the order it is given', () => {
    const s = registrationDaySummary({
      opensAt: OPENS, classes: [classes[2], classes[0]], now: at(2027, 4, 14, 12),
    });
    expect(s.firstCode).toBe('HIST 101');
    expect(s.lines).toEqual(['HIST 101 #2203: 25 seats', 'COMP 271 #4127: 3 seats']);
  });

  it('lists watched sections that are not on the schedule after the classes', () => {
    const s = registrationDaySummary({
      opensAt: OPENS, termLabel: 'Fall 2027', classes: [classes[0]],
      watching: [cls('MATH 162', '6001', 30, 30, { status: 'Closed' })],
      seatsAsOf: at(2027, 4, 14, 9, 30), now: at(2027, 4, 14, 9, 31),
    });
    expect(s.lines).toEqual(['COMP 271 #4127: 3 seats', 'Watching MATH 162 #6001: Full']);
    expect(s.body).toBe('Register COMP 271 first. COMP 271: 3 seats. Seats as of 9:30 AM.');
  });

  it('once it has opened, says so', () => {
    const s = registrationDaySummary({ opensAt: OPENS, termLabel: 'Fall 2027', classes, now: at(2027, 4, 14, 16, 5) });
    expect(s.phase).toBe('open');
    expect(s.title).toBe('Fall 2027 registration is open for you');
    expect(s.body).toBe('Register COMP 271 first. COMP 271: 3 seats, PHIL 181: 18 seats, HIST 101: 25 seats.');
  });

  it('a long schedule names the first four and counts the rest', () => {
    const many = ['A 1', 'B 2', 'C 3', 'D 4', 'E 5', 'F 6'].map((code) => ({ code, classNumber: '' }));
    const s = registrationDaySummary({ opensAt: OPENS, classes: many, now: at(2027, 4, 14, 12) });
    expect(s.title).toBe('Registration opens at 4:00 PM');
    expect(s.body).toBe('Register A 1 first. A 1, B 2, C 3, D 4, and 2 more.');
    expect(s.lines).toHaveLength(6);
  });

  it('says nothing about seats when none were read', () => {
    const noSeats = classes.map(({ enrollmentCap, enrollmentTotal, status, ...rest }) => rest);
    const s = registrationDaySummary({ opensAt: OPENS, classes: noSeats, seatsAsOf: null, now: at(2027, 4, 14, 12) });
    expect(s.body).toBe('Register COMP 271 first. COMP 271, PHIL 181, HIST 101.');
    expect(s.lines[0]).toBe('COMP 271 #4127');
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
    expect(registrationDaySummary({ opensAt: OPENS, classes, now: at(2027, 4, 14, 20), ahead: true })).toBeNull();
  });

  it('is null when it is too early, over, or there is no window', () => {
    expect(registrationDaySummary({ opensAt: OPENS, classes, now: at(2027, 4, 1) })).toBeNull();
    expect(registrationDaySummary({ opensAt: OPENS, classes, now: at(2027, 4, 14, 20) })).toBeNull();
    expect(registrationDaySummary({ opensAt: null, classes })).toBeNull();
    expect(registrationDaySummary()).toBeNull();
  });
});
