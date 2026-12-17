// BackupsPanel.test.js — "See backups": other open sections of the same
// course that fit the schedule, then other courses for the same requirement.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('../firestore-data', () => ({
  fetchSchedule: jest.fn(),
  getSectionsByClassNumbers: jest.fn(),
  getSectionsForCourses: jest.fn(),
  fetchDegreeProgress: jest.fn(),
  fetchUserCoreProgress: jest.fn(),
  fetchCourseDetail: jest.fn(),
  fetchFastestFilling: jest.fn(async () => []),
}));

const mockContext = {
  user: { uid: 'u1', isAnonymous: false },
  classYear: 'Sophomore', isHonors: false, isAthlete: false,
  selectedProgram: { id: 12, name: 'Computer Science', school: 'CAS' },
  selectedProgram2: null, selectedMinors: [],
};
jest.mock('../AppContext', () => ({ useAppContext: () => mockContext }));

import BackupsPanel from '../components/BackupsPanel';
import {
  fetchSchedule, getSectionsByClassNumbers, getSectionsForCourses,
  fetchDegreeProgress, fetchUserCoreProgress, fetchCourseDetail,
} from '../firestore-data';
import { __resetWindowStoreForTests } from '../registration-window-store';
import { __resetWindowRiskCacheForTests } from '../use-window-risk';

// March 2027: the next registration is Fall 2027, and a sophomore's estimated
// slot is Wed Apr 14, 2027 at 4 PM.
const NOW = new Date(2027, 2, 1, 9, 0);
const TERM = { code: '1276', label: 'Fall 2027' };

const sec = (code, sectionNumber, classNumber, days, start, end, over = {}) => {
  const [subject, catalog_number] = code.split(' ');
  return {
    subject, catalog_number, section_number: sectionNumber, class_number: classNumber,
    title: over.title || '', instructor: over.instructor || '',
    meeting_days: days, meeting_time_start: start, meeting_time_end: end,
    status: 'Open', enrollment_cap: 30, enrollment_total: 10, ...over,
  };
};

// On the schedule: PHIL 181 section 001 (MoWeFr 9) and MATH 162 (MoWeFr 10).
const PHIL_001 = sec('PHIL 181', '001', '1', 'MoWeFr', '9:00AM', '9:50AM');
const MATH_162 = sec('MATH 162', '001', '9', 'MoWeFr', '10:00AM', '10:50AM');
const PHIL_SECTIONS = [
  PHIL_001,
  sec('PHIL 181', '002', '2', 'TuTh', '11:30AM', '12:45PM', { enrollment_total: 27, instructor: 'A. Rivera' }),
  sec('PHIL 181', '003', '3', 'MoWeFr', '10:00AM', '10:50AM'), // clashes with MATH 162
  sec('PHIL 181', '004', '4', 'TuTh', '1:00PM', '2:15PM', { status: 'Closed' }),
];

const CORE = {
  areas: [{
    name: 'Ethics', status: 'incomplete',
    courseOptions: [
      { course_code: 'PHIL 181' }, { course_code: 'THEO 185' },
      { course_code: 'PHIL 182' }, { course_code: 'PHIL 284' },
    ],
  }],
};
const DEGREE = {
  program: { name: 'Computer Science' },
  remaining: [{ code: 'COMP 271', name: 'Data Structures' }],
};

// Fall 2026 history. PHIL 182 was 90% full the Tuesday morning of registration
// week (before a sophomore's Wednesday slot); THEO 185 took another week.
const FILL = {
  'PHIL 182': { term_code: '1266', class: 'day1-2', date_at_90: '2026-04-14', final_pct: 99, cap_changed: false },
  'THEO 185': { term_code: '1266', class: 'steady', date_at_90: '2026-04-23', final_pct: 93, cap_changed: false },
  'PHIL 284': null,
};

