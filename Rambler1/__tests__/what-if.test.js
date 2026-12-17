// what-if.test.js — What If: looking at a program changes nothing, and the
// button that does change the major names what it replaces.
// RNTL v14: render() and fireEvent are ASYNC — always await them.
import React from 'react';
import { render, screen, fireEvent, waitFor } from '@testing-library/react-native';
import { takesLine, remainingLines, switchPlan, MAX_MINORS } from '../what-if';

// ---- the words ------------------------------------------------------------------
describe('takesLine', () => {
  test('a program that fits says how much is left and that it fits', () => {
    expect(takesLine({ remaining: 6, impact: { fitsTimeline: true, addedSemesters: 0 } }))
      .toBe('6 requirements left after your completed and planned courses. That fits the semesters you have left.');
  });
  test('a program that does not fit says how many more semesters', () => {
    expect(takesLine({ remaining: 14, impact: { fitsTimeline: false, addedSemesters: 2 } }))
      .toBe('14 requirements left after your completed and planned courses. At a full load that is about 2 more semesters than you have left.');
    expect(takesLine({ remaining: 9, impact: { fitsTimeline: false, addedSemesters: 0 } }))
      .toMatch(/about 1 more semester than you have left\.$/);
  });
  test('one requirement is singular, and none says it is covered', () => {
    expect(takesLine({ remaining: 1, impact: { fitsTimeline: true } })).toMatch(/^1 requirement left/);
    expect(takesLine({ remaining: 0, impact: { fitsTimeline: true } })).toMatch(/You have already covered it\.$/);
  });
  test('a program with no requirements loaded says it is unknown, not zero', () => {
    expect(takesLine({ unknown: true })).toBe("This program's requirements aren't loaded yet, so what it would take is unknown.");
    expect(takesLine(null)).toMatch(/unknown\.$/);
  });
});

describe('remainingLines', () => {
  test('a required course is its code', () => {
    expect(remainingLines([{ code: 'PHIL 181' }, { code: 'PHIL 182' }]))
      .toEqual([{ key: 'course:PHIL 181', text: 'PHIL 181' }, { key: 'course:PHIL 182', text: 'PHIL 182' }]);
  });
  test('a "choose" group is one line with its options, not one line each', () => {
    expect(remainingLines([
      { code: 'MATH 131', choice_group: 2, choice_note: 'Choose 1 of the following:' },
      { code: 'PHIL 181' },
      { code: 'MATH 161', choice_group: 2, choice_note: 'Choose 1 of the following:' },
    ])).toEqual([
      { key: 'choice:2', text: 'Choose 1 of the following: MATH 131, MATH 161' },
      { key: 'course:PHIL 181', text: 'PHIL 181' },
    ]);
  });
  test('an "any course" requirement is its description', () => {
    expect(remainingLines([{ code: 'Any PHIL 300+', name: 'Any PHIL course at the 300 level or above', is_placeholder: true }]))
      .toEqual([{ key: 'any:0', text: 'Any PHIL course at the 300 level or above' }]);
  });
  test('nothing left is no lines, not a crash', () => {
    for (const v of [null, undefined, [], [null, 'x', {}]]) expect(remainingLines(v)).toEqual([]);
  });
});

