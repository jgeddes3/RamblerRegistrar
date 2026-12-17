// schedule-generator.test.js — pure-logic tests, no react/firebase.
import {
  generateSchedules,
  scoreSchedule,
  sectionFilterReason,
  personalizationAdjust,
  formatMinutes,
  WEIGHTS,
  PERSONAL_WEIGHTS,
  PERSONAL_CLAMP,
} from '../schedule-generator';

// --- fixtures ----------------------------------------------------------------
let nextClassNum = 1000;
function sec(subject, catalog, sectionNumber, days, start, end, extra = {}) {
  return {
    class_number: String(nextClassNum++),
    subject,
    catalog_number: catalog,
    section_number: sectionNumber,
    title: `${subject} ${catalog}`,
    status: 'Open',
    building: 'Cuneo Hall',
    meeting_days: days,
    meeting_time_start: start,
    meeting_time_end: end,
    ...extra,
  };
}

beforeEach(() => { nextClassNum = 1000; });

const noWalk = () => 0;

// --- sectionFilterReason -------------------------------------------------------
describe('sectionFilterReason', () => {
  test('removed sections always rejected', () => {
    const s = sec('COMP', '170', '001', 'MoWeFr', '9:20AM', '10:10AM', { status: 'removed' });
    expect(sectionFilterReason(s, {})).toBe('no longer offered');
    expect(sectionFilterReason(s, { openOnly: false })).toBe('no longer offered');
  });

  test('openOnly (default) rejects Closed and Wait List', () => {
    const closed = sec('COMP', '170', '001', 'MoWeFr', '9:20AM', '10:10AM', { status: 'Closed' });
    const wl = sec('COMP', '170', '002', 'MoWeFr', '9:20AM', '10:10AM', { status: 'Wait List' });
    expect(sectionFilterReason(closed, {})).toBe('not open');
    expect(sectionFilterReason(wl, {})).toBe('not open');
    expect(sectionFilterReason(closed, { openOnly: false })).toBeNull();
  });

  test('earliestStart / latestEnd / freeDays', () => {
    const early = sec('COMP', '170', '001', 'MoWeFr', '8:15AM', '9:05AM');
    const late = sec('COMP', '170', '002', 'MoWeFr', '6:00PM', '8:30PM');
    const friday = sec('COMP', '170', '003', 'MoWeFr', '10:25AM', '11:15AM');
    expect(sectionFilterReason(early, { earliestStart: 9 * 60 })).toBe('starts too early');
    expect(sectionFilterReason(late, { latestEnd: 17 * 60 })).toBe('ends too late');
    expect(sectionFilterReason(friday, { freeDays: ['Fr'] })).toBe('meets on Fr');
    expect(sectionFilterReason(friday, { freeDays: ['Sa'] })).toBeNull();
  });

  test('TBA (no patterns) passes time filters', () => {
    const tba = sec('COMP', '170', '700N', 'TBA', '', '');
    expect(sectionFilterReason(tba, { earliestStart: 9 * 60, freeDays: ['Fr'] })).toBeNull();
  });
});