const renderPanel = (props = {}) => render(
  <BackupsPanel
    visible
    course={{ code: 'PHIL 181', name: 'Ethics' }}
    sections={PHIL_SECTIONS}
    term={TERM}
    onClose={jest.fn()}
    {...props}
  />
);

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.setSystemTime(NOW);
  jest.clearAllMocks();
  __resetWindowStoreForTests();
  __resetWindowRiskCacheForTests();
  mockContext.user = { uid: 'u1', isAnonymous: false };
  mockContext.selectedProgram = { id: 12, name: 'Computer Science', school: 'CAS' };

  fetchSchedule.mockResolvedValue({ section_ids: ['1', '9'] });
  getSectionsByClassNumbers.mockResolvedValue([PHIL_001, MATH_162]);
  fetchDegreeProgress.mockResolvedValue(DEGREE);
  fetchUserCoreProgress.mockResolvedValue(CORE);
  fetchCourseDetail.mockImplementation(async (code) => ({ code, fill_stats: FILL[code] ?? null }));
  getSectionsForCourses.mockResolvedValue({
    'THEO 185': [sec('THEO 185', '001', '20', 'TuTh', '2:30PM', '3:45PM', { title: 'Christian Ethics' })],
    'PHIL 182': [
      sec('PHIL 182', '001', '30', 'TuTh', '8:30AM', '9:45AM', { title: 'Social and Political Philosophy' }),
      sec('PHIL 182', '002', '31', 'MoWe', '2:45PM', '4:00PM', { title: 'Social and Political Philosophy' }),
    ],
    // Its only section clashes with MATH 162, so it is not a usable backup.
    'PHIL 284': [sec('PHIL 284', '001', '40', 'MoWeFr', '10:00AM', '10:50AM', { title: 'Health Care Ethics' })],
  });
});

afterEach(() => {
  jest.useRealTimers();
});

describe('another section of the same course', () => {
  it('lists open sections that clear the rest of the schedule', async () => {
    await renderPanel();
    await waitFor(() => expect(screen.getByText('Section 002')).toBeTruthy());
    expect(screen.getByText('TuTh 11:30AM to 12:45PM')).toBeTruthy();
    expect(screen.getByText('A. Rivera')).toBeTruthy();
    expect(screen.getByText('3 seats open')).toBeTruthy();
    // 001 is already on the schedule, 003 clashes with MATH 162, 004 is closed.
    expect(screen.queryByText('Section 001')).toBeNull();
    expect(screen.queryByText('Section 003')).toBeNull();
    expect(screen.queryByText('Section 004')).toBeNull();
  });

  it('says so when nothing else fits', async () => {
    await renderPanel({ sections: [PHIL_001, PHIL_SECTIONS[2], PHIL_SECTIONS[3]] });
    await waitFor(() =>
      expect(screen.getByText('No other open section of PHIL 181 fits your schedule.')).toBeTruthy()
    );
  });

  it('reads the sections itself when the caller has none', async () => {
    getSectionsForCourses.mockImplementation(async (_term, codes) =>
      (codes.length === 1 && codes[0] === 'PHIL 181' ? { 'PHIL 181': PHIL_SECTIONS } : {}));
    await renderPanel({ sections: null });
    await waitFor(() => expect(screen.getByText('Section 002')).toBeTruthy());
    expect(getSectionsForCourses).toHaveBeenCalledWith('1276', ['PHIL 181']);
  });

  it('still lists open sections when the schedule could not be read, and says they are unchecked', async () => {
    fetchSchedule.mockRejectedValue(new Error('offline'));
    await renderPanel();
    await waitFor(() => expect(screen.getByText("Couldn't load your schedule")).toBeTruthy());
    expect(screen.getByText('Section 003')).toBeTruthy(); // open, fit unknown

    fetchSchedule.mockResolvedValue({ section_ids: ['1', '9'] });
    await fireEvent.press(screen.getByRole('button', { name: 'Try again loading your schedule' }));
    await waitFor(() => expect(screen.queryByText("Couldn't load your schedule")).toBeNull());
    await waitFor(() => expect(screen.queryByText('Section 003')).toBeNull());
  });
});

