// calendar-plan.test.js — the events a schedule puts in the phone's calendar.
import { planCalendarEvents, diffCalendar } from '../calendar-plan';
import { parseLocusDate, sectionDateRange, buildIcs } from '../schedule-utils';

const SPRING = { code: '1272', label: 'Spring 2027' }; // Jan 19 (a Tuesday) to May 8
const NEXT_FALL = { code: '1276', label: 'Fall 2027' }; // not dated yet: the rough guess

const COMP170 = {
  class_number: '3119', subject: 'COMP', catalog_number: '170', section_number: '001',
  title: 'Introduction to Object-Oriented Programming', instructor: 'Ada Lovelace',
  meeting_days: 'TuTh', meeting_time_start: '1:00PM', meeting_time_end: '2:15PM',
  room: 'Dumbach Hall - Room 234', building: 'Dumbach Hall', start_date: '', end_date: '',
};
const MATH131 = {
  class_number: '4021', subject: 'MATH', catalog_number: '131', section_number: '002', title: 'Applied Calculus I',
  meeting_days: 'MoWeFr', meeting_time_start: '9:20AM', meeting_time_end: '10:10AM', room: '', building: 'Cuneo Hall',
};
const ONLINE = { class_number: '5000', subject: 'UCWR', catalog_number: '110', title: 'Writing Responsibly', meeting_days: 'TBA' };

const at = (y, m, d, h = 0, min = 0, s = 0) => new Date(y, m - 1, d, h, min, s);

describe('parseLocusDate', () => {
  test('reads MM/DD/YYYY', () => {
    expect(parseLocusDate('01/19/2027')).toEqual(at(2027, 1, 19));
    expect(parseLocusDate('5/8/2027')).toEqual(at(2027, 5, 8));
  });
  test('reads the first line when LOCUS repeats the date', () => {
    expect(parseLocusDate('05/08/2027\n01/19/2027')).toEqual(at(2027, 5, 8));
  });
  test('TBA, empty, junk and impossible dates are no date', () => {
    for (const v of ['TBA', '', '  ', 'soon', '02/31/2027', '13/01/2027', null, undefined, 20270119]) {
      expect(parseLocusDate(v)).toBeNull();
    }
  });
});

describe('sectionDateRange', () => {
  const term = { start: at(2027, 1, 19), end: at(2027, 5, 8) };
  test('a section with its own dates uses them (an eight-week session)', () => {
    expect(sectionDateRange({ start_date: '03/13/2027', end_date: '05/08/2027' }, term))
      .toEqual({ start: at(2027, 3, 13), end: at(2027, 5, 8) });
  });
  test('a section without both dates uses the term', () => {
    expect(sectionDateRange({ start_date: '', end_date: '' }, term)).toEqual(term);
    expect(sectionDateRange({ start_date: '01/19/2027', end_date: 'TBA' }, term)).toEqual(term);
    expect(sectionDateRange({ start_date: '05/08/2027', end_date: '01/19/2027' }, term)).toEqual(term);
  });
  test('no dates anywhere is null', () => {
    expect(sectionDateRange({}, null)).toBeNull();
    expect(sectionDateRange(null, {})).toBeNull();
  });
});

describe('planCalendarEvents', () => {
  test('one weekly event per class day, starting on that day\'s first meeting of the term', () => {
    const events = planCalendarEvents([COMP170], SPRING);
    expect(events.map((e) => e.key)).toEqual(['1272:3119:0:Tu', '1272:3119:0:Th']);
    const [tue, thu] = events;
    expect(tue.start).toEqual(at(2027, 1, 19, 13, 0)); // the term's first day is a Tuesday
    expect(tue.end).toEqual(at(2027, 1, 19, 14, 15));
    expect(thu.start).toEqual(at(2027, 1, 21, 13, 0));
    expect(thu.end).toEqual(at(2027, 1, 21, 14, 15));
    for (const e of events) expect(e.until).toEqual(at(2027, 5, 8, 23, 59, 59));
  });

  test('a Monday class starts the Monday after a Tuesday start, not before the term', () => {
    const events = planCalendarEvents([MATH131], SPRING);
    expect(events.map((e) => [e.key, e.start])).toEqual([
      ['1272:4021:0:Mo', at(2027, 1, 25, 9, 20)],
      ['1272:4021:0:We', at(2027, 1, 20, 9, 20)],
      ['1272:4021:0:Fr', at(2027, 1, 22, 9, 20)],
    ]);
  });

  test('the event says which class it is, where, and how to find it in LOCUS', () => {
    const [e] = planCalendarEvents([COMP170], SPRING);
    expect(e.title).toBe('COMP 170 Introduction to Object-Oriented Programming');
    expect(e.location).toBe('Dumbach Hall - Room 234');
    expect(e.notes).toBe(
      'Section 001\nClass number 3119\nAda Lovelace\nFrom your Spring 2027 schedule in Rambler Registrar.'
    );
    expect(planCalendarEvents([MATH131], SPRING)[0].location).toBe('Cuneo Hall'); // no room: the building
  });

  test('a section with its own LOCUS dates runs on those, not the term\'s', () => {
    const lateStart = { ...COMP170, start_date: '03/13/2027', end_date: '05/02/2027' }; // Mar 13 is a Saturday
    const [tue, thu] = planCalendarEvents([lateStart], SPRING);
    expect(tue.start).toEqual(at(2027, 3, 16, 13, 0));
    expect(thu.start).toEqual(at(2027, 3, 18, 13, 0));
    expect(tue.until).toEqual(at(2027, 5, 2, 23, 59, 59));
  });

  test('a term LOCUS has not dated yet uses the rough dates', () => {
    const [tue] = planCalendarEvents([COMP170], NEXT_FALL); // Aug 21 2027 is a Saturday
    expect(tue.start).toEqual(at(2027, 8, 24, 13, 0));
    expect(tue.until).toEqual(at(2027, 12, 20, 23, 59, 59));
  });

  test('a class with no meeting time has no events', () => {
    expect(planCalendarEvents([ONLINE], SPRING)).toEqual([]);
    expect(planCalendarEvents([{ ...COMP170, meeting_time_start: '' }], SPRING)).toEqual([]);
  });

  test('a section that meets at two times gets events for both', () => {
    const lecLab = { ...COMP170, meeting_days: 'TuTh\nFr 2:00PM - 4:50PM' };
    expect(planCalendarEvents([lecLab], SPRING).map((e) => e.key))
      .toEqual(['1272:3119:0:Tu', '1272:3119:0:Th', '1272:3119:1:Fr']);
  });

  test('a day that never comes round inside the dates is left out', () => {
    const oneDay = { ...COMP170, start_date: '01/19/2027', end_date: '01/20/2027' }; // Tuesday and Wednesday only
    expect(planCalendarEvents([oneDay], SPRING).map((e) => e.key)).toEqual(['1272:3119:0:Tu']);
  });

  test('nothing to plan from is an empty plan, not a crash', () => {
    expect(planCalendarEvents(null, SPRING)).toEqual([]);
    expect(planCalendarEvents([null, 'x', {}], SPRING)).toEqual([]);
    expect(planCalendarEvents([COMP170], null)).toEqual([]);
    expect(planCalendarEvents([{ ...COMP170, class_number: '' }], SPRING)).toEqual([]);
  });

  test('the fingerprint changes when anything the calendar shows changes, and only then', () => {
    const [a] = planCalendarEvents([COMP170], SPRING);
    const [same] = planCalendarEvents([{ ...COMP170, enrollment_total: 39 }], SPRING);
    const [room] = planCalendarEvents([{ ...COMP170, room: 'Cuneo Hall - Room 101' }], SPRING);
    const [time] = planCalendarEvents([{ ...COMP170, meeting_time_start: '1:15PM' }], SPRING);
    const [prof] = planCalendarEvents([{ ...COMP170, instructor: 'Grace Hopper' }], SPRING);
    expect(same.fingerprint).toBe(a.fingerprint);
    for (const changed of [room, time, prof]) expect(changed.fingerprint).not.toBe(a.fingerprint);
  });
});

