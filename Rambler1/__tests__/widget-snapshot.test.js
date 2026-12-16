// widget-snapshot.test.js — the JSON the widget draws from.
//
// fixtures/widget-snapshot-v1.json is the contract with the Swift side:
// this test checks the app still produces exactly that document, and
// targets/widget-core-tests decodes the same file. Changing the shape means
// changing both, and SNAPSHOT_VERSION.
import fs from 'fs';
import path from 'path';
import { buildWidgetSnapshot, sameSnapshot, placeOf, SNAPSHOT_VERSION } from '../widget-snapshot';
import { leaveByForDay } from '../leave-by';
import { sectionsToBlocks, courseColor } from '../schedule-utils';

const FIXTURE = path.join(__dirname, 'fixtures', 'widget-snapshot-v1.json');

const BUILDINGS = [
  { id: 'cuneo', name: 'Cuneo Hall', latitude: 41.9990, longitude: -87.6570, campus: 'LSC' },
  { id: 'dumbach', name: 'Dumbach Hall', latitude: 41.9998, longitude: -87.6577, campus: 'LSC' },
];
const HOME = { is_primary: 1, latitude: 41.9960, longitude: -87.6570 };
const SECTIONS = [
  { class_number: '4821', subject: 'COMP', catalog_number: '271', title: 'Data Structures',
    meeting_days: 'MoWeFr', meeting_time_start: '10:25AM', meeting_time_end: '11:15AM',
    building: 'Cuneo Hall', room: 'Cuneo Hall-Room 109' },
  { class_number: '5120', subject: 'MATH', catalog_number: '162', title: 'Calculus II',
    meeting_days: 'TuTh', meeting_time_start: '9:00AM', meeting_time_end: '10:15AM',
    building: 'Dumbach Hall', room: '227' },
  { class_number: '6001', subject: 'PHIL', catalog_number: '130', title: 'Philosophy & Persons',
    meeting_days: 'Mo', meeting_time_start: '2:00PM', meeting_time_end: '3:15PM',
    building: 'Cuneo Hall', room: '' },
  // Online, no meeting time: has no place on a weekly grid, so no block.
  { class_number: '7000', subject: 'UCWR', catalog_number: '110', title: 'Writing Seminar',
    meeting_days: 'TBA', building: 'Online' },
];
const TERM = { code: '1266', label: 'Fall 2026' };
const NOW = new Date(Date.UTC(2026, 10, 2, 13, 0, 0));
const loaded = (over = {}) => ({ state: 'ok', term: TERM, sections: SECTIONS, buildings: BUILDINGS, ...over });
const build = (over = {}) => buildWidgetSnapshot({ loaded: loaded(), home: HOME, now: NOW, ...over });

test('the snapshot is exactly the fixture the Swift tests decode', () => {
  const snapshot = build();
  if (process.env.UPDATE_WIDGET_FIXTURE === '1') {
    fs.writeFileSync(FIXTURE, `${JSON.stringify(snapshot, null, 2)}\n`);
  }
  expect(snapshot).toEqual(JSON.parse(fs.readFileSync(FIXTURE, 'utf8')));
  expect(snapshot.v).toBe(SNAPSHOT_VERSION);
});

test('blocks are parsed: weekday numbers as Swift counts them, minutes, sorted', () => {
  const { blocks } = build();
  expect(blocks.map((b) => [b.weekday, b.startMin, b.endMin, b.code])).toEqual([
    [2, 625, 675, 'COMP 271'], // Monday
    [2, 840, 915, 'PHIL 130'],
    [3, 540, 615, 'MATH 162'], // Tuesday
    [4, 625, 675, 'COMP 271'],
    [5, 540, 615, 'MATH 162'],
    [6, 625, 675, 'COMP 271'], // Friday
  ]);
  expect(blocks[0]).toEqual({
    weekday: 2, startMin: 625, endMin: 675, code: 'COMP 271', title: 'Data Structures',
    place: 'Cuneo Hall-Room 109', color: courseColor('COMP 271'),
  });
});

test('the term carries its rough first and last day as plain dates', () => {
  expect(build().term).toEqual({ code: '1266', label: 'Fall 2026', start: '2026-08-21', end: '2026-12-20' });
});

test('leave-by: one entry per class day, the same minutes the Schedule map shows', () => {
  const { leaveBy } = build();
  expect(Object.keys(leaveBy)).toEqual(['2', '3', '4', '5', '6']);
  const monday = leaveByForDay(HOME, sectionsToBlocks(SECTIONS).filter((b) => b.day === 'Mo'), BUILDINGS);
  expect(leaveBy['2']).toEqual({ min: monday.leaveByMin, travelMin: monday.travelMin, mode: 'walk' });
});

test('no home address: the classes are there, with no leave-by', () => {
  const snapshot = build({ home: null });
  expect(snapshot.blocks).toHaveLength(6);
  expect(snapshot.leaveBy).toEqual({});
});

test('nothing private goes in: no account id, no address, no coordinates', () => {
  const json = JSON.stringify(build({ home: { ...HOME, address: '6363 N Winthrop Ave', user_id: 'uid-123' } }));
  expect(json).not.toMatch(/Winthrop|uid-123|41\.99|87\.65|latitude|longitude/);
});

test('an empty schedule and summer are still snapshots; a failed read is not', () => {
  expect(build({ loaded: loaded({ sections: [], buildings: [] }) }))
    .toMatchObject({ v: 1, term: { code: '1266' }, blocks: [], leaveBy: {} });
  expect(build({ loaded: { state: 'summer' } })).toEqual({
    v: 1, generatedAt: NOW.toISOString(), term: null, blocks: [], leaveBy: {},
  });
  expect(build({ loaded: { state: 'failed' } })).toBeNull();
  expect(buildWidgetSnapshot()).toBeNull();
});

test('placeOf: the room alone when it already names the building', () => {
  expect(placeOf({ building: 'Dumbach Hall', room: 'Dumbach Hall-Room 227' })).toBe('Dumbach Hall-Room 227');
  expect(placeOf({ building: 'Dumbach Hall', room: '227' })).toBe('Dumbach Hall 227');
  expect(placeOf({ building: 'Cuneo Hall' })).toBe('Cuneo Hall');
  expect(placeOf({})).toBe('');
});

test('sameSnapshot ignores when it was made, and nothing else', () => {
  const a = build();
  const later = build({ now: new Date(NOW.getTime() + 60000) });
  expect(a.generatedAt).not.toBe(later.generatedAt);
  expect(sameSnapshot(a, later)).toBe(true);
  expect(sameSnapshot(a, build({ home: null }))).toBe(false);
  expect(sameSnapshot(a, null)).toBe(false);
  expect(sameSnapshot(null, null)).toBe(true);
});
