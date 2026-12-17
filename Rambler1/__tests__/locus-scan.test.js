// locus-scan.test.js — what a photo of a LOCUS page says.
//
// The sample pages below are written after the PeopleSoft layout LOCUS uses
// (course heading, then a row with class number, section, component, days and
// times, room, instructor, dates). They are not copies of a real student's
// page: no real page was available when this was written.
import { scanCandidates, matchScan, readAppointment, readTermName } from '../locus-scan';

const SCHEDULE_PAGE = `
My Class Schedule
2027 Spring | Undergraduate | Loyola University Chicago
COMP 170 - Introduction to Object-Oriented Programming
Status Units Grading
Enrolled 3.00 Graded
Class Nbr Section Component Days & Times Room Instructor Start/End Date
3119 001 LEC TuTh 1:00PM - 2:15PM Dumbach Hall - Room 234 Ada Lovelace 01/19/2027 - 05/08/2027
MATH 131 - Applied Calculus I
Enrolled 3.00 Graded
4021 002 LEC MoWeFr 9:20AM - 10:10AM Cuneo Hall - Room 1010 Staff 01/19/2027 - 05/08/2027
UCWR 110 - Writing Responsibly
Enrolled 3.00 Graded
5237 014 LEC MoWeFr 11:30AM - 12:20PM Mundelein Center - Room 0519 Staff 01/19/2027 - 05/08/2027
`;

// The same classes the way the phone's weekly view writes them.
const COMPACT_PAGE = `
Spring 2027
COMP 170-001 LEC (3119)
TuTh 1:00PM - 2:15PM Dumbach Hall 234
MATH 131-002 LEC (4021)
MoWeFr 9:20AM - 10:10AM Cuneo Hall 1010
`;

const section = (class_number, subject, catalog_number, section_number, extra = {}) => ({
  class_number, subject, catalog_number, section_number, ...extra,
});
const COMP170_001 = section('3119', 'COMP', '170', '001');
const COMP170_002 = section('3382', 'COMP', '170', '002');
const MATH131_002 = section('4021', 'MATH', '131', '002');
const UCWR110_014 = section('5237', 'UCWR', '110', '014');

describe('scanCandidates', () => {
  test('finds the course codes, not the rooms and words that look like them', () => {
    expect(scanCandidates(SCHEDULE_PAGE).courses.map((c) => c.code)).toEqual(['COMP 170', 'MATH 131', 'UCWR 110']);
    expect(scanCandidates('ROOM 234 HALL 101 UNITS 300 SEC 001 PM 230').courses).toEqual([]);
  });

  test('reads a course code written tight or with a dash', () => {
    expect(scanCandidates('COMP170 and MATH-131 and ISSCM 241 and THTR 100C').courses.map((c) => c.code))
      .toEqual(['COMP 170', 'MATH 131', 'ISSCM 241', 'THTR 100C']);
  });

  test('keeps the section number written after a course code', () => {
    expect(scanCandidates(COMPACT_PAGE).courses).toEqual([
      { code: 'COMP 170', sections: ['001'] },
      { code: 'MATH 131', sections: ['002'] },
    ]);
    expect(scanCandidates('COMP 170 - 001 and COMP 170-01L').courses)
      .toEqual([{ code: 'COMP 170', sections: ['001', '01L'] }]);
  });

  test('a course title after the dash is not a section', () => {
    expect(scanCandidates('COMP 170 - Introduction to Programming').courses).toEqual([{ code: 'COMP 170', sections: [] }]);
  });

  test('offers the 4 and 5 digit numbers that could be class numbers', () => {
    expect(scanCandidates(SCHEDULE_PAGE).classNumbers).toEqual(['3119', '4021', '5237']);
  });

  test('years, dates, times, decimals and rooms are not class numbers', () => {
    const c = scanCandidates('2027 Spring 01/19/2027 12:2030 3.0000 Room 1010 Rm. 2345 773-508-7433 12345 678 123456');
    expect(c.classNumbers).toEqual(['12345']);
  });

  test('a number in brackets is read; a bare room number is offered too, for the match to throw out', () => {
    expect(scanCandidates(COMPACT_PAGE).classNumbers).toEqual(['3119', '4021', '1010']);
  });

  test('each number once, and no more than 40', () => {
    expect(scanCandidates('3119 3119 3119').classNumbers).toEqual(['3119']);
    const many = Array.from({ length: 60 }, (_, i) => 3000 + i).join(' ');
    expect(scanCandidates(many).classNumbers).toHaveLength(40);
  });

  test('nothing readable is nothing found, not a crash', () => {
    for (const v of ['', '   ', null, undefined, 42, {}]) {
      expect(scanCandidates(v)).toEqual({ classNumbers: [], courses: [] });
    }
  });
});