describe('diffCalendar', () => {
  const plan = planCalendarEvents([COMP170, MATH131], SPRING);
  const held = (events) => Object.fromEntries(events.map((e, i) => [e.key, { id: `ev${i}`, fingerprint: e.fingerprint }]));

  test('an empty calendar gets everything', () => {
    expect(diffCalendar({}, plan)).toEqual({ remove: [], add: plan, keep: [] });
    expect(diffCalendar(null, plan).add).toHaveLength(5);
  });

  test('a calendar already equal to the plan is left alone', () => {
    const d = diffCalendar(held(plan), plan);
    expect(d.remove).toEqual([]);
    expect(d.add).toEqual([]);
    expect(d.keep.sort()).toEqual(plan.map((e) => e.key).sort());
  });

  test('a dropped class is removed and the rest is kept', () => {
    const d = diffCalendar(held(plan), planCalendarEvents([COMP170], SPRING));
    expect(d.remove.map((r) => r.key).sort()).toEqual(['1272:4021:0:Fr', '1272:4021:0:Mo', '1272:4021:0:We']);
    expect(d.add).toEqual([]);
    expect(d.keep.sort()).toEqual(['1272:3119:0:Th', '1272:3119:0:Tu']);
  });

  test('a class that moved rooms is removed and added again', () => {
    const moved = planCalendarEvents([{ ...COMP170, room: 'Cuneo Hall - Room 101' }, MATH131], SPRING);
    const d = diffCalendar(held(plan), moved);
    expect(d.remove.map((r) => r.id).sort()).toEqual(['ev0', 'ev1']);
    expect(d.add.map((e) => e.key)).toEqual(['1272:3119:0:Tu', '1272:3119:0:Th']);
    expect(d.keep).toHaveLength(3);
  });

  test('an entry with no event id is written again, not trusted', () => {
    const broken = { ...held(plan), '1272:3119:0:Tu': { fingerprint: plan[0].fingerprint } };
    const d = diffCalendar(broken, plan);
    expect(d.remove).toEqual([]);
    expect(d.add.map((e) => e.key)).toEqual(['1272:3119:0:Tu']);
  });
});

describe('the calendar file (buildIcs) with the term\'s dates', () => {
  const dates = { start: at(2027, 1, 19), end: at(2027, 5, 8) };
  test('classes start on their first day of the term, not this week', () => {
    const ics = buildIcs([COMP170], dates, at(2026, 12, 17, 8, 0));
    expect(ics).toContain('DTSTART:20270119T130000');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270508T235959');
  });
  test('a section with its own dates uses them', () => {
    const ics = buildIcs([{ ...COMP170, start_date: '03/13/2027', end_date: '05/02/2027' }], dates, at(2026, 12, 17));
    expect(ics).toContain('DTSTART:20270316T130000');
    expect(ics).toContain('UNTIL=20270502T235959');
  });
  test('a bare end date still means "from today" (older callers)', () => {
    const ics = buildIcs([COMP170], at(2027, 5, 15), at(2027, 2, 1)); // Feb 1 2027 is a Monday
    expect(ics).toContain('DTSTART:20270202T130000');
    expect(ics).toContain('UNTIL=20270515T235959');
  });
});