// --- generateSchedules: correctness -------------------------------------------
describe('generateSchedules', () => {
  test('picks one section per course, never overlapping', () => {
    const comp1 = sec('COMP', '170', '001', 'MoWeFr', '9:20AM', '10:10AM');
    const comp2 = sec('COMP', '170', '002', 'MoWeFr', '10:25AM', '11:15AM');
    const math1 = sec('MATH', '131', '001', 'MoWeFr', '9:20AM', '10:10AM'); // clashes comp1
    const { candidates, notes } = generateSchedules({
      courseGroups: [
        { code: 'COMP 170', sections: [comp1, comp2] },
        { code: 'MATH 131', sections: [math1] },
      ],
      walkMinutes: noWalk,
    });
    expect(notes).toEqual([]);
    expect(candidates).toHaveLength(1); // only comp2+math1 fits
    const nums = candidates[0].sections.map((s) => s.class_number).sort();
    expect(nums).toEqual([comp2.class_number, math1.class_number].sort());
  });

  test('impossible combination -> empty, both mutual blockers named', () => {
    const a = sec('COMP', '170', '001', 'MoWeFr', '9:20AM', '10:10AM');
    const b = sec('MATH', '131', '001', 'MoWeFr', '9:20AM', '10:10AM');
    const { candidates, notes } = generateSchedules({
      courseGroups: [
        { code: 'COMP 170', sections: [a] },
        { code: 'MATH 131', sections: [b] },
      ],
    });
    expect(candidates).toEqual([]);
    expect(notes.join(' ')).toMatch(/COMP 170 and MATH 131 each block the rest/);
  });

  test('touching endpoints do not conflict', () => {
    const a = sec('COMP', '170', '001', 'MoWeFr', '9:20AM', '10:10AM');
    const b = sec('MATH', '131', '001', 'MoWeFr', '10:10AM', '11:00AM');
    const { candidates } = generateSchedules({
      courseGroups: [
        { code: 'COMP 170', sections: [a] },
        { code: 'MATH 131', sections: [b] },
      ],
    });
    expect(candidates).toHaveLength(1);
  });

  test('filtered-out course produces a note and is left out', () => {
    const closedOnly = sec('FINC', '345', '001', 'TuTh', '10:00AM', '11:15AM', { status: 'Closed' });
    const open = sec('COMP', '170', '001', 'MoWeFr', '9:20AM', '10:10AM');
    const { candidates, notes } = generateSchedules({
      courseGroups: [
        { code: 'FINC 345', sections: [closedOnly] },
        { code: 'COMP 170', sections: [open] },
      ],
    });
    expect(notes.join(' ')).toMatch(/FINC 345: its only section is blocked by your filters \(not open\)/);
    expect(candidates).toHaveLength(1);
    expect(candidates[0].sections).toHaveLength(1);
  });

  test('locked sections are built around and always included', () => {
    const locked = sec('BIOL', '101', '001', 'MoWeFr', '9:20AM', '10:10AM');
    const clash = sec('COMP', '170', '001', 'MoWeFr', '9:20AM', '10:10AM');
    const fits = sec('COMP', '170', '002', 'MoWeFr', '10:25AM', '11:15AM');
    const { candidates } = generateSchedules({
      courseGroups: [{ code: 'COMP 170', sections: [clash, fits] }],
      lockedSections: [locked],
      walkMinutes: noWalk,
    });
    expect(candidates).toHaveLength(1);
    const nums = candidates[0].sections.map((s) => s.class_number);
    expect(nums).toContain(locked.class_number);
    expect(nums).toContain(fits.class_number);
    expect(nums).not.toContain(clash.class_number);
  });

  test('a picked course already locked is skipped with a note', () => {
    const locked = sec('COMP', '170', '001', 'MoWeFr', '9:20AM', '10:10AM');
    const other = sec('COMP', '170', '002', 'MoWeFr', '10:25AM', '11:15AM');
    const { candidates, notes } = generateSchedules({
      courseGroups: [{ code: 'COMP 170', sections: [locked, other] }],
      lockedSections: [locked],
    });
    expect(notes.join(' ')).toMatch(/already on your schedule/);
    expect(candidates).toEqual([]); // no groups left -> no candidates
  });

  test('compact 2-day candidate outranks spread 4-day candidate', () => {
    // COMP has a TuTh section and a MoWe section; MATH is TuTh only.
    const compTuTh = sec('COMP', '170', '001', 'TuTh', '10:00AM', '11:15AM');
    const compMoWe = sec('COMP', '170', '002', 'MoWe', '10:00AM', '11:15AM');
    const mathTuTh = sec('MATH', '131', '001', 'TuTh', '11:30AM', '12:45PM');
    const { candidates } = generateSchedules({
      courseGroups: [
        { code: 'COMP 170', sections: [compMoWe, compTuTh] },
        { code: 'MATH 131', sections: [mathTuTh] },
      ],
      walkMinutes: noWalk,
    });
    expect(candidates).toHaveLength(2);
    // Winner: everything on Tu/Th (2 days), loser spans Mo/We/Tu/Th (4 days).
    expect(candidates[0].stats.daysOnCampus).toBe(2);
    expect(candidates[1].stats.daysOnCampus).toBe(4);
    expect(candidates[0].score).toBeGreaterThan(candidates[1].score);
    expect(candidates[0].sections.map((s) => s.class_number)).toContain(compTuTh.class_number);
  });

  test('tight walk transfer is penalized', () => {
    // Two candidate pairs, identical times; one pair changes buildings with a
    // 20-minute walk against a 15-minute gap. Single meeting day so exactly
    // one tight transfer is expected.
    const a1 = sec('COMP', '170', '001', 'Mo', '9:00AM', '9:50AM', { building: 'Cuneo Hall' });
    const a2 = sec('COMP', '170', '002', 'Mo', '9:00AM', '9:50AM', { building: 'Far Hall' });
    const b1 = sec('MATH', '131', '001', 'Mo', '10:05AM', '10:55AM', { building: 'Cuneo Hall' });
    const walk = (from, to) => (from === to ? 0 : 20);
    const { candidates } = generateSchedules({
      courseGroups: [
        { code: 'COMP 170', sections: [a2, a1] },
        { code: 'MATH 131', sections: [b1] },
      ],
      walkMinutes: walk,
    });
    expect(candidates).toHaveLength(2);
    expect(candidates[0].stats.tightGaps).toHaveLength(0);
    expect(candidates[1].stats.tightGaps).toHaveLength(1);
    expect(candidates[0].score - candidates[1].score).toBe(-WEIGHTS.TIGHT_GAP);
    expect(candidates[0].sections.map((s) => s.class_number)).toContain(a1.class_number);
  });

  test('limit caps the returned candidates', () => {
    const groups = [{
      code: 'COMP 170',
      sections: [
        sec('COMP', '170', '001', 'Mo', '9:00AM', '9:50AM'),
        sec('COMP', '170', '002', 'Tu', '9:00AM', '9:50AM'),
        sec('COMP', '170', '003', 'We', '9:00AM', '9:50AM'),
      ],
    }];
    const { candidates } = generateSchedules({ courseGroups: groups, limit: 2 });
    expect(candidates).toHaveLength(2);
  });

  test('step budget truncates gracefully with a note', () => {
    const many = (subj) => ({
      code: `${subj} 100`,
      sections: Array.from({ length: 10 }, (_, i) =>
        sec(subj, '100', String(i), 'Mo', `${(i % 9) + 1}:00AM`, `${(i % 9) + 1}:50AM`)),
    });
    const { candidates, notes } = generateSchedules({
      courseGroups: [many('AAAA'), many('BBBB'), many('CCCC')],
      stepBudget: 20,
    });
    expect(notes.join(' ')).toMatch(/first few hundred/);
    expect(candidates.length).toBeGreaterThan(0);
  });

  test('deterministic output for identical input', () => {
    const build = () => {
      nextClassNum = 5000;
      return [
        { code: 'COMP 170', sections: [sec('COMP', '170', '001', 'MoWe', '9:00AM', '9:50AM'), sec('COMP', '170', '002', 'TuTh', '9:00AM', '9:50AM')] },
        { code: 'MATH 131', sections: [sec('MATH', '131', '001', 'MoWe', '10:00AM', '10:50AM')] },
      ];
    };
    const r1 = generateSchedules({ courseGroups: build(), walkMinutes: noWalk });
    const r2 = generateSchedules({ courseGroups: build(), walkMinutes: noWalk });
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
  });
});

