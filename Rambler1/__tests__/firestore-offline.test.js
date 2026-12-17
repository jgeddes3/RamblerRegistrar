// How the data layer behaves when Firestore is unreachable. Reproduced against
// the real SDK with a dead endpoint, an unreachable Firestore does three
// things, and each one used to freeze or mislead the app:
//   - a write (setDoc/addDoc/deleteDoc) NEVER settles
//   - a collection read (getDocs) RESOLVES with an empty from-cache snapshot
//   - a document read (getDoc) rejects
// firebase is mocked here to play those behaviors back.

jest.mock('../firebaseConfig', () => ({ db: {}, auth: { currentUser: { uid: 'u1' } } }));
jest.mock('firebase/firestore', () => ({
  addDoc: jest.fn(),
  collection: jest.fn((_db, ...segs) => ({ path: segs.join('/') })),
  deleteDoc: jest.fn(),
  deleteField: jest.fn(),
  doc: jest.fn((_db, ...segs) => ({ path: segs.filter((s) => typeof s === 'string').join('/') })),
  getDoc: jest.fn(),
  getDocs: jest.fn(),
  query: jest.fn((ref) => ref),
  serverTimestamp: jest.fn(() => 'ts'),
  setDoc: jest.fn(),
  updateDoc: jest.fn(),
  where: jest.fn(),
}));

import * as fs from 'firebase/firestore';
import { WRITE_TIMEOUT_MS } from '../firestore-guards';
import {
  saveSchedule, addUserCourse, submitFeedback, removeWatch,
  fetchCourses, fetchBuildings, fetchProgramRequirementRowsLean,
  getCourseSections, addCourseToPlan, removeCourseFromPlan, fetchPlans, saveUserProfile,
  getSectionsForCourses,
} from '../firestore-data';

const never = () => new Promise(() => {});
const snapOf = (docs, fromCache = false) => ({
  empty: docs.length === 0,
  size: docs.length,
  metadata: { fromCache },
  docs: docs.map(([id, data]) => ({ id, data: () => data })),
});
const OFFLINE_EMPTY = snapOf([], true);
const missingDoc = { exists: () => false };

// Resolves to the promise's value, or 'PENDING' if it is still unsettled once
// the write timeout has elapsed.
const settleWithin = async (promise) => {
  let out = 'PENDING';
  promise.then((v) => { out = v; });
  await jest.advanceTimersByTimeAsync(WRITE_TIMEOUT_MS + 1000);
  return out;
};

