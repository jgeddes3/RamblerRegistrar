// rome-term.test.js — a term at the Rome Center: Rome dates, Rome clock times
// in the calendar whatever the phone is set to, and no Chicago numbers.
import {
  ROME_CENTER, ROME_TIME_ZONE, romeClassDatesFor, romeDatesText, romeUtcOffsetMinutes, romeInstant,
  isRomeSection, isRomeSchedule, romeMapSections,
} from '../rome-center';
import { planCalendarEvents } from '../calendar-plan';
import { buildIcs } from '../schedule-utils';

const SPRING = { code: '1272', label: 'Spring 2027' };

// As Firestore holds it today: Rome's A03 saved as 03, no room, no dates.
const ART = {
  class_number: '5002', term_code: '1272', subject: 'FNAR', catalog_number: '342', section_number: '03',
  title: 'Art in Rome', instructor: 'Paolo Alei', meeting_days: 'We', meeting_time_start: '9:00AM',
  meeting_time_end: '12:00PM', room: 'TBA', building: 'TBA', start_date: '', end_date: '',
};
const ETHICS = {
  class_number: '5010', term_code: '1272', subject: 'PHIL', catalog_number: '181', section_number: '04',
  title: 'Ethics', meeting_days: 'TuTh', meeting_time_start: '3:45PM', meeting_time_end: '5:00PM',
  room: 'JFRC Main - Sala 5', building: 'JFRC Main', start_date: '01/18/2027', end_date: '04/29/2027',
};
const CHICAGO = {
  class_number: '3119', term_code: '1272', subject: 'COMP', catalog_number: '170', section_number: '001',
  title: 'Intro', meeting_days: 'TuTh', meeting_time_start: '1:00PM', meeting_time_end: '2:15PM',
  room: 'Dumbach Hall - Room 234', building: 'Dumbach Hall',
};

describe('Rome Center facts', () => {
  test('the campus is a building row with a real position', () => {
    expect(ROME_CENTER.name).toBe('JFRC Main');
    expect(ROME_CENTER.address).toBe('Via Massimi 114-A, 00136 Rome, Italy');
    expect(ROME_CENTER.latitude).toBeCloseTo(41.9296, 3);
    expect(ROME_CENTER.longitude).toBeCloseTo(12.4376, 3);
  });
  test('Rome class dates for the terms Loyola has posted', () => {
    expect(romeClassDatesFor('1272')).toEqual({ start: new Date(2027, 0, 18), end: new Date(2027, 3, 29) });
    expect(romeClassDatesFor(1266)).toEqual({ start: new Date(2026, 7, 31), end: new Date(2026, 11, 10) });
    expect(romeClassDatesFor('1276')).toBeNull();
    expect(romeDatesText('1272')).toBe('Jan 18 to Apr 29, 2027');
    expect(romeDatesText('1276')).toBe('');
  });
});

describe('Rome time', () => {
  test('summer time runs from the last Sunday of March to the last Sunday of October', () => {
    expect(romeUtcOffsetMinutes(2027, 0, 18)).toBe(60); // January
    expect(romeUtcOffsetMinutes(2027, 2, 27)).toBe(60); // Saturday before the change
    expect(romeUtcOffsetMinutes(2027, 2, 28)).toBe(120); // Sunday Mar 28, 2027
    expect(romeUtcOffsetMinutes(2027, 3, 29)).toBe(120);
    expect(romeUtcOffsetMinutes(2026, 9, 24)).toBe(120); // Saturday before the change back
    expect(romeUtcOffsetMinutes(2026, 9, 25)).toBe(60); // Sunday Oct 25, 2026
    expect(romeUtcOffsetMinutes(2026, 11, 10)).toBe(60);
  });
  test('9:00 in Rome is 08:00 UTC in winter and 07:00 UTC in summer', () => {
    expect(romeInstant(2027, 0, 20, 9 * 60).toISOString()).toBe('2027-01-20T08:00:00.000Z');
    expect(romeInstant(2027, 3, 7, 9 * 60).toISOString()).toBe('2027-04-07T07:00:00.000Z');
  });
  test('a day past the end of the month rolls into the next', () => {
    expect(romeInstant(2027, 0, 33, 9 * 60).toISOString()).toBe('2027-02-02T08:00:00.000Z');
  });
});