// --- personalization (F-HI4) ----------------------------------------------------
describe('personalizationAdjust', () => {
  test('missing / empty prefs are a no-op', () => {
    const s = sec('COMP', '170', '001', 'MoWeFr', '9:20AM', '10:10AM');
    expect(personalizationAdjust([s], null)).toEqual({ delta: 0, reasons: [] });
    expect(personalizationAdjust([s], {})).toEqual({ delta: 0, reasons: [] });
    expect(personalizationAdjust([s], {
      timePreference: 'none', weekShape: 'none', classSize: 'none',
      modality: 'none', campus: 'either',
    })).toEqual({ delta: 0, reasons: [] });
  });

  test('total adjustment clamps at PERSONAL_CLAMP', () => {
    const big = Array.from({ length: 10 }, (_, i) =>
      sec('COMP', String(100 + i), '001', 'Mo', '9:00AM', '9:50AM', { enrollment_cap: 100 }));
    const { delta } = personalizationAdjust(big, { classSize: 'small' });
    expect(delta).toBe(-PERSONAL_CLAMP);
  });

  test('modality pref scores In Person vs Online sections', () => {
    const inPerson = sec('COMP', '170', '001', 'Mo', '9:00AM', '9:50AM', { instruction_mode: 'In Person' });
    const online = sec('MATH', '131', '001', 'Tu', '9:00AM', '9:50AM', { instruction_mode: 'Online' });
    const { delta, reasons } = personalizationAdjust([inPerson, online], { modality: 'in-person' });
    expect(delta).toBe(PERSONAL_WEIGHTS.MODALITY_MATCH + PERSONAL_WEIGHTS.MODALITY_MISS);
    expect(reasons).toHaveLength(2);
  });

  test('campus pref skipped when sectionCampus is absent or throws', () => {
    const s = sec('COMP', '170', '001', 'Mo', '9:00AM', '9:50AM', { building: 'Cuneo Hall' });
    expect(personalizationAdjust([s], { campus: 'lsc' })).toEqual({ delta: 0, reasons: [] });
    const boom = () => { throw new Error('no buildings'); };
    expect(personalizationAdjust([s], { campus: 'lsc' }, boom)).toEqual({ delta: 0, reasons: [] });
  });
});