beforeEach(() => {
  jest.useFakeTimers();
  ['addDoc', 'deleteDoc', 'getDoc', 'getDocs', 'setDoc', 'updateDoc'].forEach((n) => fs[n].mockReset());
  jest.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => {
  console.error.mockRestore();
  jest.useRealTimers();
});

describe('a write that never reaches the server', () => {
  test('saveSchedule gives up and reports failure instead of hanging', async () => {
    fs.getDoc.mockResolvedValue(missingDoc);
    fs.setDoc.mockImplementation(never);
    expect(await settleWithin(saveSchedule('u1', '1272', ['1001']))).toBeNull();
  });

  test('addUserCourse gives up and reports failure', async () => {
    fs.setDoc.mockImplementation(never);
    expect(await settleWithin(addUserCourse('u1', 'COMP 170'))).toBeNull();
  });

  test('submitFeedback gives up and reports failure', async () => {
    fs.addDoc.mockImplementation(never);
    expect(await settleWithin(submitFeedback({ type: 'bug', message: 'it froze' }))).toBeNull();
  });

  test('removeWatch gives up and reports failure', async () => {
    fs.deleteDoc.mockImplementation(never);
    expect(await settleWithin(removeWatch('u1', '1001'))).toBeNull();
  });

  test('a write that does reach the server still succeeds', async () => {
    fs.setDoc.mockResolvedValue(undefined);
    expect(await settleWithin(addUserCourse('u1', 'COMP 170'))).toEqual({ success: true });
  });
});

describe('a collection read that comes back empty from cache (offline)', () => {
  test('fetchCourses reports failure and does not keep the empty list for the session', async () => {
    fs.getDocs.mockResolvedValueOnce(OFFLINE_EMPTY);
    expect(await fetchCourses()).toBeNull();

    fs.getDocs.mockResolvedValueOnce(snapOf([['COMP 170', { code: 'COMP 170', name: 'Intro' }]]));
    expect((await fetchCourses()).map((c) => c.code)).toEqual(['COMP 170']);
  });

  test('fetchBuildings retries after an offline-empty read', async () => {
    fs.getDocs.mockResolvedValueOnce(OFFLINE_EMPTY);
    expect(await fetchBuildings()).toEqual([]);

    fs.getDocs.mockResolvedValueOnce(snapOf([['Cuneo Hall', { name: 'Cuneo Hall' }]]));
    expect((await fetchBuildings()).map((b) => b.name)).toEqual(['Cuneo Hall']);
  });

  test('program requirements are not cached as "none" after an offline-empty read', async () => {
    fs.getDocs.mockResolvedValueOnce(OFFLINE_EMPTY);
    expect(await fetchProgramRequirementRowsLean('p-offline')).toEqual([]);

    fs.getDocs.mockResolvedValueOnce(snapOf([['COMP 170', { courseCode: 'COMP 170' }]]));
    expect((await fetchProgramRequirementRowsLean('p-offline')).map((r) => r.code)).toEqual(['COMP 170']);
  });

  test('getCourseSections returns null (failed), not [] (no sections)', async () => {
    fs.getDocs.mockResolvedValueOnce(OFFLINE_EMPTY);
    expect(await getCourseSections('1272', 'COMP 170')).toBeNull();
  });

  test('getCourseSections returns [] when the server really has none', async () => {
    fs.getDocs.mockResolvedValueOnce(snapOf([]));
    expect(await getCourseSections('1272', 'COMP 170')).toEqual([]);
  });

  test('getSectionsForCourses returns null (failed) when a read comes back offline-empty', async () => {
    fs.getDocs.mockResolvedValueOnce(OFFLINE_EMPTY);
    expect(await getSectionsForCourses('1272', ['COMP 170', 'COMP 271'])).toBeNull();
  });

  test('getSectionsForCourses groups sections by course and keeps an entry for courses with none', async () => {
    fs.getDocs.mockResolvedValueOnce(snapOf([
      ['2002', { subject: 'COMP', catalogNumber: '271', sectionNumber: '002', status: 'Open' }],
      ['2001', { subject: 'COMP', catalogNumber: '271', sectionNumber: '001', status: 'Open' }],
      ['3001', { subject: 'COMP', catalogNumber: '170', sectionNumber: '001', status: 'removed' }],
      ['4001', { subject: 'MATH', catalogNumber: '131', sectionNumber: '001', status: 'Open' }],
    ]));
    const got = await getSectionsForCourses('1272', ['comp  271', 'COMP 170', 'PHIL 181', 'COMP 271']);
    expect(Object.keys(got).sort()).toEqual(['COMP 170', 'COMP 271', 'PHIL 181']);
    expect(got['COMP 271'].map((r) => r.section_number)).toEqual(['001', '002']);
    expect(got['COMP 170']).toEqual([]); // removed sections drop out
    expect(got['PHIL 181']).toEqual([]);
    expect(fs.getDocs).toHaveBeenCalledTimes(1);
  });

  test('getSectionsForCourses asks in chunks of 30 codes', async () => {
    fs.getDocs.mockResolvedValue(snapOf([['1', { subject: 'X', catalogNumber: '1' }]]));
    const codes = Array.from({ length: 65 }, (_, i) => `SUBJ ${100 + i}`);
    fs.where.mockClear();
    await getSectionsForCourses('1272', codes);
    expect(fs.getDocs).toHaveBeenCalledTimes(3);
    expect(fs.where.mock.calls.map((c) => c[2].length)).toEqual([30, 30, 5]);
  });

  test('addCourseToPlan refuses to write over a plan it could not read', async () => {
    fs.getDocs.mockResolvedValue(OFFLINE_EMPTY);
    fs.getDoc.mockResolvedValue(missingDoc);
    fs.setDoc.mockResolvedValue(undefined);
    expect(await addCourseToPlan('u1', '1272', 'COMP 170')).toBeNull();
    expect(fs.setDoc).not.toHaveBeenCalled();
  });

  test('removeCourseFromPlan reports failure when the plan could not be read', async () => {
    fs.getDocs.mockResolvedValue(OFFLINE_EMPTY);
    expect(await removeCourseFromPlan('u1', '1272', 'COMP 170')).toBeNull();
    expect(fs.setDoc).not.toHaveBeenCalled();
  });

  test('fetchPlans still returns {} for a user who really has no plans', async () => {
    fs.getDocs.mockResolvedValue(snapOf([]));
    expect(await fetchPlans('u1')).toEqual({});
  });
});

describe("a new account's profile (sign-up)", () => {
  test('is written without first asking the server whether one exists', async () => {
    fs.setDoc.mockResolvedValue();
    const res = await saveUserProfile('u1', { graduationYear: '2028' }, undefined, { isNew: true });
    expect(res).toEqual({ success: true });
    expect(fs.getDoc).not.toHaveBeenCalled();
    expect(fs.setDoc.mock.calls[0][1]).toMatchObject({ graduationYear: '2028', createdAt: 'ts' });
  });

  test('is handed to Firestore before the call yields, so later reads see it', () => {
    fs.setDoc.mockReturnValue(never());
    saveUserProfile('u1', { graduationYear: '2028' }, undefined, { isNew: true });
    expect(fs.setDoc).toHaveBeenCalledTimes(1);
  });

  test('any other save still checks, and stamps createdAt only on a missing profile', async () => {
    fs.getDoc.mockResolvedValue({ exists: () => true });
    fs.setDoc.mockResolvedValue();
    await saveUserProfile('u1', { graduationYear: '2029' });
    expect(fs.getDoc).toHaveBeenCalledTimes(1);
    expect(fs.setDoc.mock.calls[0][1]).not.toHaveProperty('createdAt');
  });
});

describe('saveUserProfile and the push address', () => {
  beforeEach(() => {
    fs.setDoc.mockResolvedValue(undefined);
    fs.getDoc.mockResolvedValue({ exists: () => true, data: () => ({}) });
    fs.deleteField.mockReturnValue('DELETE');
  });

  test('an explicit null removes it: seat alerts are paused', async () => {
    await saveUserProfile('u1', { expoPushToken: null });
    expect(fs.setDoc.mock.calls[0][1].expoPushToken).toBe('DELETE');
  });

  test('leaving it out leaves the stored one alone', async () => {
    await saveUserProfile('u1', { classYear: 'Junior' });
    expect('expoPushToken' in fs.setDoc.mock.calls[0][1]).toBe(false);
  });

  test('a real token is written', async () => {
    await saveUserProfile('u1', { expoPushToken: 'ExponentPushToken[abc]' });
    expect(fs.setDoc.mock.calls[0][1].expoPushToken).toBe('ExponentPushToken[abc]');
  });
});