describe('switchPlan', () => {
  const CS = { id: 'cs', name: 'Computer Science' };
  const PHIL = { id: 'phil', name: 'Philosophy' };
  const MATH = { id: 'math', name: 'Mathematics' };

  test('changing major names the major it replaces, everywhere', () => {
    const plan = switchPlan({ mode: 'change', program: PHIL, selectedProgram: CS });
    expect(plan.button).toBe('Switch major to Philosophy');
    expect(plan.effect).toBe('This replaces Computer Science as your major.');
    expect(plan.confirmTitle).toBe('Switch major?');
    expect(plan.confirmMessage).toBe('Philosophy replaces Computer Science as your major. Your completed and planned courses stay as they are.');
    expect(plan.confirmButton).toBe('Switch major');
    expect(plan.done).toBe('Philosophy is now your major.');
    expect(plan.blocked).toBeNull();
  });

  test('an undecided student, or one with no major, replaces nothing', () => {
    for (const current of [null, undefined, { id: 'undecided', name: 'Undecided' }]) {
      const plan = switchPlan({ mode: 'change', program: PHIL, selectedProgram: current });
      expect(plan.effect).toBe('This makes Philosophy your major.');
      expect(plan.confirmMessage).toMatch(/^Philosophy becomes your major\./);
    }
  });

  test('a second major is added when there is none, and says the first stays', () => {
    const plan = switchPlan({ mode: 'add2', program: MATH, selectedProgram: CS, selectedProgram2: null });
    expect(plan.button).toBe('Add Mathematics as a second major');
    expect(plan.effect).toBe('Your first major stays as it is.');
    expect(plan.confirmTitle).toBe('Add second major?');
  });

  test('a second major that is already there is replaced, and named', () => {
    const plan = switchPlan({ mode: 'add2', program: MATH, selectedProgram: CS, selectedProgram2: PHIL });
    expect(plan.button).toBe('Replace second major with Mathematics');
    expect(plan.effect).toBe('This replaces Philosophy as your second major. Your first major stays.');
    expect(plan.confirmTitle).toBe('Replace second major?');
    expect(plan.confirmButton).toBe('Replace second major');
  });

  test('a minor is added, and nothing is replaced', () => {
    const plan = switchPlan({ mode: 'minor', program: PHIL, selectedMinors: [MATH] });
    expect(plan.button).toBe('Add Philosophy as a minor');
    expect(plan.effect).toBe('Your majors and other minors stay as they are.');
    expect(plan.blocked).toBeNull();
    expect(plan.done).toBe('Philosophy is now one of your minors.');
  });

  test('at the minor limit there is a reason and no way through', () => {
    const three = Array.from({ length: MAX_MINORS }, (_, i) => ({ id: `m${i}`, name: `Minor ${i}` }));
    expect(switchPlan({ mode: 'minor', program: PHIL, selectedMinors: three }).blocked)
      .toBe('You already have 3 minors, which is the most you can have here.');
  });

  test('no line has an em dash, and "Add anyway" is gone', () => {
    for (const mode of ['change', 'add2', 'minor']) {
      const plan = switchPlan({ mode, program: PHIL, selectedProgram: CS, selectedProgram2: MATH, selectedMinors: [] });
      const all = Object.values(plan).filter((v) => typeof v === 'string').join(' ');
      expect(all).not.toMatch(/—/);
      expect(all).not.toMatch(/Add anyway/);
    }
  });
});

// ---- the explorer -----------------------------------------------------------------
const MAJORS = [
  { id: 'cs', name: 'Computer Science', degree: 'BS' },
  { id: 'phil', name: 'Philosophy', degree: 'BA' },
  { id: 'math', name: 'Mathematics', degree: 'BS' },
];
const REQS = {
  phil: [
    { code: 'PHIL 181', requirement_type: 'required', credits: 3 },
    { code: 'PHIL 182', requirement_type: 'required', credits: 3 },
    { code: 'PHIL 274', requirement_type: 'choice', choice_group: 1, choose_count: 1, credits: 3 },
    { code: 'PHIL 277', requirement_type: 'choice', choice_group: 1, choose_count: 1, credits: 3 },
  ],
  math: [], // no requirements loaded
};
const mockSave = jest.fn();
jest.mock('../firestore-data', () => ({
  fetchPrograms: jest.fn(async () => MAJORS),
  fetchProgramRequirementRowsLean: jest.fn(async (id) => REQS[id] || []),
  saveUserProfile: (...a) => mockSave(...a),
}));
jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
// The confirmation: recorded; a test presses the button it wants.
jest.mock('../alert', () => jest.fn());

const mockCtx = {};
jest.mock('../AppContext', () => ({ useAppContext: () => mockCtx }));

import WhatIfModal from '../components/WhatIfModal';
import showAlert from '../alert';

const mockOnClose = jest.fn();
const open = () => render(
  <WhatIfModal visible asScreen onClose={mockOnClose} baseRemainingCount={0} semestersLeft={4} plans={{}} />
);
const pressConfirm = async (label) => {
  const buttons = showAlert.mock.calls[showAlert.mock.calls.length - 1][2];
  await buttons.find((b) => b.text === label).onPress();
};

beforeEach(() => {
  jest.clearAllMocks();
  mockSave.mockResolvedValue(true);
  Object.assign(mockCtx, {
    user: { uid: 'u1' },
    selectedCourses: [{ code: 'PHIL 181' }],
    selectedProgram: MAJORS[0], setSelectedProgram: jest.fn(),
    selectedProgram2: null, setSelectedProgram2: jest.fn(),
    selectedMinors: [], setSelectedMinors: jest.fn(),
    profileStatus: 'ready', retryProfileRestore: jest.fn(),
  });
});