describe('generateSchedules personalization', () => {
  test('early-bird prefs rank the early day above the late one (equal base scores)', () => {
    // Both single-section candidates score an identical base 100; only the
    // 4:30 PM end violates the early-bird pref. Late section inserted first
    // so v1 order (insertion tiebreak) is the mirror of the personalized one.
    const build = () => {
      nextClassNum = 8000;
      return [{
        code: 'COMP 170',
        sections: [
          sec('COMP', '170', '001', 'Mo', '4:30PM', '5:20PM'),
          sec('COMP', '170', '002', 'Mo', '1:00PM', '1:50PM'),
        ],
      }];
    };
    const v1 = generateSchedules({ courseGroups: build(), walkMinutes: noWalk });
    expect(v1.candidates[0].score).toBe(v1.candidates[1].score);
    expect(v1.candidates[0].sections[0].meeting_time_start).toBe('4:30PM');
    expect(v1.candidates[0].stats.personalization).toBeUndefined();

    const v2 = generateSchedules({
      courseGroups: build(), walkMinutes: noWalk,
      schedulingPrefs: { timePreference: 'early' },
    });
    expect(v2.candidates[0].sections[0].meeting_time_start).toBe('1:00PM');
    expect(v2.candidates[0].stats.personalization).toEqual({ applied: true, delta: 0, reasons: [] });
    expect(v2.candidates[1].stats.personalization.delta).toBe(PERSONAL_WEIGHTS.TIME_DAY);
    expect(v2.candidates[1].stats.personalization.reasons.join(' ')).toMatch(/ends after 4 PM/);
  });

  test('weekShape mwf promotes the MoWe pick over the TuTh pick', () => {
    const build = () => {
      nextClassNum = 8100;
      return [{
        code: 'COMP 170',
        sections: [
          sec('COMP', '170', '001', 'TuTh', '10:00AM', '11:15AM'),
          sec('COMP', '170', '002', 'MoWe', '10:00AM', '11:15AM'),
        ],
      }];
    };
    const v1 = generateSchedules({ courseGroups: build(), walkMinutes: noWalk });
    expect(v1.candidates[0].sections[0].meeting_days).toBe('TuTh');

    const v2 = generateSchedules({
      courseGroups: build(), walkMinutes: noWalk,
      schedulingPrefs: { weekShape: 'mwf' },
    });
    expect(v2.candidates[0].sections[0].meeting_days).toBe('MoWe');
    // Mirror image: tuth flips the order back.
    const v3 = generateSchedules({
      courseGroups: build(), walkMinutes: noWalk,
      schedulingPrefs: { weekShape: 'tuth' },
    });
    expect(v3.candidates[0].sections[0].meeting_days).toBe('TuTh');
  });

  test('campus preference demotes cross-campus picks', () => {
    const campusByBuilding = { 'Corboy Law Center': 'WTC', 'Cuneo Hall': 'LSC' };
    const sectionCampus = (s) => campusByBuilding[s.building] || null;
    const build = () => {
      nextClassNum = 8200;
      return [{
        code: 'COMP 170',
        sections: [
          sec('COMP', '170', '001', 'TuTh', '10:00AM', '11:15AM', { building: 'Corboy Law Center' }),
          sec('COMP', '170', '002', 'TuTh', '10:00AM', '11:15AM', { building: 'Cuneo Hall' }),
        ],
      }];
    };
    const v1 = generateSchedules({ courseGroups: build(), walkMinutes: noWalk });
    expect(v1.candidates[0].sections[0].building).toBe('Corboy Law Center');

    const v2 = generateSchedules({
      courseGroups: build(), walkMinutes: noWalk,
      schedulingPrefs: { campus: 'lsc' }, sectionCampus,
    });
    expect(v2.candidates[0].sections[0].building).toBe('Cuneo Hall');
    expect(v2.candidates[1].stats.personalization.delta).toBe(PERSONAL_WEIGHTS.CAMPUS_MISS);

    // No callback -> campus scoring skipped, v1 ordering kept, nothing flagged.
    const v3 = generateSchedules({
      courseGroups: build(), walkMinutes: noWalk,
      schedulingPrefs: { campus: 'lsc' },
    });
    expect(v3.candidates[0].sections[0].building).toBe('Corboy Law Center');
    expect(v3.candidates[0].stats.personalization).toBeUndefined();
  });

  test('prefs all "none" leave the output identical to v1', () => {
    const build = () => {
      nextClassNum = 8300;
      return [
        {
          code: 'COMP 170',
          sections: [
            sec('COMP', '170', '001', 'TuTh', '10:00AM', '11:15AM', { enrollment_cap: 19 }),
            sec('COMP', '170', '002', 'MoWe', '2:00PM', '3:15PM', { enrollment_cap: 80 }),
          ],
        },
        { code: 'MATH 131', sections: [sec('MATH', '131', '001', 'TuTh', '11:30AM', '12:45PM')] },
      ];
    };
    const nonePrefs = {
      timePreference: 'none', weekShape: 'none', classSize: 'none',
      modality: 'none', campus: 'either',
    };
    const v1 = generateSchedules({ courseGroups: build(), walkMinutes: noWalk });
    const v2 = generateSchedules({
      courseGroups: build(), walkMinutes: noWalk, schedulingPrefs: nonePrefs,
    });
    expect(JSON.stringify(v2)).toBe(JSON.stringify(v1));
  });

  test('personalized runs stay deterministic across identical inputs', () => {
    const prefs = { timePreference: 'early', weekShape: 'mwf', classSize: 'small' };
    const build = () => {
      nextClassNum = 8400;
      return [
        {
          code: 'COMP 170',
          sections: [
            sec('COMP', '170', '001', 'TuTh', '10:00AM', '11:15AM', { enrollment_cap: 19 }),
            sec('COMP', '170', '002', 'MoWeFr', '4:10PM', '5:00PM', { enrollment_cap: 80 }),
          ],
        },
        { code: 'MATH 131', sections: [sec('MATH', '131', '001', 'Fr', '9:00AM', '9:50AM')] },
      ];
    };
    const r1 = generateSchedules({ courseGroups: build(), walkMinutes: noWalk, schedulingPrefs: prefs });
    const r2 = generateSchedules({ courseGroups: build(), walkMinutes: noWalk, schedulingPrefs: prefs });
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
  });
});

