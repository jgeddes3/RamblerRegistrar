// widget-now.test.js — the JS twin of the iOS widget's Swift core. These are
// the Swift tests' cases (targets/widget-core-tests) replayed against the same
// fixture, so the Android widget and the iOS widget read alike.
import fixture from './fixtures/widget-snapshot-v1.json';
import {
  occurrences, widgetContent, widgetDisplay, nextChangeAfter,
  timeText, rangeText, dayName, walkText,
} from '../widget-now';

// Monday Nov 2 2026 is an ordinary class day in the fixture's term.
const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
const schedule = (now, snapshot = fixture) => widgetContent(snapshot, now);
const display = (now, snapshot = fixture) => widgetDisplay(widgetContent(snapshot, now), now);

describe('which class', () => {
  it('before the first class of the day it is next, with its leave-by time', () => {
    const s = schedule(at(2026, 11, 2, 7, 0));
    expect(s.kind).toBe('schedule');
    expect(s.current).toBeNull();
    expect(s.next.block.code).toBe('COMP 271');
    expect(s.next.start).toEqual(at(2026, 11, 2, 10, 25));
    expect(s.next.end).toEqual(at(2026, 11, 2, 11, 15));
    expect(s.next.leaveBy).toEqual(at(2026, 11, 2, 10, 15));
    expect(s.later.map((o) => o.block.code)).toEqual(['PHIL 130']);
    expect(s.termLabel).toBe('Fall 2026');
  });

  it('during a class it is current and the following one is next', () => {
    const s = schedule(at(2026, 11, 2, 10, 40));
    expect(s.current.block.code).toBe('COMP 271');
    expect(s.next.block.code).toBe('PHIL 130');
    expect(s.next.leaveBy).toBeNull(); // leave-by is for the day's first class only
    expect(s.later).toEqual([]);
  });

  it('a class starts on the minute and ends on the minute', () => {
    expect(schedule(at(2026, 11, 2, 10, 24)).current).toBeNull();
    expect(schedule(at(2026, 11, 2, 10, 25)).current.block.code).toBe('COMP 271');
    expect(schedule(at(2026, 11, 2, 11, 14)).current.block.code).toBe('COMP 271');
    expect(schedule(at(2026, 11, 2, 11, 15)).current).toBeNull();
  });

  it("after the last class today, next is tomorrow's first", () => {
    const s = schedule(at(2026, 11, 2, 16, 0));
    expect(s.current).toBeNull();
    expect(s.next.block.code).toBe('MATH 162');
    expect(s.next.start).toEqual(at(2026, 11, 3, 9, 0));
    expect(s.later).toEqual([]);
  });

  it('over a weekend, next is Monday', () => {
    const s = schedule(at(2026, 11, 7, 12, 0)); // Saturday
    expect(s.next.start).toEqual(at(2026, 11, 9, 10, 25));
  });

  it('before the term starts, next is the first class day of the term', () => {
    const s = schedule(at(2026, 8, 10, 9, 0));
    expect(s.next.start).toEqual(at(2026, 8, 21, 10, 25)); // Friday Aug 21
  });

  it('after the last class of the term, the term is over', () => {
    expect(schedule(at(2026, 12, 21, 9, 0))).toEqual({ kind: 'termOver', termLabel: 'Fall 2026' });
  });
});

describe('what there is to show', () => {
  it('nothing stored: signed out', () => {
    expect(widgetContent(null, at(2026, 11, 2))).toEqual({ kind: 'signedOut' });
    expect(widgetContent(undefined, at(2026, 11, 2))).toEqual({ kind: 'signedOut' });
  });

  it('something stored that is not a snapshot this code reads: open the app', () => {
    expect(widgetContent('unreadable', at(2026, 11, 2))).toEqual({ kind: 'needsApp' });
    expect(widgetContent({ ...fixture, v: 2 }, at(2026, 11, 2))).toEqual({ kind: 'needsApp' });
    expect(widgetContent({ v: 1 }, at(2026, 11, 2))).toEqual({ kind: 'needsApp' });
  });

  it('no term in session, and a term with no classes', () => {
    expect(widgetContent({ v: 1, term: null, blocks: [], leaveBy: {} }, at(2026, 7, 1))).toEqual({ kind: 'noTerm' });
    expect(widgetContent({ ...fixture, blocks: [] }, at(2026, 11, 2))).toEqual({
      kind: 'noClasses', termLabel: 'Fall 2026',
    });
  });
});