describe('another course for the same requirement', () => {
  it('ranks usable backups: least likely to be full first, and drops courses with no section that fits', async () => {
    await renderPanel();
    await waitFor(() => expect(screen.getByText('THEO 185')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Likely full')).toBeTruthy());

    const codes = screen.getAllByText(/^(THEO 185|PHIL 182|PHIL 284)$/).map((n) => n.props.children);
    expect(codes).toEqual(['THEO 185', 'PHIL 182']); // PHIL 284 has no section that fits

    expect(screen.getByText('Christian Ethics')).toBeTruthy(); // name taken from the section
    expect(screen.getAllByText('Core: Ethics')).toHaveLength(2);
    expect(screen.getByText('1 open section fits your schedule')).toBeTruthy();
    expect(screen.getByText('2 open sections fit your schedule')).toBeTruthy();
    expect(screen.getByText('Likely open')).toBeTruthy();
    expect(screen.getByText(/^2 of 3 courses that meet it/)).toBeTruthy();
    expect(getSectionsForCourses).toHaveBeenCalledWith('1276', ['PHIL 182', 'PHIL 284', 'THEO 185']);
  });

  it('opens a backup course when it is tapped', async () => {
    const onOpenCourse = jest.fn();
    await renderPanel({ onOpenCourse });
    await waitFor(() => expect(screen.getByText('THEO 185')).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Open THEO 185, Christian Ethics' }));
    expect(onOpenCourse).toHaveBeenCalledWith({ code: 'THEO 185', name: 'Christian Ethics' });
  });

  it('says a required course has no substitute', async () => {
    await renderPanel({ course: { code: 'COMP 271', name: 'Data Structures' }, sections: [] });
    await waitFor(() =>
      expect(screen.getByText(/COMP 271 is required for Computer Science, so no other course can stand in/)).toBeTruthy()
    );
  });

  it('says when the course meets no open requirement', async () => {
    await renderPanel({ course: { code: 'ARTS 100', name: 'Drawing' }, sections: [] });
    await waitFor(() =>
      expect(screen.getByText(/ARTS 100 does not match a requirement you still have open/)).toBeTruthy()
    );
  });

  it('says when none of the other courses has a usable section', async () => {
    getSectionsForCourses.mockResolvedValue({ 'THEO 185': [], 'PHIL 182': [], 'PHIL 284': [] });
    await renderPanel();
    await waitFor(() =>
      expect(screen.getByText(
        'None of the 3 other courses for this requirement has an open section that fits your schedule.'
      )).toBeTruthy()
    );
  });

  it('before the term is posted, lists the courses by fill risk and says fit is unchecked', async () => {
    getSectionsForCourses.mockResolvedValue({ 'THEO 185': [], 'PHIL 182': [], 'PHIL 284': [] });
    await renderPanel({ sections: [] });
    await waitFor(() => expect(screen.getByText('PHIL 181 has no sections listed for Fall 2027 yet.')).toBeTruthy());
    await waitFor(() => expect(screen.getByText('Likely full')).toBeTruthy());
    const codes = screen.getAllByText(/^(THEO 185|PHIL 182|PHIL 284)$/).map((n) => n.props.children);
    expect(codes).toEqual(['THEO 185', 'PHIL 284', 'PHIL 182']); // open, no history, likely full
    expect(screen.getByText(/Fall 2027 sections are not posted yet, so open seats and fit are not checked\./)).toBeTruthy();
  });

  it('reports a failed requirements read and retries it', async () => {
    fetchDegreeProgress.mockResolvedValueOnce(null);
    await renderPanel();
    await waitFor(() => expect(screen.getByText("Couldn't load your requirements")).toBeTruthy());
    await fireEvent.press(screen.getByRole('button', { name: 'Try again loading your requirements' }));
    await waitFor(() => expect(screen.getByText('THEO 185')).toBeTruthy());
  });

  it('asks for a major before it can suggest courses', async () => {
    mockContext.selectedProgram = { id: 'undecided', name: 'Undecided' };
    await renderPanel();
    await waitFor(() =>
      expect(screen.getByText('Choose a major in Profile to see courses that meet the same requirement.')).toBeTruthy()
    );
    expect(fetchDegreeProgress).not.toHaveBeenCalled();
  });

  it('asks a signed-out visitor to sign in, and still shows open sections', async () => {
    mockContext.user = { uid: 'anon', isAnonymous: true };
    await renderPanel();
    await waitFor(() =>
      expect(screen.getByText('Sign in to see courses that meet the same requirement.')).toBeTruthy()
    );
    expect(fetchSchedule).not.toHaveBeenCalled();
    // No schedule to check against: every open section is listed.
    expect(screen.getByText('Section 003')).toBeTruthy();
  });
});

it('Back closes the panel', async () => {
  const onClose = jest.fn();
  await renderPanel({ onClose });
  await fireEvent.press(screen.getByRole('button', { name: 'Back' }));
  expect(onClose).toHaveBeenCalledTimes(1);
});