// --- failure diagnostics --------------------------------------------------------
describe('generateSchedules failure diagnostics', () => {
  test('fully filtered-out course note counts sections per reason', () => {
    const late = (n) => sec('FINC', '345', n, 'Mo', '5:00PM', '6:30PM');
    const closed = (n) => sec('FINC', '345', n, 'Mo', '10:00AM', '10:50AM', { status: 'Closed' });
    const ok = sec('COMP', '170', '001', 'Mo', '9:00AM', '9:50AM');
    const { candidates, notes } = generateSchedules({
      courseGroups: [
        { code: 'FINC 345', sections: [late('001'), late('002'), late('003'), closed('004'), closed('005')] },
        { code: 'COMP 170', sections: [ok] },
      ],
      prefs: { latestEnd: 17 * 60 },
    });
    expect(notes.join(' ')).toMatch(
      /FINC 345: all 5 sections blocked by your filters \(3 end too late, 2 not open\)\./
    );
    expect(candidates).toHaveLength(1);
  });

  test('single-course blocker is named first in the notes', () => {
    const a = sec('COMP', '170', '001', 'Mo', '9:00AM', '9:50AM');
    const b = sec('MATH', '131', '001', 'Mo', '10:30AM', '11:20AM');
    const c = sec('PHIL', '130', '001', 'Mo', '9:30AM', '10:45AM'); // clashes both
    const closedOnly = sec('FINC', '345', '001', 'Tu', '9:00AM', '9:50AM', { status: 'Closed' });
    const { candidates, notes } = generateSchedules({
      courseGroups: [
        { code: 'COMP 170', sections: [a] },
        { code: 'MATH 131', sections: [b] },
        { code: 'PHIL 130', sections: [c] },
        { code: 'FINC 345', sections: [closedOnly] },
      ],
    });
    expect(candidates).toEqual([]);
    expect(notes[0]).toMatch(/PHIL 130 is the blocker\. Every one of its sections that passes your filters collides with the rest/);
    expect(notes.join(' ')).toMatch(/FINC 345: its only section is blocked/);
  });

  test('latestEnd relaxation is suggested when it frees a schedule', () => {
    const a = sec('COMP', '170', '001', 'Mo', '9:00AM', '9:50AM');
    const bClash = sec('MATH', '131', '001', 'Mo', '9:00AM', '9:50AM');
    const bLate = sec('MATH', '131', '002', 'Mo', '5:30PM', '6:45PM'); // past the cutoff
    const { candidates, notes } = generateSchedules({
      courseGroups: [
        { code: 'COMP 170', sections: [a] },
        { code: 'MATH 131', sections: [bClash, bLate] },
      ],
      prefs: { latestEnd: 17 * 60 },
    });
    expect(candidates).toEqual([]);
    expect(notes.join(' ')).toMatch(/Relaxing your latest-class filter would free a schedule\./);
  });

  test('freeDays relaxation names the day', () => {
    const a = sec('COMP', '170', '001', 'Mo', '9:00AM', '9:50AM');
    const bClash = sec('MATH', '131', '001', 'Mo', '9:00AM', '9:50AM');
    const bFriday = sec('MATH', '131', '002', 'Fr', '9:00AM', '9:50AM');
    const { candidates, notes } = generateSchedules({
      courseGroups: [
        { code: 'COMP 170', sections: [a] },
        { code: 'MATH 131', sections: [bClash, bFriday] },
      ],
      prefs: { freeDays: ['Fr'] },
    });
    expect(candidates).toEqual([]);
    expect(notes.join(' ')).toMatch(/Allowing classes on Friday would free a schedule\./);
  });

  test('locked section named as the blocker when only its removal helps', () => {
    const locked = sec('PHYS', '101', '001', 'Mo', '9:00AM', '11:30AM');
    const a = sec('COMP', '170', '001', 'Mo', '9:20AM', '10:10AM');
    const b = sec('MATH', '131', '001', 'Mo', '10:25AM', '11:15AM');
    const { candidates, notes } = generateSchedules({
      courseGroups: [
        { code: 'COMP 170', sections: [a] },
        { code: 'MATH 131', sections: [b] },
      ],
      lockedSections: [locked],
    });
    expect(candidates).toEqual([]);
    expect(notes[0]).toMatch(/Your current PHYS 101 section is the blocker\. Every combination collides with it\./);
  });

  test('all-relaxed-still-impossible message, with the overlapping pair named', () => {
    const a = sec('COMP', '170', '001', 'Mo', '9:00AM', '9:50AM');
    const b = sec('MATH', '131', '001', 'Mo', '9:30AM', '10:20AM');
    const c = sec('PHIL', '130', '001', 'Mo', '9:45AM', '10:35AM');
    const { candidates, notes } = generateSchedules({
      courseGroups: [
        { code: 'COMP 170', sections: [a] },
        { code: 'MATH 131', sections: [b] },
        { code: 'PHIL 130', sections: [c] },
      ],
    });
    expect(candidates).toEqual([]);
    expect(notes[0]).toMatch(/Even with every filter relaxed, these courses overlap in every combination/);
    expect(notes[1]).toMatch(/COMP 170 and MATH 131 overlap in every offered combination\./);
  });

  test('diagnostics stay deterministic across runs', () => {
    const build = () => {
      nextClassNum = 7000;
      return [
        { code: 'COMP 170', sections: [sec('COMP', '170', '001', 'Mo', '9:00AM', '9:50AM')] },
        { code: 'MATH 131', sections: [sec('MATH', '131', '001', 'Mo', '9:30AM', '10:20AM')] },
        { code: 'PHIL 130', sections: [sec('PHIL', '130', '001', 'Mo', '9:45AM', '10:35AM')] },
      ];
    };
    const r1 = generateSchedules({ courseGroups: build() });
    const r2 = generateSchedules({ courseGroups: build() });
    expect(JSON.stringify(r1)).toBe(JSON.stringify(r2));
  });
});