describe('the words', () => {
  it('the next class today, with its leave-by and the rest of the day', () => {
    const d = display(at(2026, 11, 2, 7, 0));
    expect(d).toMatchObject({
      kind: 'class',
      eyebrow: 'NEXT CLASS',
      code: 'COMP 271',
      title: 'Data Structures',
      headlineTime: '10:25 AM',
      when: '10:25 AM',
      range: '10:25 – 11:15 AM',
      place: 'Cuneo Hall-Room 109',
      leaveLine: 'Leave by 10:15 AM',
      footnote: null,
      color: '#6B4E8E',
      weekday: 2,
    });
    expect(d.rows).toEqual([{ time: '2:00 PM', code: 'PHIL 130', place: 'Cuneo Hall', color: '#6B4E8E' }]);
  });

  it('a class in progress leads, and what is next is the footnote', () => {
    const d = display(at(2026, 11, 2, 10, 40));
    expect(d).toMatchObject({
      eyebrow: 'NOW', code: 'COMP 271', headlineTime: 'Until 11:15 AM', when: 'Until 11:15 AM',
      leaveLine: null, footnote: 'Next: PHIL 130 at 2:00 PM', weekday: 2,
    });
    expect(d.rows.map((r) => r.code)).toEqual(['PHIL 130']);
  });

  it('the last class of the day points at tomorrow', () => {
    const d = display(at(2026, 11, 2, 14, 30));
    expect(d).toMatchObject({
      eyebrow: 'NOW', code: 'PHIL 130', range: '2:00 – 3:15 PM',
      footnote: 'Next: MATH 162 tomorrow at 9:00 AM',
    });
    expect(d.rows).toEqual([]); // tomorrow's classes are not "later today"
  });

  it('tomorrow and later days are named', () => {
    const evening = display(at(2026, 11, 2, 20, 0));
    expect(evening).toMatchObject({
      eyebrow: 'TOMORROW', when: 'Tomorrow, 9:00 AM', leaveLine: 'Leave by 8:48 AM', weekday: 3,
    });
    const saturday = display(at(2026, 11, 7, 12, 0));
    expect(saturday).toMatchObject({ eyebrow: 'MONDAY', when: 'Monday, 10:25 AM' });
    const august = display(at(2026, 8, 10, 9, 0));
    expect(august.eyebrow).toBe('AUG 21');
  });

  it('times across noon and at the edges of the day', () => {
    expect(rangeText(at(2026, 11, 2, 11, 30), at(2026, 11, 2, 12, 45))).toBe('11:30 AM – 12:45 PM');
    expect(timeText(at(2026, 11, 2, 0, 5))).toBe('12:05 AM');
    expect(timeText(at(2026, 11, 2, 12, 0))).toBe('12:00 PM');
    expect(timeText(at(2026, 11, 2, 23, 59))).toBe('11:59 PM');
    expect(dayName(at(2026, 11, 2, 9), at(2026, 11, 2, 23))).toBe('Today');
  });

  it('every message says what to do or why', () => {
    const now = at(2026, 11, 2);
    const detail = (content) => widgetDisplay(content, now).detail;
    expect(detail({ kind: 'signedOut' })).toBe('Open the app and sign in to see your next class.');
    expect(detail({ kind: 'needsApp' })).toBe('Open the app to refresh your schedule.');
    expect(detail({ kind: 'noTerm' })).toBe('No term is in session.');
    expect(detail({ kind: 'noClasses', termLabel: 'Fall 2026' })).toBe('Add classes to your Fall 2026 schedule in the app.');
    expect(detail({ kind: 'termOver', termLabel: 'Fall 2026' })).toBe('Fall 2026 has ended.');
    expect(widgetDisplay({ kind: 'noTerm' }, now).title).toBe('No classes');
  });
});

