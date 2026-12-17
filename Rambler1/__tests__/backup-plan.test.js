import {
  seatsOpen,
  isOpenSection,
  fitsSchedule,
  sectionBackups,
  requirementAlternatives,
  rankAlternatives,
} from '../backup-plan';

let nextClass = 1000;
const sec = (code, days, start, end, over = {}) => {
  const [subject, catalog_number] = code.split(' ');
  return {
    subject,
    catalog_number,
    class_number: over.class_number ?? String(nextClass++),
    section_number: over.section_number ?? '001',
    meeting_days: days,
    meeting_time_start: start,
    meeting_time_end: end,
    status: 'Open',
    enrollment_cap: 30,
    enrollment_total: 10,
    ...over,
  };
};

describe('seatsOpen / isOpenSection', () => {
  it('counts seats left, or null without a capacity', () => {
    expect(seatsOpen(sec('COMP 271', 'MoWeFr', '9:00AM', '9:50AM'))).toBe(20);
    expect(seatsOpen(sec('COMP 271', 'MoWeFr', '9:00AM', '9:50AM', { enrollment_cap: 0 }))).toBeNull();
  });

  it('needs LOCUS to say Open and a seat to be left', () => {
    expect(isOpenSection(sec('COMP 271', 'MoWeFr', '9:00AM', '9:50AM'))).toBe(true);
    expect(isOpenSection(sec('COMP 271', 'MoWeFr', '9:00AM', '9:50AM', { status: 'Closed' }))).toBe(false);
    expect(isOpenSection(sec('COMP 271', 'MoWeFr', '9:00AM', '9:50AM', { status: 'Wait List' }))).toBe(false);
    expect(isOpenSection(sec('COMP 271', 'MoWeFr', '9:00AM', '9:50AM', { enrollment_total: 30 }))).toBe(false);
    // Open with no counts from LOCUS: take its word.
    expect(isOpenSection(sec('COMP 271', 'MoWeFr', '9:00AM', '9:50AM', { enrollment_cap: 0 }))).toBe(true);
    expect(isOpenSection(null)).toBe(false);
  });
});

describe('fitsSchedule', () => {
  const schedule = [sec('MATH 162', 'MoWeFr', '10:00AM', '10:50AM'), sec('PHIL 130', 'TuTh', '1:00PM', '2:15PM')];

  it('is true when the times are free', () => {
    expect(fitsSchedule(sec('COMP 271', 'MoWeFr', '9:00AM', '9:50AM'), schedule)).toBe(true);
    // Back to back is not a conflict.
    expect(fitsSchedule(sec('COMP 271', 'MoWeFr', '10:50AM', '11:40AM'), schedule)).toBe(true);
  });

  it('is false when it overlaps a class on the schedule', () => {
    expect(fitsSchedule(sec('COMP 271', 'MoWeFr', '10:30AM', '11:20AM'), schedule)).toBe(false);
    expect(fitsSchedule(sec('COMP 271', 'Th', '2:00PM', '3:00PM'), schedule)).toBe(false);
  });

  it('ignores conflicts between two classes already on the schedule', () => {
    const clashing = [...schedule, sec('HIST 101', 'MoWeFr', '10:00AM', '10:50AM')];
    expect(fitsSchedule(sec('COMP 271', 'MoWeFr', '9:00AM', '9:50AM'), clashing)).toBe(true);
  });
});

describe('sectionBackups', () => {
  const onSchedule = sec('COMP 271', 'MoWeFr', '9:00AM', '9:50AM', { class_number: '1', section_number: '001' });
  const schedule = [onSchedule, sec('MATH 162', 'MoWeFr', '10:00AM', '10:50AM')];
  const sections = [
    onSchedule,
    sec('COMP 271', 'MoWeFr', '11:00AM', '11:50AM', { class_number: '2', section_number: '002', enrollment_total: 25 }),
    sec('COMP 271', 'TuTh', '9:30AM', '10:45AM', { class_number: '3', section_number: '003', enrollment_total: 5 }),
    sec('COMP 271', 'MoWeFr', '10:00AM', '10:50AM', { class_number: '4', section_number: '004' }), // clashes with MATH 162
    sec('COMP 271', 'TuTh', '1:00PM', '2:15PM', { class_number: '5', section_number: '005', status: 'Closed' }),
  ];

  it('lists other open sections that fit, most seats first', () => {
    const got = sectionBackups({ courseCode: 'COMP 271', sections, scheduleSections: schedule });
    expect(got.map((b) => [b.section.section_number, b.seatsOpen])).toEqual([['003', 25], ['002', 5]]);
  });

  it('lets a backup take the slot of the section it would replace', () => {
    // 006 meets at the same time as the section already on the schedule.
    const same = sec('COMP 271', 'MoWeFr', '9:00AM', '9:50AM', { class_number: '6', section_number: '006' });
    const got = sectionBackups({ courseCode: 'COMP 271', sections: [onSchedule, same], scheduleSections: schedule });
    expect(got.map((b) => b.section.section_number)).toEqual(['006']);
  });

  it('with nothing on the schedule, every open section is a backup', () => {
    const got = sectionBackups({ courseCode: 'COMP 271', sections });
    expect(got.map((b) => b.section.section_number)).toEqual(['003', '001', '004', '002']);
  });

  it('is empty for missing input', () => {
    expect(sectionBackups()).toEqual([]);
    expect(sectionBackups({ courseCode: 'COMP 271', sections: null })).toEqual([]);
  });
});

