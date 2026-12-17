// leave-by.test.js — which "time to leave" reminders get set, and when.
import { leaveByForDay, planLeaveByReminders, LEAD_MINUTES, HORIZON_DAYS } from '../leave-by';
import { homeCommute, HOME_BUFFER_MINUTES } from '../commute-utils';
import { transitEstimate } from '../cta';
import { sectionsToBlocks } from '../schedule-utils';

const BUILDINGS = [
  { id: 'cuneo', name: 'Cuneo Hall', latitude: 41.9990, longitude: -87.6570, campus: 'LSC' },
  { id: 'corboy', name: 'Corboy Law Center', latitude: 41.8970, longitude: -87.6260, campus: 'WTC' },
];
const NEAR_HOME = { latitude: 41.9960, longitude: -87.6570 }; // ~330 m south of Cuneo
const FAR_HOME = { latitude: 41.9474, longitude: -87.6536 }; // Lakeview: Red Line range

// MoWeFr 10:25 in Cuneo, TuTh 9:00 in Cuneo, and a later Monday class.
const SECTIONS = [
  { class_number: '1', subject: 'COMP', catalog_number: '271', meeting_days: 'MoWeFr',
    meeting_time_start: '10:25AM', meeting_time_end: '11:15AM', building: 'Cuneo Hall' },
  { class_number: '2', subject: 'MATH', catalog_number: '162', meeting_days: 'TuTh',
    meeting_time_start: '9:00AM', meeting_time_end: '10:15AM', building: 'Cuneo Hall' },
  { class_number: '3', subject: 'PHIL', catalog_number: '130', meeting_days: 'Mo',
    meeting_time_start: '2:00PM', meeting_time_end: '3:15PM', building: 'Cuneo Hall' },
];
const dayBlocks = (day, sections = SECTIONS) => sectionsToBlocks(sections).filter((b) => b.day === day);

// Monday Nov 2 2026, 7:00 AM.
const NOW = new Date(2026, 10, 2, 7, 0);
const TERM = { termStart: new Date(2026, 7, 21), termEnd: new Date(2026, 11, 20) };
const plan = (over = {}) =>
  planLeaveByReminders({ sections: SECTIONS, home: NEAR_HOME, buildings: BUILDINGS, ...TERM, now: NOW, ...over });

describe('leaveByForDay', () => {
  test('a walk: the same leave-by the Schedule map shows, for the first class', () => {
    const leave = leaveByForDay(NEAR_HOME, dayBlocks('Mo'), BUILDINGS);
    const commute = homeCommute(NEAR_HOME, dayBlocks('Mo'), BUILDINGS);
    expect(leave.mode).toBe('walk');
    expect(leave.leaveByMin).toBe(commute.leaveByMin);
    expect(leave.firstBlock.label).toBe('COMP 271'); // 10:25, not the 2:00 PM class
    expect(leave.building.name).toBe('Cuneo Hall');
  });

  test('beyond walking range: the Red Line estimate', () => {
    const leave = leaveByForDay(FAR_HOME, dayBlocks('Mo'), BUILDINGS);
    const transit = transitEstimate({ home: FAR_HOME, building: BUILDINGS[0] });
    expect(leave.mode).toBe('transit');
    expect(leave.travelMin).toBe(transit.totalMin);
    expect(leave.leaveByMin).toBe(625 - transit.totalMin - HOME_BUFFER_MINUTES);
  });

  test('no home, no class, or a building that cannot be placed: null', () => {
    expect(leaveByForDay(null, dayBlocks('Mo'), BUILDINGS)).toBeNull();
    expect(leaveByForDay(NEAR_HOME, [], BUILDINGS)).toBeNull();
    const online = [{ ...SECTIONS[0], building: 'Online' }];
    expect(leaveByForDay(NEAR_HOME, dayBlocks('Mo', online), BUILDINGS)).toBeNull();
  });
});

describe('planLeaveByReminders', () => {
  test('one reminder per class day, LEAD_MINUTES before leave-by, in date order', () => {
    const out = plan({ horizonDays: 7 });
    // Mon-Fri have classes; Sat and Sun don't.
    expect(out.map((r) => r.id)).toEqual([
      'leave-by-20261102', 'leave-by-20261103', 'leave-by-20261104', 'leave-by-20261105', 'leave-by-20261106',
    ]);
    const monday = leaveByForDay(NEAR_HOME, dayBlocks('Mo'), BUILDINGS);
    const fire = monday.leaveByMin - LEAD_MINUTES;
    expect(out[0].fireAt).toEqual(new Date(2026, 10, 2, Math.floor(fire / 60), fire % 60));
    expect(out[0].data).toEqual({ kind: 'leave-by' });
    // Tuesday's first class is the 9:00, so it fires earlier in the day.
    expect(out[1].fireAt.getHours() * 60 + out[1].fireAt.getMinutes()).toBeLessThan(fire);
  });

  test('says when to leave, for what, where and how far', () => {
    const [first] = plan({ horizonDays: 1 });
    const leave = leaveByForDay(NEAR_HOME, dayBlocks('Mo'), BUILDINGS);
    const h = Math.floor(leave.leaveByMin / 60);
    const clock = `${h % 12 || 12}:${String(leave.leaveByMin % 60).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
    expect(first.title).toBe(`Leave by ${clock} for COMP 271`);
    expect(first.body).toBe(`Class starts at 10:25 AM in Cuneo Hall. About a ${leave.travelMin} min walk.`);
  });

  test('a far home says Red Line, not a walk', () => {
    const [first] = plan({ home: FAR_HOME, horizonDays: 1 });
    expect(first.body).toMatch(/^Class starts at 10:25 AM in Cuneo Hall\. About \d+ min by Red Line\.$/);
  });

  test("a reminder whose time has passed today is left out; tomorrow's stays", () => {
    const out = plan({ now: new Date(2026, 10, 2, 12, 0), horizonDays: 2 });
    expect(out.map((r) => r.id)).toEqual(['leave-by-20261103']);
  });

  test('nothing after the term ends, nothing before it starts', () => {
    const late = plan({ now: new Date(2026, 11, 17, 7, 0) }); // Thu Dec 17; term ends Sun Dec 20
    expect(late.map((r) => r.id)).toEqual(['leave-by-20261217', 'leave-by-20261218']);
    const early = plan({ now: new Date(2026, 7, 17, 7, 0), horizonDays: 7 }); // Mon Aug 17; starts Fri Aug 21
    expect(early.map((r) => r.id)).toEqual(['leave-by-20260821']);
  });

  test('covers the default horizon and stays under the iOS limit of 64 pending', () => {
    const out = plan();
    expect(out).toHaveLength(20); // 4 weeks of weekdays
    expect(HORIZON_DAYS).toBeLessThanOrEqual(64);
    expect(new Set(out.map((r) => r.id)).size).toBe(out.length);
  });

  test('no home, no sections, or nothing that can be timed: nothing', () => {
    expect(plan({ home: null })).toEqual([]);
    expect(plan({ sections: [] })).toEqual([]);
    expect(plan({ sections: [{ ...SECTIONS[0], building: 'Online' }] })).toEqual([]);
    expect(planLeaveByReminders()).toEqual([]);
  });

  test('a class so early that leaving falls before midnight gets no reminder', () => {
    const dawn = [{ ...SECTIONS[0], meeting_time_start: '12:05AM', meeting_time_end: '12:55AM' }];
    expect(plan({ sections: dawn })).toEqual([]);
  });
});
