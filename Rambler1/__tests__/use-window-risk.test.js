// use-window-risk.test.js — the hook that joins a student's registration
// window with each course's fill history.
import { renderHook, waitFor } from '@testing-library/react-native';

jest.mock('../firestore-data', () => ({
  fetchCourseDetail: jest.fn(),
  fetchFastestFilling: jest.fn(),
}));
const mockContext = { user: { uid: 'u1' }, classYear: 'Sophomore', isHonors: false, isAthlete: false };
jest.mock('../AppContext', () => ({ useAppContext: () => mockContext }));

import { useWindowRisks, __resetWindowRiskCacheForTests } from '../use-window-risk';
import { fetchCourseDetail, fetchFastestFilling } from '../firestore-data';
import { __resetWindowStoreForTests } from '../registration-window-store';

// March 2027: next registration is Fall 2027; a sophomore's estimated slot is
// Wed Apr 14 at 4 PM. History below is from Fall 2026 (week of Apr 13, 2026).
const NOW = new Date(2027, 2, 1, 9, 0);
const row = (dateAt90, cls = 'day1-2') => ({
  term_code: '1266', class: cls, date_at_90: dateAt90, final_pct: 97, cap_changed: false,
});
const FILL = {
  'COMP 271': row('2026-04-14'), // Tuesday morning: before the slot
  'MATH 162': row('2026-04-15'), // Wednesday morning: before the 4 PM slot
  'PHIL 181': row('2026-04-16', 'first-week'), // Thursday morning: within a day
  'HIST 101': row('2026-04-24', 'steady'), // much later
  'ARTS 100': null,
};

beforeEach(() => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.setSystemTime(NOW);
  jest.clearAllMocks();
  __resetWindowStoreForTests();
  __resetWindowRiskCacheForTests();
  mockContext.classYear = 'Sophomore';
  fetchCourseDetail.mockImplementation(async (code) => ({ code, fill_stats: FILL[code] ?? null }));
  fetchFastestFilling.mockResolvedValue([]);
});
afterEach(() => jest.useRealTimers());

it('reports each class against the window, with the one-line summary', async () => {
  const codes = ['COMP 271', 'MATH 162', 'PHIL 181', 'HIST 101', 'ARTS 100'];
  const { result } = await renderHook(() => useWindowRisks(codes, { forTerm: '1276' }));
  await waitFor(() => expect(result.current.loading).toBe(false));

  const level = (c) => result.current.risks.get(c)?.level ?? null;
  expect(codes.map(level)).toEqual(['full', 'full', 'tight', 'open', null]);
  expect(result.current.summary).toEqual({ total: 5, atRisk: 3, full: 2, tight: 1 });
  expect(result.current.line).toBe('3 of 5 classes may be full by your window');
  expect(result.current.atRiskCodes).toEqual(['COMP 271', 'MATH 162', 'PHIL 181']);
});

it('normalizes and de-duplicates codes, and looks each course up once', async () => {
  const { result } = await renderHook(() => useWindowRisks(['comp  271', 'COMP 271']));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect([...result.current.risks.keys()]).toEqual(['COMP 271']);
  expect(fetchCourseDetail).toHaveBeenCalledTimes(1);

  // A second screen asking for the same course reuses the answer.
  const again = await renderHook(() => useWindowRisks(['COMP 271']));
  await waitFor(() => expect(again.result.current.risks.get('COMP 271')?.level).toBe('full'));
  expect(fetchCourseDetail).toHaveBeenCalledTimes(1);
});

it('uses fill history the caller already has instead of fetching it', async () => {
  const { result } = await renderHook(() =>
    useWindowRisks(['COMP 271'], { rows: { 'COMP 271': FILL['COMP 271'] } }));
  await waitFor(() => expect(result.current.risks.get('COMP 271')?.level).toBe('full'));
  expect(fetchCourseDetail).not.toHaveBeenCalled();
});

it('stays quiet, and reads nothing, for a schedule in another term', async () => {
  const { result } = await renderHook(() => useWindowRisks(['COMP 271'], { forTerm: '1272' }));
  expect(result.current.risks.get('COMP 271')).toBeNull();
  expect(result.current.line).toBe('');
  expect(result.current.loading).toBe(false);
  expect(fetchCourseDetail).not.toHaveBeenCalled();
});

it('stays quiet without a window to compare against', async () => {
  mockContext.classYear = '';
  const { result } = await renderHook(() => useWindowRisks(['COMP 271']));
  expect(result.current.window).toBeNull();
  expect(result.current.line).toBe('');
  expect(fetchCourseDetail).not.toHaveBeenCalled();
});

it('a failed lookup says nothing about that class and does not hang', async () => {
  fetchCourseDetail.mockImplementation(async (code) =>
    (code === 'MATH 162' ? null : { code, fill_stats: FILL[code] }));
  const { result } = await renderHook(() => useWindowRisks(['COMP 271', 'MATH 162']));
  await waitFor(() => expect(result.current.loading).toBe(false));
  expect(result.current.risks.get('MATH 162')).toBeNull();
  expect(result.current.summary).toEqual({ total: 2, atRisk: 1, full: 1, tight: 0 });
});

it('a long list is answered from one fast-filling query, not one read per course', async () => {
  const codes = Array.from({ length: 20 }, (_, i) => `CORE ${100 + i}`);
  fetchFastestFilling.mockResolvedValue([
    { code: 'CORE 100', fill_stats: row('2026-04-14') },
    { code: 'CORE 105', fill_stats: row('2026-04-16', 'first-week') },
    { code: 'OTHR 999', fill_stats: row('2026-04-14') },
  ]);
  const { result } = await renderHook(() => useWindowRisks(codes));
  await waitFor(() => expect(result.current.loading).toBe(false));

  expect(fetchFastestFilling).toHaveBeenCalledTimes(1);
  expect(fetchCourseDetail).not.toHaveBeenCalled();
  expect(result.current.risks.get('CORE 100').level).toBe('full');
  expect(result.current.risks.get('CORE 105').level).toBe('tight');
  expect(result.current.risks.get('CORE 101')).toBeNull(); // not in the fast-filling set
  expect(result.current.summary.atRisk).toBe(2);
});