describe('requirementAlternatives', () => {
  const degreeProgress = {
    program: { name: 'Computer Science' },
    remaining: [
      { code: 'COMP 271', name: 'Data Structures' },
      { code: 'COMP 330', name: 'Software Engineering', choice_group: 2 },
      { code: 'COMP 335', name: 'Formal Methods', choice_group: 2 },
      { code: 'COMP 349', name: 'Wireless Networks', choice_group: 2 },
      { code: 'COMP 300', name: 'Data Management', choice_group: 3 },
      { code: 'PHIL elective', is_placeholder: true },
    ],
  };
  const coreProgress = {
    areas: [
      {
        name: 'Ethics', status: 'incomplete',
        courseOptions: [
          { course_code: 'PHIL 181', course_name: 'Ethics' },
          { course_code: 'THEO 185', course_name: 'Christian Ethics' },
          { course_code: 'COMP 335', course_name: 'Formal Methods' },
        ],
      },
      {
        name: 'Quantitative', status: 'completed',
        courseOptions: [{ course_code: 'PHIL 181' }, { course_code: 'MATH 131' }],
      },
    ],
  };

  it('offers the other options of a "choose one" group', () => {
    const got = requirementAlternatives({ courseCode: 'COMP 330', degreeProgress });
    expect(got.alternatives).toEqual([
      { code: 'COMP 335', name: 'Formal Methods', reasons: ['Computer Science'] },
      { code: 'COMP 349', name: 'Wireless Networks', reasons: ['Computer Science'] },
    ]);
    expect(got.requiredBy).toEqual([]);
  });

  it('offers the other options of an incomplete core area, and skips finished areas', () => {
    const got = requirementAlternatives({ courseCode: 'phil  181', degreeProgress, coreProgress });
    expect(got.alternatives.map((a) => a.code)).toEqual(['THEO 185', 'COMP 335']);
    expect(got.alternatives[0].reasons).toEqual(['Core: Ethics']);
    expect(got.alternatives.map((a) => a.code)).not.toContain('MATH 131');
  });

  it('merges a course that covers both a program choice and a core area', () => {
    const got = requirementAlternatives({ courseCode: 'COMP 330', degreeProgress, coreProgress });
    // COMP 330 is not an Ethics option, so only the program reason applies.
    expect(got.alternatives.find((a) => a.code === 'COMP 335').reasons).toEqual(['Computer Science']);
  });

  it('says a plainly required course has no substitute', () => {
    const got = requirementAlternatives({ courseCode: 'COMP 271', degreeProgress, coreProgress });
    expect(got.alternatives).toEqual([]);
    expect(got.requiredBy).toEqual(['Computer Science']);
  });

  it('looks through second majors and minors too', () => {
    const minor = {
      program: { name: 'Mathematics Minor' },
      remaining: [
        { code: 'MATH 212', name: 'Linear Algebra', choice_group: 1 },
        { code: 'MATH 215', name: 'Object-Oriented Math', choice_group: 1 },
      ],
    };
    const got = requirementAlternatives({
      courseCode: 'MATH 212', degreeProgress, additionalDegreeProgress: [null, minor],
    });
    expect(got.alternatives).toEqual([
      { code: 'MATH 215', name: 'Object-Oriented Math', reasons: ['Mathematics Minor'] },
    ]);
  });

  it('is empty for a course that meets no remaining requirement, or no input', () => {
    expect(requirementAlternatives({ courseCode: 'ARTS 100', degreeProgress, coreProgress })).toEqual({
      alternatives: [], requiredBy: [],
    });
    expect(requirementAlternatives()).toEqual({ alternatives: [], requiredBy: [] });
  });
});

describe('rankAlternatives', () => {
  it('puts the course least likely to be full first, then one with a section that fits', () => {
    const ranked = rankAlternatives([
      { code: 'A 100', risk: { level: 'full' }, openFitCount: 3 },
      { code: 'B 100', risk: { level: 'open' }, openFitCount: 0 },
      { code: 'C 100', risk: { level: 'open' }, openFitCount: 2 },
      { code: 'D 100', risk: null, openFitCount: 1 },
      { code: 'E 100', risk: { level: 'tight' }, openFitCount: 1 },
      { code: 'F 100', risk: { level: 'open' }, openFitCount: null },
    ]);
    expect(ranked.map((c) => c.code)).toEqual(['C 100', 'F 100', 'B 100', 'D 100', 'E 100', 'A 100']);
  });

  it('breaks ties by course code and does not change the input', () => {
    const input = [{ code: 'Z 1', risk: null }, { code: 'A 1', risk: null }];
    expect(rankAlternatives(input).map((c) => c.code)).toEqual(['A 1', 'Z 1']);
    expect(input.map((c) => c.code)).toEqual(['Z 1', 'A 1']);
    expect(rankAlternatives(null)).toEqual([]);
  });
});