// --- scoreSchedule -------------------------------------------------------------
describe('scoreSchedule', () => {
  test('empty schedule scores clean 100 minus nothing', () => {
    const { score, stats } = scoreSchedule([], noWalk);
    expect(score).toBe(100 - 0);
    expect(stats.daysOnCampus).toBe(0);
  });

  test('idle time and extra days reduce the score', () => {
    const tight = [
      sec('A', '1', '001', 'Mo', '9:00AM', '9:50AM'),
      sec('B', '1', '001', 'Mo', '10:00AM', '10:50AM'), // 10-min gap: not idle
    ];
    const spread = [
      sec('A', '1', '001', 'Mo', '9:00AM', '9:50AM'),
      sec('B', '1', '001', 'Tu', '2:00PM', '2:50PM'),
    ];
    const sTight = scoreSchedule(tight, noWalk);
    const sSpread = scoreSchedule(spread, noWalk);
    expect(sTight.stats.idleMinutes).toBe(0);
    expect(sTight.score).toBeGreaterThan(sSpread.score); // extra day penalty
  });

  test('non-open sections are counted and penalized', () => {
    const open = [sec('A', '1', '001', 'Mo', '9:00AM', '9:50AM')];
    const wl = [sec('A', '1', '001', 'Mo', '9:00AM', '9:50AM', { status: 'Wait List' })];
    expect(scoreSchedule(open, noWalk).score - scoreSchedule(wl, noWalk).score)
      .toBe(-WEIGHTS.NON_OPEN_SECTION);
  });

  test('no-lunch day detected; a 30-min window clears it', () => {
    const noLunch = [
      sec('A', '1', '001', 'Mo', '10:00AM', '11:30AM'),
      sec('B', '1', '001', 'Mo', '11:40AM', '1:10PM'),
    ];
    const withLunch = [
      sec('A', '1', '001', 'Mo', '10:00AM', '11:30AM'),
      sec('B', '1', '001', 'Mo', '12:10PM', '1:40PM'),
    ];
    expect(scoreSchedule(noLunch, noWalk).stats.noLunchDays).toBe(1);
    expect(scoreSchedule(withLunch, noWalk).stats.noLunchDays).toBe(0);
  });

  test('TBA sections count as unscheduled and add no day/idle stats', () => {
    const { stats } = scoreSchedule([sec('A', '1', '700N', 'TBA', '', '')], noWalk);
    expect(stats.unscheduledCount).toBe(1);
    expect(stats.daysOnCampus).toBe(0);
  });
});

