// registration-plan-loader.test.js — reading what the registration widget's
// snapshot is built from; a failed read is never an empty list.
import { loadRegistrationPlan } from '../registration-plan-loader';
import { resolveWindow } from '../registration-window';

const NOW = new Date(2027, 2, 1);
const WINDOW = resolveWindow({
  termCode: '1276', saved: { termCode: '1276', opensAt: new Date(2027, 3, 14, 10).toISOString() }, now: NOW,
});
const SECTIONS = [
  { class_number: '3301', subject: 'PHIL', catalog_number: '130', section_number: '004', title: 'Philosophy' },
  { class_number: '4821', subject: 'COMP', catalog_number: '271', section_number: '002', title: 'Data Structures' },
];
const FULL = { term_code: '1266', class: 'day1-2', date_at_90: '2026-04-13', final_pct: 98, cap_changed: false };
const apiOf = (over = {}) => ({
  fetchSchedule: jest.fn(async () => ({ section_ids: ['3301', '4821'] })),
  getSectionsByClassNumbers: jest.fn(async () => SECTIONS),
  fetchPlans: jest.fn(async () => ({ 1276: ['HIST 101', 'COMP 271'] })),
  fetchCourseDetail: jest.fn(async (code) => (code === 'COMP 271' ? { code, fill_stats: FULL } : { code, fill_stats: null })),
  ...over,
});
const load = (api, over = {}) => loadRegistrationPlan({ uid: 'u1', termCode: '1276', window: WINDOW, api, now: NOW, ...over });

test('the saved schedule\'s sections, with each course\'s fill history, riskiest first', async () => {
  const api = apiOf();
  const { state, snapshot } = await load(api);
  expect(state).toBe('ok');
  expect(api.fetchSchedule).toHaveBeenCalledWith('u1', '1276');
  expect(api.getSectionsByClassNumbers).toHaveBeenCalledWith('1276', ['3301', '4821']);
  expect(snapshot.classes.map((c) => [c.code, c.classNumber, c.risk])).toEqual([
    ['COMP 271', '4821', 'full'],
    ['PHIL 130', '3301', null],
  ]);
  expect(snapshot).toMatchObject({ term: { code: '1276', label: 'Fall 2027' }, source: 'yours' });
  // One history lookup per course, and the plan is not read when sections exist.
  expect(api.fetchCourseDetail).toHaveBeenCalledTimes(2);
  expect(api.fetchPlans).not.toHaveBeenCalled();
});

test('no sections saved yet: the plan\'s courses for that term', async () => {
  const api = apiOf({ fetchSchedule: jest.fn(async () => null) });
  const { snapshot } = await load(api);
  expect(snapshot.classes).toEqual([
    { code: 'COMP 271', title: '', section: '', classNumber: '', risk: 'full' },
    { code: 'HIST 101', title: '', section: '', classNumber: '', risk: null },
  ]);
  expect(api.getSectionsByClassNumbers).not.toHaveBeenCalled();
});

test('nothing planned at all is ok and empty', async () => {
  const api = apiOf({ fetchSchedule: jest.fn(async () => ({ section_ids: [] })), fetchPlans: jest.fn(async () => ({})) });
  expect(await load(api)).toMatchObject({ state: 'ok', snapshot: { classes: [] } });
  expect(api.fetchCourseDetail).not.toHaveBeenCalled();
});

test('a schedule that cannot be read is "failed", not an empty list', async () => {
  const failing = [
    apiOf({ fetchSchedule: jest.fn(async () => { throw new Error('offline'); }) }),
    apiOf({ getSectionsByClassNumbers: jest.fn(async () => []) }),
    apiOf({ getSectionsByClassNumbers: jest.fn(async () => { throw new Error('boom'); }) }),
  ];
  for (const api of failing) expect(await load(api)).toEqual({ state: 'failed' });
  expect(await load(apiOf(), { uid: null })).toEqual({ state: 'failed' });
  expect(await load(apiOf(), { termCode: null })).toEqual({ state: 'failed' });
});

test('a fill history that cannot be read just leaves that class without a risk', async () => {
  const api = apiOf({ fetchCourseDetail: jest.fn(async () => { throw new Error('boom'); }) });
  const { state, snapshot } = await load(api);
  expect(state).toBe('ok');
  expect(snapshot.classes.map((c) => c.risk)).toEqual([null, null]);
});

test('no window to plan against: the classes without a time', async () => {
  const { snapshot } = await load(apiOf(), { window: null });
  expect(snapshot).toMatchObject({ opensAt: null, source: null });
  expect(snapshot.classes).toHaveLength(2);
});