describe('matchScan', () => {
  test('a class number counts when the page also names its course', () => {
    const { matches, unsure } = matchScan(scanCandidates(SCHEDULE_PAGE), {
      byClassNumber: [COMP170_001, MATH131_002, UCWR110_014],
    });
    expect(matches.map((m) => [m.section.class_number, m.why])).toEqual([
      ['3119', 'class-number'], ['4021', 'class-number'], ['5237', 'class-number'],
    ]);
    expect(unsure).toEqual([]);
  });

  test('a number that happens to be some other course\'s class number is not believed', () => {
    // 1010 is a room here, but say 4021 belonged to PHIL 130 this term.
    const { matches } = matchScan(scanCandidates(SCHEDULE_PAGE), {
      byClassNumber: [COMP170_001, section('4021', 'PHIL', '130', '001')],
    });
    expect(matches.map((m) => m.section.class_number)).toEqual(['3119']);
  });

  test('a course code with its section number counts without the class number', () => {
    const page = 'COMP 170-002 LEC TuTh 2:30PM';
    const { matches } = matchScan(scanCandidates(page), {
      byClassNumber: [],
      byCourse: { 'COMP 170': [COMP170_001, COMP170_002] },
    });
    expect(matches).toEqual([{ section: COMP170_002, why: 'section-number' }]);
  });

  test('a section found both ways is listed once', () => {
    const { matches } = matchScan(scanCandidates(COMPACT_PAGE), {
      byClassNumber: [COMP170_001, MATH131_002],
      byCourse: { 'COMP 170': [COMP170_001, COMP170_002], 'MATH 131': [MATH131_002] },
    });
    expect(matches.map((m) => m.section.class_number)).toEqual(['3119', '4021']);
    expect(matches.every((m) => m.why === 'class-number')).toBe(true);
  });

  test('a lecture and its lab are both kept', () => {
    const lab = section('3120', 'COMP', '170', '01L');
    const page = 'COMP 170 Introduction\n3119 001 LEC\n3120 01L LAB';
    const { matches } = matchScan(scanCandidates(page), { byClassNumber: [COMP170_001, lab] });
    expect(matches.map((m) => m.section.class_number)).toEqual(['3119', '3120']);
  });

  test('a course the page names but whose section cannot be told is reported, not guessed', () => {
    const page = 'COMP 170 Introduction to Programming TuTh';
    const { matches, unsure } = matchScan(scanCandidates(page), {
      byClassNumber: [],
      byCourse: { 'COMP 170': [COMP170_001, COMP170_002] },
    });
    expect(matches).toEqual([]);
    expect(unsure).toEqual([{ code: 'COMP 170', count: 2 }]);
  });

  test('a course that is not offered this term is neither', () => {
    const { matches, unsure } = matchScan(scanCandidates('ABCD 999 - 001'), { byClassNumber: [], byCourse: { 'ABCD 999': [] } });
    expect(matches).toEqual([]);
    expect(unsure).toEqual([]);
  });

  test('nothing to match against is nothing matched, not a crash', () => {
    expect(matchScan(null)).toEqual({ matches: [], unsure: [] });
    expect(matchScan(scanCandidates(SCHEDULE_PAGE))).toEqual({ matches: [], unsure: [] });
    expect(matchScan(scanCandidates(SCHEDULE_PAGE), { byClassNumber: [null, {}] })).toEqual({ matches: [], unsure: [] });
  });
});

