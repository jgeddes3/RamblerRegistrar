// section-place.test.js: pure logic, no react/firebase.
import {
  sectionAudience, sectionPlace, placeLabel, isOnlineSection, canTake, sectionsFor,
} from '../section-place';

const sec = (extra = {}) => ({
  subject: 'FNAR', catalog_number: '342', section_number: '001', class_number: '5002',
  building: 'Cuneo Hall', room: 'Cuneo Hall - Room 117', instruction_mode: 'In Person', ...extra,
});

describe('sectionAudience', () => {
  test('an ordinary Chicago section is open to any undergraduate', () => {
    expect(sectionAudience(sec())).toBeNull();
    expect(sectionAudience(sec({ section_number: '01E' }))).toBeNull(); // engaged learning, Chicago
    expect(sectionAudience(sec({ section_number: '1WE' }))).toBeNull();
    expect(sectionAudience(sec({ requirements: 'Restricted to 4 Year BSN Students' }))).toBeNull();
    expect(sectionAudience(null)).toBeNull();
  });

  test('what LOCUS says wins: campus and the "Restricted to" line', () => {
    expect(sectionAudience(sec({ campus: 'ROME', section_number: 'A03' }))).toBe('rome');
    expect(sectionAudience(sec({ requirements: 'Restricted to Rome Center students' }))).toBe('rome');
    expect(sectionAudience(sec({ requirements: 'Restricted to Dual Credit-St. Ignatius Prep students' }))).toBe('dual-credit');
    expect(sectionAudience(sec({
      requirements: 'Restricted to students in the School of Continuing & Professional Studies. Co-requisite: GNUR 157L',
    }))).toBe('adult');
    expect(sectionAudience(sec({ requirements: 'Restricted to SCPS students only.' }))).toBe('adult');
  });

  test('older data: the section number and the room carry the mark', () => {
    expect(sectionAudience(sec({ section_number: '03', building: 'TBA', room: 'TBA' }))).toBe('rome');
    expect(sectionAudience(sec({ section_number: 'A03' }))).toBe('rome');
    expect(sectionAudience(sec({ section_number: '2W', building: 'JFRC Main', room: 'JFRC Main - Sala 6' }))).toBe('rome');
    expect(sectionAudience(sec({ section_number: '800', building: 'TBA' }))).toBe('dual-credit');
    expect(sectionAudience(sec({ section_number: '800E', building: 'TBA' }))).toBe('dual-credit');
    expect(sectionAudience(sec({ section_number: '700N', building: 'Online' }))).toBe('adult');
    // one-digit Chicago sections exist (Schreiber Center): not Rome
    expect(sectionAudience(sec({ section_number: '1', building: 'Schreiber Center' }))).toBeNull();
  });
});

describe('sectionPlace and placeLabel', () => {
  test('places off the Chicago campuses get a label', () => {
    expect(placeLabel(sec({ section_number: '03', building: 'TBA' }))).toBe('Rome');
    expect(placeLabel(sec({ section_number: '800', building: 'TBA' }))).toBe('High school');
    expect(placeLabel(sec({ building: 'Online\nOnline', room: 'Online\nOnline' }))).toBe('Online');
    expect(placeLabel(sec({ campus: 'ONLN', building: '' }))).toBe('Online');
    expect(placeLabel(sec({ campus: 'LUMC', building: 'TBA' }))).toBe('Maywood');
    expect(placeLabel(sec({ building: 'Off Campus', room: 'Off Campus' }))).toBe('Off campus');
    expect(placeLabel(sec({ campus: 'OFF', building: 'TBA' }))).toBe('Off campus');
  });

  test('Chicago campuses and unknown rooms get no label', () => {
    expect(placeLabel(sec())).toBe('');
    expect(sectionPlace(sec())).toBeNull();
    expect(sectionPlace(sec({ campus: 'LSC' }))).toBe('lsc');
    expect(placeLabel(sec({ campus: 'WTC' }))).toBe('');
    expect(placeLabel(sec({ building: 'TBA', room: 'TBA' }))).toBe('');
    expect(placeLabel(sec({ building: 'See Notes', room: 'See Notes' }))).toBe('');
  });
});

describe('isOnlineSection', () => {
  test('the room or campus says online even when the saved mode does not', () => {
    expect(isOnlineSection(sec({ building: 'Online', room: 'Online' }))).toBe(true);
    expect(isOnlineSection(sec({ campus: 'ONLN', building: 'TBA', instruction_mode: 'Online' }))).toBe(true);
    expect(isOnlineSection(sec({ building: 'TBA', instruction_mode: 'Online' }))).toBe(true);
  });
  test('in person is false; hybrid or nothing saved is null', () => {
    expect(isOnlineSection(sec())).toBe(false);
    expect(isOnlineSection(sec({ instruction_mode: 'In person' }))).toBe(false);
    expect(isOnlineSection(sec({ instruction_mode: 'Hybrid' }))).toBeNull();
    expect(isOnlineSection(sec({ instruction_mode: '' }))).toBeNull();
    expect(isOnlineSection(null)).toBeNull();
  });
});