describe('getting from one class to the next', () => {
  it("the fixture's second Monday class is in the same building", () => {
    const between = display(at(2026, 11, 2, 12, 0)); // after COMP 271, before PHIL 130
    expect(between).toMatchObject({ code: 'PHIL 130', walkLine: 'Same building', walkWarning: false, leaveLine: null });
  });

  it('sitting in a class, the line is about the class after it', () => {
    const d = display(at(2026, 11, 2, 10, 40));
    expect(d.walkLine).toBe('Same building');
  });

  it('says a walk, a tight walk, and the other campus', () => {
    expect(walkText({ min: 8, gapMin: 20, mode: 'walk', status: 'ok' }, false)).toEqual({
      line: '8 min walk', warning: false, mode: 'walk',
    });
    expect(walkText({ min: 8, gapMin: 20, mode: 'walk', status: 'ok' }, true).line).toBe('8 min walk from here');
    expect(walkText({ min: 12, gapMin: 10, mode: 'walk', status: 'tight' }, false)).toEqual({
      line: 'Tight: 12 min walk', warning: true, mode: 'walk',
    });
    expect(walkText({ min: 60, gapMin: 90, mode: 'shuttle', status: 'ok' }, false)).toEqual({
      line: 'Other campus', warning: false, mode: 'shuttle',
    });
    expect(walkText({ min: 60, gapMin: 20, mode: 'shuttle', status: 'impossible' }, true)).toEqual({
      line: 'Next: other campus', warning: true, mode: 'shuttle',
    });
  });

  it('a class on a later day has leave-by, not a walk line', () => {
    const tuesdayWalk = {
      ...fixture,
      blocks: fixture.blocks.map((b) =>
        (b.weekday === 3 ? { ...b, walk: { min: 5, gapMin: 30, mode: 'walk', status: 'ok' } } : b)),
    };
    const evening = display(at(2026, 11, 2, 20, 0), tuesdayWalk);
    expect(evening.walkLine).toBeNull();
    expect(evening.leaveLine).toBe('Leave by 8:48 AM');
  });
});

describe('occurrences and the next change', () => {
  it('lays the weekly blocks onto real days inside the term', () => {
    const week = occurrences(fixture, at(2026, 11, 2, 0, 0), 7);
    expect(week.map((o) => `${o.start.getDate()} ${o.block.code}`)).toEqual([
      '2 COMP 271', '2 PHIL 130', '3 MATH 162', '4 COMP 271', '5 MATH 162', '6 COMP 271',
    ]);
    expect(occurrences(fixture, at(2026, 12, 19, 0, 0), 8).every((o) => o.start <= at(2026, 12, 20, 23, 59))).toBe(true);
    expect(occurrences({ ...fixture, term: null }, at(2026, 11, 2))).toEqual([]);
  });

  it('a leave-by time at or after the class start is ignored', () => {
    const bad = { ...fixture, leaveBy: { 2: { min: 700, travelMin: 5, mode: 'walk' } } };
    expect(schedule(at(2026, 11, 2, 7, 0), bad).next.leaveBy).toBeNull();
  });

  it('the face next changes at a class start, a class end, or midnight', () => {
    expect(nextChangeAfter(fixture, at(2026, 11, 2, 7, 0))).toEqual(at(2026, 11, 2, 10, 25));
    expect(nextChangeAfter(fixture, at(2026, 11, 2, 10, 40))).toEqual(at(2026, 11, 2, 11, 15));
    expect(nextChangeAfter(fixture, at(2026, 11, 2, 16, 0))).toEqual(at(2026, 11, 3, 0, 0));
    expect(nextChangeAfter(null, at(2026, 11, 2))).toBeNull();
  });
});