describe('the What If explorer', () => {
  test('tapping a program shows what it would take and what is left, and changes nothing', async () => {
    await open();
    await fireEvent.press(await screen.findByLabelText('See what Philosophy would take'));
    expect(screen.getByText('Philosophy (BA)')).toBeTruthy();
    expect(screen.getByText('2 requirements left after your completed and planned courses. That fits the semesters you have left.')).toBeTruthy();
    expect(screen.getByText('What is left')).toBeTruthy();
    expect(screen.getByText('PHIL 182')).toBeTruthy();
    expect(screen.getByText('Choose 1 of the following: PHIL 274, PHIL 277')).toBeTruthy();
    expect(screen.queryByText('PHIL 181')).toBeNull(); // already completed
    expect(showAlert).not.toHaveBeenCalled();
    expect(mockSave).not.toHaveBeenCalled();
    expect(mockCtx.setSelectedProgram).not.toHaveBeenCalled();
  });

  test('the change is its own button, and names the major it replaces', async () => {
    await open();
    await fireEvent.press(await screen.findByLabelText('See what Philosophy would take'));
    expect(screen.getByText('This replaces Computer Science as your major.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Switch major to Philosophy'));
    expect(showAlert).toHaveBeenCalledWith(
      'Switch major?',
      'Philosophy replaces Computer Science as your major. Your completed and planned courses stay as they are.',
      expect.any(Array),
    );
    expect(mockSave).not.toHaveBeenCalled(); // not until the confirmation is pressed
  });

  test('cancelling the confirmation changes nothing', async () => {
    await open();
    await fireEvent.press(await screen.findByLabelText('See what Philosophy would take'));
    await fireEvent.press(screen.getByLabelText('Switch major to Philosophy'));
    const cancel = showAlert.mock.calls[0][2].find((b) => b.style === 'cancel');
    expect(cancel).toBeTruthy();
    expect(mockSave).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Switch major to Philosophy')).toBeTruthy();
  });

  test('confirming saves it, says so, and the explorer stays open', async () => {
    await open();
    await fireEvent.press(await screen.findByLabelText('See what Philosophy would take'));
    await fireEvent.press(screen.getByLabelText('Switch major to Philosophy'));
    await pressConfirm('Switch major');
    await screen.findByText('Philosophy is now your major.');
    expect(mockSave).toHaveBeenCalledWith('u1', { selectedProgramId: 'phil' });
    expect(mockCtx.setSelectedProgram).toHaveBeenCalledWith(MAJORS[1]);
    expect(mockOnClose).not.toHaveBeenCalled();
    expect(screen.queryByLabelText('Switch major to Philosophy')).toBeNull(); // done: no button to press twice
    // Back to the list: still there to compare, without the one just chosen.
    await fireEvent.press(screen.getByLabelText('Back to all majors'));
    expect(screen.getByLabelText('See what Mathematics would take')).toBeTruthy();
    expect(screen.queryByLabelText('See what Philosophy would take')).toBeNull();
  });

  test('a save that fails says so and leaves the button', async () => {
    mockSave.mockResolvedValue(null);
    await open();
    await fireEvent.press(await screen.findByLabelText('See what Philosophy would take'));
    await fireEvent.press(screen.getByLabelText('Switch major to Philosophy'));
    await pressConfirm('Switch major');
    await waitFor(() => expect(showAlert).toHaveBeenLastCalledWith('Save failed', expect.any(String)));
    expect(mockCtx.setSelectedProgram).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Switch major to Philosophy')).toBeTruthy();
  });

  test('a program with no requirements loaded says what it would take is unknown', async () => {
    await open();
    await fireEvent.press(await screen.findByLabelText('See what Mathematics would take'));
    expect(screen.getByText("This program's requirements aren't loaded yet, so what it would take is unknown.")).toBeTruthy();
    expect(screen.queryByText('What is left')).toBeNull();
    expect(screen.getByLabelText('Switch major to Mathematics')).toBeTruthy();
  });

  test('a second major that is already there is replaced by name', async () => {
    mockCtx.selectedProgram2 = MAJORS[2]; // Mathematics
    await open();
    await fireEvent.press(await screen.findByRole('tab', { name: 'Add 2nd major' }));
    await fireEvent.press(await screen.findByLabelText('See what Philosophy would take'));
    expect(screen.getByText('This replaces Mathematics as your second major. Your first major stays.')).toBeTruthy();
    await fireEvent.press(screen.getByLabelText('Replace second major with Philosophy'));
    await pressConfirm('Replace second major');
    await screen.findByText('Philosophy is now your second major.');
    expect(mockSave).toHaveBeenCalledWith('u1', { selectedProgram2Id: 'phil' });
  });

  test('with a profile that has not loaded, nothing is changed', async () => {
    mockCtx.profileStatus = 'loading';
    await open();
    await fireEvent.press(await screen.findByLabelText('See what Philosophy would take'));
    await fireEvent.press(screen.getByLabelText('Switch major to Philosophy'));
    expect(showAlert).toHaveBeenCalledWith("Couldn't load your profile", expect.any(String));
    expect(mockSave).not.toHaveBeenCalled();
  });

  test('changing the kind of program goes back to the list', async () => {
    await open();
    await fireEvent.press(await screen.findByLabelText('See what Philosophy would take'));
    await fireEvent.press(screen.getByRole('tab', { name: 'Add 2nd major' }));
    expect(screen.queryByLabelText('Switch major to Philosophy')).toBeNull();
    expect(await screen.findByLabelText('See what Philosophy would take')).toBeTruthy();
  });
});
