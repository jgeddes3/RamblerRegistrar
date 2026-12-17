// what-if.js — PURE: the words and the plan behind the What If explorer's
// two steps (components/WhatIfModal.js).
//
// Looking and changing are separate there on purpose. Tapping a program only
// SHOWS what it would take (takesLine, remainingLines). Changing the
// student's real major or minor is a button of its own, and the button, the
// line under it and the confirmation all name what is being replaced
// (switchPlan). Before this, tapping a row and confirming "Add anyway"
// replaced the student's major without ever saying so.

export const MAX_MINORS = 3;

const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const nameOf = (program) => (program && program.name) || '';
const isChosen = (program) => !!program && program.id != null && program.id !== 'undecided';

/**
 * One or two sentences on what a program would take.
 * entry: a row of the sweep, { unknown } or { remaining, impact }.
 */
export function takesLine(entry) {
  if (!entry || entry.unknown) {
    return "This program's requirements aren't loaded yet, so what it would take is unknown.";
  }
  const left = `${count(entry.remaining, 'requirement', 'requirements')} left after your completed and planned courses.`;
  if (entry.remaining === 0) return `${left} You have already covered it.`;
  if (entry.impact && entry.impact.fitsTimeline) return `${left} That fits the semesters you have left.`;
  const n = Math.max(1, (entry.impact && entry.impact.addedSemesters) || 1);
  return `${left} At a full load that is about ${count(n, 'more semester', 'more semesters')} than you have left.`;
}

/**
 * What is left, as lines to read: requirement-progress's `remaining` rows ->
 * [{ key, text }]. A plain course is its code. A "choose N" group is one
 * line with its options. An "any PHIL course" row is its description.
 */
export function remainingLines(remaining) {
  const lines = [];
  const groups = new Map();
  for (const row of Array.isArray(remaining) ? remaining : []) {
    if (!row || typeof row !== 'object') continue;
    if (row.is_placeholder) {
      lines.push({ key: `any:${lines.length}`, text: row.name || row.code || 'An elective' });
    } else if (row.choice_group != null) {
      if (!groups.has(row.choice_group)) {
        const line = { key: `choice:${row.choice_group}`, note: row.choice_note || 'Choose from:', codes: [] };
        groups.set(row.choice_group, line);
        lines.push(line);
      }
      if (row.code) groups.get(row.choice_group).codes.push(row.code);
    } else if (row.code) {
      lines.push({ key: `course:${row.code}`, text: row.code });
    }
  }
  return lines.map((l) => (l.codes ? { key: l.key, text: `${l.note} ${l.codes.join(', ')}` } : l));
}

/**
 * What pressing the change button would do, in words.
 * mode: 'change' | 'add2' | 'minor'. program: the one being looked at.
 * -> {
 *   button,        the button's label: names the program
 *   effect,        the line under it: names what is replaced, or what stays
 *   blocked,       why it cannot be done (then there is no button), or null
 *   confirmTitle, confirmMessage, confirmButton   the confirmation
 *   done,          what to say once it is saved
 * }
 */
export function switchPlan({ mode, program, selectedProgram, selectedProgram2, selectedMinors } = {}) {
  const name = nameOf(program);
  const keeps = 'Your completed and planned courses stay as they are.';

  if (mode === 'change') {
    const current = isChosen(selectedProgram) ? nameOf(selectedProgram) : '';
    return {
      button: `Switch major to ${name}`,
      effect: current ? `This replaces ${current} as your major.` : `This makes ${name} your major.`,
      blocked: null,
      confirmTitle: 'Switch major?',
      confirmMessage: current
        ? `${name} replaces ${current} as your major. ${keeps}`
        : `${name} becomes your major. ${keeps}`,
      confirmButton: 'Switch major',
      done: `${name} is now your major.`,
    };
  }

  if (mode === 'add2') {
    const current = isChosen(selectedProgram2) ? nameOf(selectedProgram2) : '';
    return {
      button: current ? `Replace second major with ${name}` : `Add ${name} as a second major`,
      effect: current
        ? `This replaces ${current} as your second major. Your first major stays.`
        : 'Your first major stays as it is.',
      blocked: null,
      confirmTitle: current ? 'Replace second major?' : 'Add second major?',
      confirmMessage: current
        ? `${name} replaces ${current} as your second major. ${keeps}`
        : `${name} becomes your second major. ${keeps}`,
      confirmButton: current ? 'Replace second major' : 'Add second major',
      done: `${name} is now your second major.`,
    };
  }

  const minors = Array.isArray(selectedMinors) ? selectedMinors : [];
  return {
    button: `Add ${name} as a minor`,
    effect: 'Your majors and other minors stay as they are.',
    blocked: minors.length >= MAX_MINORS
      ? `You already have ${MAX_MINORS} minors, which is the most you can have here.`
      : null,
    confirmTitle: 'Add minor?',
    confirmMessage: `${name} becomes one of your minors. ${keeps}`,
    confirmButton: 'Add minor',
    done: `${name} is now one of your minors.`,
  };
}