describe('canTake and sectionsFor', () => {
  const chicago = sec({ class_number: '1' });
  const rome = sec({ class_number: '2', section_number: '03', building: 'TBA' });
  const highSchool = sec({ class_number: '3', section_number: '800', building: 'TBA' });
  const adult = sec({ class_number: '4', section_number: '700N', building: 'Online' });
  const all = [chicago, rome, highSchool, adult];
  const ids = (kind) => sectionsFor(all, kind).map((s) => s.class_number);

  test('each kind of student sees the sections they may take', () => {
    expect(ids()).toEqual(['1']);
    expect(ids('chicago')).toEqual(['1']);
    expect(ids('rome')).toEqual(['2']);
    expect(ids('adult')).toEqual(['1', '4']);
    expect(ids('dual-credit')).toEqual(['3']);
  });
  test('an unknown kind is treated as a Chicago undergraduate', () => {
    expect(canTake(rome, 'something')).toBe(false);
    expect(canTake(chicago, undefined)).toBe(true);
    expect(sectionsFor(null)).toEqual([]);
  });
});

describe('whereLine', () => {
  const { whereLine } = require('../section-place');
  test('a Chicago room reads as LOCUS gives it, without the building twice', () => {
    expect(whereLine(sec())).toBe('Cuneo Hall - Room 117');
    expect(whereLine(sec({ building: 'Life Science Building-Room 115', room: 'Life Science Building-Room 115' })))
      .toBe('Life Science Building-Room 115');
    expect(whereLine(sec({ building: 'Cuneo Hall', room: '117' }))).toBe('Cuneo Hall 117');
    expect(whereLine(sec({ building: 'TBA', room: 'TBA' }))).toBe('TBA');
    expect(whereLine(sec({ building: 'See Notes', room: 'See Notes' }))).toBe('See Notes');
    expect(whereLine(sec({ building: '', room: '' }))).toBe('');
    expect(whereLine(null)).toBe('');
  });
  test('a Rome section leads with the Rome Center, room or not', () => {
    expect(whereLine(sec({ section_number: '03', building: 'TBA', room: 'TBA' }))).toBe('Rome Center');
    expect(whereLine(sec({ section_number: '2W', building: 'JFRC Main', room: 'JFRC Main - Sala 6' })))
      .toBe('Rome Center, JFRC Main - Sala 6');
    expect(whereLine(sec({ campus: 'ROME', section_number: 'A03', building: 'TBA', room: 'TBA' }))).toBe('Rome Center');
  });
  test('online, Maywood, off-campus and high-school sections say where they are', () => {
    expect(whereLine(sec({ building: 'Online\nOnline', room: 'Online\nOnline' }))).toBe('Online');
    expect(whereLine(sec({ campus: 'ONLN', building: 'TBA', room: 'TBA' }))).toBe('Online');
    expect(whereLine(sec({ campus: 'LUMC', building: 'MNSON', room: 'MNSON - Room 2512A' })))
      .toBe('Maywood campus, MNSON - Room 2512A');
    expect(whereLine(sec({ campus: 'LUMC', building: 'TBA', room: 'TBA' }))).toBe('Maywood campus');
    expect(whereLine(sec({ building: 'Off Campus', room: 'Off Campus' }))).toBe('Off campus');
    expect(whereLine(sec({ campus: 'OFF', building: 'TBA', room: 'TBA', location: 'Hines VA Hospital' })))
      .toBe('Off campus, Hines VA Hospital');
    expect(whereLine(sec({ section_number: '800', building: 'TBA', room: 'TBA' }))).toBe('Partner high school');
    expect(whereLine(sec({
      section_number: '800', campus: 'OFF', location: 'St. Ignatius Coll Prep High Sc', building: 'TBA', room: 'TBA',
      requirements: 'Restricted to Dual Credit-St. Ignatius Prep students',
    }))).toBe('St. Ignatius Coll Prep High Sc');
  });
});

describe('requirementsLine', () => {
  const { requirementsLine } = require('../section-place');
  test("LOCUS's own line is used when the section has one", () => {
    expect(requirementsLine(sec({ requirements: 'Restricted to 4 Year BSN Students Co-requisite: GNUR 238' })))
      .toBe('Restricted to 4 Year BSN Students Co-requisite: GNUR 238');
  });
  test('older data: the group the section belongs to gives the restriction', () => {
    expect(requirementsLine(sec({ section_number: '03', building: 'TBA' }))).toBe('Restricted to Rome Center students');
    expect(requirementsLine(sec({ section_number: '800' }))).toBe('Restricted to dual-credit high school students');
    expect(requirementsLine(sec({ section_number: '700N' })))
      .toBe('Restricted to School of Continuing and Professional Studies students');
  });
  test('an ordinary section has none', () => {
    expect(requirementsLine(sec())).toBe('');
    expect(requirementsLine(null)).toBe('');
  });
});

describe('a LOCUS campus code settles whether a section is in Rome', () => {
  test('a two-digit or lettered number on a Chicago campus is not a Rome section', () => {
    expect(sectionAudience(sec({ campus: 'LSC', section_number: '03' }))).toBeNull();
    expect(sectionAudience(sec({ campus: 'WTC', section_number: 'A03' }))).toBeNull();
    expect(sectionAudience(sec({ campus: 'ROME', section_number: '001' }))).toBe('rome');
  });
  test('high-school and adult-program numbers still count with a campus code (their detail read can fail)', () => {
    expect(sectionAudience(sec({ campus: 'OFF', section_number: '800' }))).toBe('dual-credit');
    expect(sectionAudience(sec({ campus: 'ONLN', section_number: '700N' }))).toBe('adult');
  });
});
