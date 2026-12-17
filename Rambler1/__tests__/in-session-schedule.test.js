// in-session-schedule.test.js — one read of the schedule for the term
// happening now; a failed read is never reported as an empty schedule.
import { loadInSessionSchedule, once } from '../in-session-schedule';

const NOV = new Date(2026, 10, 2, 7, 0); // Fall 2026 in session
const SECTION = { class_number: '1', subject: 'COMP', catalog_number: '271' };
const BUILDINGS = [{ id: 'cuneo', name: 'Cuneo Hall' }];
const apiOf = (over = {}) => ({
  fetchSchedule: jest.fn(async () => ({ section_ids: ['1'] })),
  getSectionsByClassNumbers: jest.fn(async () => [SECTION]),
  fetchBuildings: jest.fn(async () => BUILDINGS),
  ...over,
});

test('the term in session, its sections and the buildings', async () => {
  const api = apiOf();
  const loaded = await loadInSessionSchedule({ uid: 'u1', api, now: NOV });
  expect(loaded).toEqual({
    state: 'ok', term: { code: '1266', label: 'Fall 2026' },
    dates: { start: new Date(2026, 7, 21), end: new Date(2026, 11, 20) },
    sections: [SECTION], buildings: BUILDINGS,
  });
  expect(api.fetchSchedule).toHaveBeenCalledWith('u1', '1266');
  expect(api.getSectionsByClassNumbers).toHaveBeenCalledWith('1266', ['1']);
});

test('no saved schedule is ok and empty, without reading sections or buildings', async () => {
  for (const sched of [null, { section_ids: [] }]) {
    const api = apiOf({ fetchSchedule: jest.fn(async () => sched) });
    expect(await loadInSessionSchedule({ uid: 'u1', api, now: NOV }))
      .toMatchObject({ state: 'ok', sections: [], buildings: [] });
    expect(api.getSectionsByClassNumbers).not.toHaveBeenCalled();
    expect(api.fetchBuildings).not.toHaveBeenCalled();
  }
});

test('summer: no term in session, and nothing is read', async () => {
  const api = apiOf();
  expect(await loadInSessionSchedule({ uid: 'u1', api, now: new Date(2026, 6, 1) })).toEqual({ state: 'summer' });
  expect(api.fetchSchedule).not.toHaveBeenCalled();
});

test('any read that fails is "failed", not an empty schedule', async () => {
  const failing = [
    apiOf({ fetchSchedule: jest.fn(async () => { throw new Error('offline'); }) }),
    apiOf({ getSectionsByClassNumbers: jest.fn(async () => []) }),
    apiOf({ fetchBuildings: jest.fn(async () => []) }),
    apiOf({ fetchBuildings: jest.fn(async () => { throw new Error('boom'); }) }),
  ];
  for (const api of failing) {
    expect(await loadInSessionSchedule({ uid: 'u1', api, now: NOV })).toEqual({ state: 'failed' });
  }
  expect(await loadInSessionSchedule({ uid: null, api: apiOf(), now: NOV })).toEqual({ state: 'failed' });
});

test('once: several users in one sync share a single read', async () => {
  const api = apiOf();
  const load = once(() => loadInSessionSchedule({ uid: 'u1', api, now: NOV }));
  const [a, b] = await Promise.all([load(), load()]);
  expect(a).toBe(b);
  expect(api.fetchSchedule).toHaveBeenCalledTimes(1);
});
