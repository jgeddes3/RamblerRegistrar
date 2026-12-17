import {
  registrationWeekStart,
  upcomingRegistrationTerm,
  guessWindow,
  resolveWindow,
  windowSlot,
  formatWindow,
  windowDayOptions,
  WINDOW_TIME_OPTIONS,
  windowNotes,
} from '../registration-window';

// Local-time date helper: every date in this module is device-local, the same
// way a student reads "Tuesday 10:00 a.m." off LOCUS.
const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
const ymd = (date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

describe('registrationWeekStart', () => {
  it('returns the published Monday for the terms Loyola has posted', () => {
    expect(registrationWeekStart('1266')).toEqual({ date: '2026-04-13', published: true });
    expect(registrationWeekStart('1272')).toEqual({ date: '2026-11-09', published: true });
  });

  it('estimates an unposted Fall term as the second Monday of April', () => {
    expect(registrationWeekStart('1276')).toEqual({ date: '2027-04-12', published: false });
  });

  it('estimates an unposted Spring term as the second Monday of the November before', () => {
    expect(registrationWeekStart('1282')).toEqual({ date: '2027-11-08', published: false });
  });

  it('the estimate rule reproduces both published dates', () => {
    // Guards the rule itself: if it stops matching what Loyola posted, the
    // estimates for unposted terms are no longer trustworthy.
    expect(registrationWeekStart('1266', { ignorePublished: true }).date).toBe('2026-04-13');
    expect(registrationWeekStart('1272', { ignorePublished: true }).date).toBe('2026-11-09');
  });

  it('returns null for a code that is not a Fall or Spring term', () => {
    expect(registrationWeekStart('1264')).toBeNull();
    expect(registrationWeekStart('')).toBeNull();
    expect(registrationWeekStart(null)).toBeNull();
  });
});

describe('upcomingRegistrationTerm', () => {
  it('in December points at next Fall (Spring registration already happened)', () => {
    expect(upcomingRegistrationTerm(at(2026, 12, 17))).toBe('1276');
  });

  it('in March points at this Fall', () => {
    expect(upcomingRegistrationTerm(at(2027, 3, 1))).toBe('1276');
  });

  it('stays on the term through its registration week', () => {
    expect(upcomingRegistrationTerm(at(2026, 11, 13, 13))).toBe('1272');
  });

  it('moves on once the registration week is over', () => {
    expect(upcomingRegistrationTerm(at(2026, 11, 14, 9))).toBe('1276');
    expect(upcomingRegistrationTerm(at(2027, 4, 17, 9))).toBe('1282');
  });
});

describe('guessWindow from class year', () => {
  const guess = (classYear, extra = {}) => guessWindow({ termCode: '1276', classYear, ...extra });

  it('puts each class year on its published day, in the last slot of that day', () => {
    expect(ymd(guess('Senior').opensAt)).toBe('2027-04-12');
    expect(ymd(guess('Junior').opensAt)).toBe('2027-04-13');
    expect(ymd(guess('Sophomore').opensAt)).toBe('2027-04-14');
    expect(ymd(guess('Freshman').opensAt)).toBe('2027-04-15');
    expect(guess('Junior').opensAt.getHours()).toBe(16);
    expect(guess('junior').basis).toBe('classYear');
  });

  it('gives Honors students the first slot of their class day', () => {
    expect(guess('Senior', { isHonors: true }).opensAt.getHours()).toBe(11);
    expect(guess('Sophomore', { isHonors: true }).opensAt.getHours()).toBe(9);
    expect(ymd(guess('Sophomore', { isHonors: true }).opensAt)).toBe('2027-04-14');
  });

  it('puts a first-semester freshman on Friday for Spring registration', () => {
    const g = guessWindow({ termCode: '1272', classYear: 'Freshman' });
    expect(ymd(g.opensAt)).toBe('2026-11-13');
  });

  it('puts a student-athlete on the Friday before registration week', () => {
    const g = guess('Sophomore', { isAthlete: true });
    expect(ymd(g.opensAt)).toBe('2027-04-09');
    expect(g.basis).toBe('athlete');
    // No class year needed: the athlete slot does not depend on it.
    expect(ymd(guess('', { isAthlete: true }).opensAt)).toBe('2027-04-09');
  });

  it('returns null without a class year or earned hours', () => {
    expect(guess('')).toBeNull();
    expect(guess(null)).toBeNull();
    expect(guess('Graduate')).toBeNull();
  });

  it('says whether the registration week itself is published or estimated', () => {
    expect(guess('Junior').weekPublished).toBe(false);
    expect(guessWindow({ termCode: '1272', classYear: 'Junior' }).weekPublished).toBe(true);
  });
});

describe('guessWindow from earned hours', () => {
  const guess = (earnedHours, extra = {}) => guessWindow({ termCode: '1266', earnedHours, ...extra });
  const slot = (g) => `${ymd(g.opensAt)} ${g.opensAt.getHours()}:00`;

  it('uses the published hour tiers', () => {
    expect(slot(guess(120))).toBe('2026-04-13 12:00'); // 114+
    expect(slot(guess(90))).toBe('2026-04-13 16:00'); // 90+
    expect(slot(guess(89))).toBe('2026-04-14 10:00'); // 86+
    expect(slot(guess(60))).toBe('2026-04-14 16:00'); // 60+
    expect(slot(guess(45))).toBe('2026-04-15 13:00'); // 43+
    expect(slot(guess(15))).toBe('2026-04-16 14:00'); // 14+
    expect(slot(guess(1))).toBe('2026-04-16 16:00'); // 1+
    expect(guess(45).basis).toBe('earnedHours');
  });

  it('earned hours win over class year', () => {
    const g = guessWindow({ termCode: '1266', classYear: 'Freshman', earnedHours: 62 });
    expect(slot(g)).toBe('2026-04-14 16:00');
  });

  it('puts Honors at the front of the bracket their hours fall in', () => {
    expect(slot(guess(95, { isHonors: true }))).toBe('2026-04-13 11:00');
    expect(slot(guess(61, { isHonors: true }))).toBe('2026-04-14 9:00');
    expect(slot(guess(10, { isHonors: true }))).toBe('2026-04-16 9:00');
  });

  it('zero hours: Friday in Spring registration, last Thursday slot in Fall', () => {
    expect(slot(guessWindow({ termCode: '1272', earnedHours: 0 }))).toBe('2026-11-13 14:00');
    expect(slot(guess(0))).toBe('2026-04-16 16:00');
  });
});

describe('resolveWindow', () => {
  const base = { termCode: '1276', classYear: 'Junior' };

  it('uses the time the student entered for this term', () => {
    const saved = { termCode: '1276', opensAt: at(2027, 4, 13, 10).toISOString() };
    const w = resolveWindow({ ...base, saved });
    expect(w.source).toBe('yours');
    expect(w.opensAt.getTime()).toBe(at(2027, 4, 13, 10).getTime());
  });

  it('ignores a time saved for a different term and falls back to the estimate', () => {
    const saved = { termCode: '1272', opensAt: at(2026, 11, 10, 10).toISOString() };
    const w = resolveWindow({ ...base, saved });
    expect(w.source).toBe('estimate');
    expect(ymd(w.opensAt)).toBe('2027-04-13');
  });

  it('ignores a saved time that is not a date', () => {
    const w = resolveWindow({ ...base, saved: { termCode: '1276', opensAt: 'soon' } });
    expect(w.source).toBe('estimate');
  });

  it('is null when there is nothing to go on', () => {
    expect(resolveWindow({ termCode: '1276', classYear: '' })).toBeNull();
  });

  it('carries the term and whether the window has opened yet', () => {
    const w = resolveWindow({ ...base, now: at(2027, 4, 1) });
    expect(w.termCode).toBe('1276');
    expect(w.hasOpened).toBe(false);
    expect(resolveWindow({ ...base, now: at(2027, 4, 13, 16, 1) }).hasOpened).toBe(true);
  });
});

describe('windowSlot', () => {
  it('measures a window as day and hour from the registration Monday', () => {
    expect(windowSlot(at(2027, 4, 13, 16), '1276')).toEqual({ day: 1, hour: 16 });
    expect(windowSlot(at(2027, 4, 12, 11, 30), '1276')).toEqual({ day: 0, hour: 11.5 });
  });

  it('handles a window before the published week (athletes, special access)', () => {
    expect(windowSlot(at(2027, 4, 9, 9), '1276')).toEqual({ day: -3, hour: 9 });
  });

  it('is null for a bad date or term', () => {
    expect(windowSlot(new Date('nope'), '1276')).toBeNull();
    expect(windowSlot(at(2027, 4, 13), 'x')).toBeNull();
  });
});

describe('formatWindow', () => {
  it('reads as weekday, date and time', () => {
    expect(formatWindow(at(2027, 4, 13, 16))).toBe('Tue, Apr 13 at 4:00 PM');
    expect(formatWindow(at(2026, 11, 9, 11, 30))).toBe('Mon, Nov 9 at 11:30 AM');
    expect(formatWindow(at(2027, 4, 12, 12))).toBe('Mon, Apr 12 at 12:00 PM');
  });

  it('is empty for a bad date', () => {
    expect(formatWindow(null)).toBe('');
  });
});

describe('picker options', () => {
  it('offers the Friday before and the five days of registration week', () => {
    expect(windowDayOptions('1276').map((o) => o.label)).toEqual([
      'Fri, Apr 9', 'Mon, Apr 12', 'Tue, Apr 13', 'Wed, Apr 14', 'Thu, Apr 15', 'Fri, Apr 16',
    ]);
    expect(windowDayOptions('nope')).toEqual([]);
  });

  it('offers half-hour times from 8:00 AM to 5:00 PM', () => {
    expect(WINDOW_TIME_OPTIONS[0]).toEqual({ hour: 8, minute: 0, label: '8:00 AM' });
    expect(WINDOW_TIME_OPTIONS[WINDOW_TIME_OPTIONS.length - 1]).toEqual({ hour: 17, minute: 0, label: '5:00 PM' });
    expect(WINDOW_TIME_OPTIONS.map((o) => o.label)).toContain('12:30 PM');
    expect(WINDOW_TIME_OPTIONS).toHaveLength(19);
  });
});

describe('windowNotes', () => {
  it('says an entered time is the student\'s own', () => {
    const w = resolveWindow({
      termCode: '1276', classYear: 'Junior',
      saved: { termCode: '1276', opensAt: at(2027, 4, 13, 10).toISOString() },
    });
    expect(windowNotes(w)).toEqual(['The time you entered for Fall 2027 registration.']);
  });

  it('says where an estimate comes from, and that an unposted week is assumed', () => {
    const w = resolveWindow({ termCode: '1276', classYear: 'Junior' });
    expect(windowNotes(w)).toEqual([
      'An estimate from your class year: the last slot of the day your class registers.',
      'Loyola has not posted Fall 2027 dates yet, so the week is assumed from past years.',
    ]);
  });

  it('drops the unposted-week line once Loyola has posted the term', () => {
    const w = resolveWindow({ termCode: '1272', classYear: 'Junior' });
    expect(windowNotes(w)).toHaveLength(1);
  });

  it('is empty without a window', () => {
    expect(windowNotes(null)).toEqual([]);
  });
});