// --- formatMinutes ---------------------------------------------------------------
describe('formatMinutes', () => {
  test.each([
    [0, '12:00 AM'],
    [9 * 60 + 25, '9:25 AM'],
    [12 * 60, '12:00 PM'],
    [15 * 60 + 35, '3:35 PM'],
    [null, ''],
  ])('%s -> %s', (input, expected) => {
    expect(formatMinutes(input)).toBe(expected);
  });
});

// --- sections with no meeting time ---------------------------------------------
describe('generateSchedules and sections with no meeting time', () => {
  // A high-school section (800, no days, no room) used to win: it never
  // clashes and scoreSchedule takes nothing off for it.
  const timed = () => sec('BIOL', '102', '001', 'MoWeFr', '8:15AM', '9:05AM');
  const untimed = (extra = {}) => sec('BIOL', '102', '800', 'TBA', '', '', { building: 'TBA', ...extra });

  test('a course with a timed section is not given one without a meeting time', () => {
    const { candidates } = generateSchedules({
      courseGroups: [{ code: 'BIOL 102', sections: [untimed(), timed()] }],
      walkMinutes: noWalk,
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].sections[0].section_number).toBe('001');
  });

  test('a course whose sections all lack a meeting time still gets one', () => {
    const { candidates } = generateSchedules({
      courseGroups: [{ code: 'BIOL 396', sections: [sec('BIOL', '396', '15E', 'TBA', '', '', { building: 'TBA' })] }],
      walkMinutes: noWalk,
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].sections[0].section_number).toBe('15E');
  });

  test('a student who wants online classes keeps online sections with no set time', () => {
    const online = sec('BIOL', '102', '201', 'TBA', '', '', { building: 'Online' });
    const run = (modality) => generateSchedules({
      courseGroups: [{ code: 'BIOL 102', sections: [timed(), online, untimed()] }],
      walkMinutes: noWalk,
      schedulingPrefs: { modality },
    }).candidates.map((c) => c.sections[0].section_number);
    expect(run('online')).toEqual(['201', '001']); // the online one first, the high-school one never
    expect(run('mix').sort()).toEqual(['001', '201']);
    expect(run('in-person')).toEqual(['001']);
    expect(run('none')).toEqual(['001']);
  });

  test('when no timed section fits, an untimed one is allowed and the notes say so', () => {
    const locked = sec('CHEM', '102', '001', 'MoWeFr', '8:15AM', '9:05AM');
    const { candidates, notes } = generateSchedules({
      courseGroups: [{ code: 'BIOL 102', sections: [timed(), untimed()] }],
      lockedSections: [locked],
      walkMinutes: noWalk,
    });
    expect(candidates).toHaveLength(1);
    expect(candidates[0].sections.map((s) => s.section_number)).toEqual(['001', '800']);
    expect(notes.join(' ')).toMatch(/these include sections with no meeting time/);
  });

  test('the online preference reads the room, not only the saved mode', () => {
    // Every section used to be saved as "In Person", online rooms included.
    const inRoom = sec('COMP', '170', '001', 'Mo', '9:00AM', '9:50AM', { instruction_mode: 'In Person' });
    const online = sec('MATH', '131', '001', 'Tu', '9:00AM', '9:50AM', { instruction_mode: 'In Person', building: 'Online', room: 'Online' });
    const hybrid = sec('PHIL', '130', '001', 'We', '9:00AM', '9:50AM', { instruction_mode: 'Hybrid' });
    const { delta, reasons } = personalizationAdjust([inRoom, online, hybrid], { modality: 'online' });
    expect(delta).toBe(PERSONAL_WEIGHTS.MODALITY_MATCH + PERSONAL_WEIGHTS.MODALITY_MISS);
    expect(reasons).toEqual(['1 online section', '1 in-person section']);
  });
});