describe('which sections and schedules are Rome', () => {
  test('a Rome section is told by its number, room or campus', () => {
    expect(isRomeSection(ART)).toBe(true);
    expect(isRomeSection(ETHICS)).toBe(true);
    expect(isRomeSection({ ...CHICAGO, campus: 'ROME' })).toBe(true);
    expect(isRomeSection(CHICAGO)).toBe(false);
  });
  test('a Rome schedule is one where every section is a Rome section', () => {
    expect(isRomeSchedule([ART, ETHICS])).toBe(true);
    expect(isRomeSchedule([ART, CHICAGO])).toBe(false);
    expect(isRomeSchedule([CHICAGO])).toBe(false);
    expect(isRomeSchedule([])).toBe(false);
    expect(isRomeSchedule(null)).toBe(false);
  });
  test('the map places every Rome section at the Rome Center, room assigned or not', () => {
    const [art, ethics, chicago] = romeMapSections([ART, ETHICS, CHICAGO]);
    expect(art.building).toBe('JFRC Main');
    expect(art.room).toBe('TBA');
    expect(ethics).toBe(ETHICS); // already names the building
    expect(chicago).toBe(CHICAGO);
  });
});

describe('the phone calendar for a Rome class', () => {
  test('runs on the Rome dates, at the Rome hour, in the Rome time zone', () => {
    const [event] = planCalendarEvents([ART], SPRING);
    // Classes start Mon Jan 18; the first Wednesday is Jan 20. 9:00 Rome = 08:00 UTC.
    expect(event.start.toISOString()).toBe('2027-01-20T08:00:00.000Z');
    expect(event.end.toISOString()).toBe('2027-01-20T11:00:00.000Z');
    // Last day Thu Apr 29, 23:59 Rome summer time = 21:59 UTC.
    expect(event.until.toISOString()).toBe('2027-04-29T21:59:00.000Z');
    expect(event.timeZone).toBe(ROME_TIME_ZONE);
    expect(event.location).toBe('Rome Center');
  });
  test("a Rome section's own LOCUS dates and room are used when it has them", () => {
    const events = planCalendarEvents([ETHICS], SPRING);
    expect(events.map((e) => e.key)).toEqual(['1272:5010:0:Tu', '1272:5010:0:Th']);
    expect(events[0].start.toISOString()).toBe('2027-01-19T14:45:00.000Z'); // Tue 3:45 PM Rome
    expect(events[0].location).toBe('Rome Center, JFRC Main - Sala 5');
  });
  test('a Chicago class is untouched: phone time, no time zone, term dates', () => {
    const [event] = planCalendarEvents([CHICAGO], SPRING);
    expect(event.start).toEqual(new Date(2027, 0, 19, 13, 0, 0));
    expect(event.timeZone).toBeUndefined();
    expect(event.location).toBe('Dumbach Hall - Room 234');
  });
  test('the fingerprint tells a Rome event from the same hour in phone time', () => {
    const rome = planCalendarEvents([ART], SPRING)[0];
    const asChicago = planCalendarEvents([{ ...ART, section_number: '001' }], SPRING)[0];
    expect(rome.fingerprint).not.toBe(asChicago.fingerprint);
  });
});

describe('the calendar file for a Rome class', () => {
  const ics = buildIcs([ART, CHICAGO], { start: new Date(2027, 0, 19), end: new Date(2027, 4, 8) }, new Date(2026, 11, 17));
  test('is written in Rome time on the Rome dates', () => {
    expect(ics).toContain('DTSTART;TZID=Europe/Rome:20270120T090000');
    expect(ics).toContain('DTEND;TZID=Europe/Rome:20270120T120000');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=WE;UNTIL=20270429T225959Z');
    expect(ics).toContain('LOCATION:Rome Center');
  });
  test('a Chicago class in the same file keeps floating phone time and the term dates', () => {
    expect(ics).toContain('DTSTART:20270119T130000');
    expect(ics).toContain('RRULE:FREQ=WEEKLY;BYDAY=TU,TH;UNTIL=20270508T235959');
  });
});