describe('readAppointment', () => {
  const NOW = new Date(2026, 9, 20); // Oct 20 2026
  const at = (y, m, d, h, min) => new Date(y, m - 1, d, h, min, 0);

  test('reads when the appointment begins, written with a month name', () => {
    const page = `Enrollment Dates
Enrollment Appointments
Spring 2027
Session Appointment Begins Appointment Ends Max Total Units
Regular Academic Session November 9, 2026 9:30AM December 20, 2026 11:59PM 18.00`;
    expect(readAppointment(page, NOW)).toEqual({ opensAt: at(2026, 11, 9, 9, 30), term: { season: 'Spring', year: 2027 } });
  });

  test('reads it written with numbers', () => {
    const page = 'Enrollment Appointment\n2027 Spring\nAppt Begins 11/09/2026 2:00PM Appt Ends 12/20/2026 11:59PM';
    expect(readAppointment(page, NOW)).toEqual({ opensAt: at(2026, 11, 9, 14, 0), term: { season: 'Spring', year: 2027 } });
  });

  test('reads noon and midnight right, and a time written "at" or with dots', () => {
    expect(readAppointment('Appointment begins Nov 9, 2026 at 12:00 PM', NOW).opensAt).toEqual(at(2026, 11, 9, 12, 0));
    expect(readAppointment('Appointment begins Nov 9, 2026 12:15AM', NOW).opensAt).toEqual(at(2026, 11, 9, 0, 15));
    expect(readAppointment('Appointment begins Nov. 9 2026, 9.30 a.m.', NOW).opensAt).toEqual(at(2026, 11, 9, 9, 30));
  });

  test('with several rows, the first beginning still ahead wins', () => {
    const page = `Enrollment Appointments
Fall 2026 April 13, 2026 4:00PM August 30, 2026 11:59PM
Spring 2027 November 9, 2026 9:30AM December 20, 2026 11:59PM`;
    expect(readAppointment(page, NOW).opensAt).toEqual(at(2026, 11, 9, 9, 30));
  });

  test('when every row is behind, the first beginning is given', () => {
    const page = 'Enrollment Appointment April 13, 2026 4:00PM August 30, 2026 11:59PM';
    expect(readAppointment(page, new Date(2027, 0, 1)).opensAt).toEqual(at(2026, 4, 13, 16, 0));
  });

  test('no term on the page is a null term', () => {
    expect(readAppointment('Appointment begins 11/09/2026 9:30AM', NOW).term).toBeNull();
  });

  test('a class schedule is not an appointment, for all its dates and times', () => {
    expect(readAppointment(SCHEDULE_PAGE, NOW)).toBeNull();
  });

  test('an appointment page with no readable date and time is null', () => {
    expect(readAppointment('Enrollment Appointments\nYou do not have an appointment.', NOW)).toBeNull();
    expect(readAppointment('Appointment begins 13/45/2026 9:30AM', NOW)).toBeNull();
    expect(readAppointment('Appointment begins February 31, 2027 9:30AM', NOW)).toBeNull();
    expect(readAppointment('Appointment begins November 9, 2026', NOW)).toBeNull(); // a day with no time
    for (const v of ['', null, undefined, 42]) expect(readAppointment(v, NOW)).toBeNull();
  });
});

describe('readTermName', () => {
  test('reads the term either way round', () => {
    expect(readTermName('2027 Spring | Undergraduate')).toEqual({ season: 'Spring', year: 2027 });
    expect(readTermName('fall 2026 schedule')).toEqual({ season: 'Fall', year: 2026 });
  });
  test('no term named is null', () => {
    expect(readTermName('My Class Schedule')).toBeNull();
    expect(readTermName(null)).toBeNull();
  });
});
