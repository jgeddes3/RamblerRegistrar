// schedule-changes.test.js — firestore-data tells its listeners after every
// schedule write, so the leave-by reminders can be rebuilt.
// firebase is mocked: this pins when listeners hear, not Firestore itself.

jest.mock('../firebaseConfig', () => ({ db: {}, auth: { currentUser: null } }));
jest.mock('firebase/firestore', () => ({
  addDoc: jest.fn(),
  collection: jest.fn((_db, ...segs) => ({ path: segs.join('/') })),
  deleteDoc: jest.fn(async () => {}),
  deleteField: jest.fn(),
  doc: jest.fn((_db, ...segs) => ({ path: segs.join('/') })),
  getDoc: jest.fn(),
  getDocs: jest.fn(),
  query: jest.fn((ref) => ref),
  serverTimestamp: jest.fn(),
  setDoc: jest.fn(async () => {}),
  updateDoc: jest.fn(),
  where: jest.fn(),
}));

import { getDoc, setDoc, deleteDoc } from 'firebase/firestore';
import {
  subscribeScheduleChanges, saveSchedule, addSectionToSchedule, removeSectionFromSchedule,
  clearSchedule, deleteSchedule,
} from '../firestore-data';

const scheduleDoc = (sectionIds) => ({ exists: () => true, data: () => ({ termCode: '1266', sectionIds }) });
const settle = () => new Promise((r) => setTimeout(r, 0));

let heard;
let stop;
beforeEach(() => {
  getDoc.mockReset().mockResolvedValue(scheduleDoc(['1', '2']));
  setDoc.mockClear();
  deleteDoc.mockClear();
  jest.spyOn(console, 'error').mockImplementation(() => {});
  heard = jest.fn();
  stop = subscribeScheduleChanges(heard);
});
afterEach(() => {
  stop();
  console.error.mockRestore();
});

test('every kind of schedule write tells listeners once it has settled', async () => {
  const writes = [
    () => saveSchedule('u1', '1266', ['1']),
    () => addSectionToSchedule('u1', '1266', '3'),
    () => removeSectionFromSchedule('u1', '1266', '1'),
    () => clearSchedule('u1', '1266'),
    () => deleteSchedule('u1', '1266'),
  ];
  for (const [i, write] of writes.entries()) {
    const pending = write();
    expect(heard).toHaveBeenCalledTimes(i); // not before the write is done
    await pending;
    await settle();
    expect(heard).toHaveBeenCalledTimes(i + 1);
  }
});

test('a listener that throws does not break the save or the other listeners', async () => {
  const other = jest.fn();
  const stopBad = subscribeScheduleChanges(() => { throw new Error('boom'); });
  const stopOther = subscribeScheduleChanges(other);
  await expect(saveSchedule('u1', '1266', ['1'])).resolves.toEqual({ success: true });
  await settle();
  expect(other).toHaveBeenCalledTimes(1);
  stopBad();
  stopOther();
});

test('after unsubscribing, nothing more is heard', async () => {
  stop();
  await saveSchedule('u1', '1266', ['1']);
  await settle();
  expect(heard).not.toHaveBeenCalled();
});
