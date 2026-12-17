// locus-register.test.js — the class numbers a student takes to LOCUS, and
// putting them on the clipboard.
import { Platform, Share } from 'react-native';
import { registerList, classNumbersText, registerListText } from '../locus-register';

const sec = (class_number, subject, catalog_number, section_number, title = '') =>
  ({ class_number, subject, catalog_number, section_number, title });
const COMP170 = sec('3119', 'COMP', '170', '001', 'Intro to OOP');
const COMP170_LAB = sec('3120', 'COMP', '170', '01L', 'Intro to OOP');
const MATH131 = sec('4021', 'MATH', '131', '002', 'Applied Calculus I');
const UCWR110 = sec('5237', 'UCWR', '110', '014', 'Writing Responsibly');

describe('registerList', () => {
  test('one entry per section, with the class number LOCUS asks for', () => {
    expect(registerList([COMP170, MATH131])).toEqual([
      { classNumber: '3119', code: 'COMP 170', section: '001', title: 'Intro to OOP', risk: null },
      { classNumber: '4021', code: 'MATH 131', section: '002', title: 'Applied Calculus I', risk: null },
    ]);
  });

  test('a lecture and its lab are two numbers to enter', () => {
    expect(registerList([COMP170, COMP170_LAB]).map((r) => r.classNumber)).toEqual(['3119', '3120']);
  });

  test('the classes most likely to be full by the student\'s time come first', () => {
    const riskOf = (code) => ({ 'COMP 170': 'open', 'MATH 131': 'tight', 'UCWR 110': 'full' }[code]);
    expect(registerList([COMP170, MATH131, UCWR110], riskOf).map((r) => [r.code, r.risk])).toEqual([
      ['UCWR 110', 'full'], ['MATH 131', 'tight'], ['COMP 170', 'open'],
    ]);
  });

  test('with nothing known about how fast they fill, the schedule\'s order is kept', () => {
    expect(registerList([UCWR110, COMP170, MATH131]).map((r) => r.code)).toEqual(['UCWR 110', 'COMP 170', 'MATH 131']);
    expect(registerList([UCWR110, COMP170], () => null).map((r) => r.code)).toEqual(['UCWR 110', 'COMP 170']);
  });

  test('a section with no class number is left out, and one listed twice appears once', () => {
    expect(registerList([COMP170, { ...MATH131, class_number: '' }, COMP170]).map((r) => r.classNumber)).toEqual(['3119']);
  });

  test('a risk lookup that breaks does not break the list', () => {
    const list = registerList([COMP170], () => { throw new Error('no fill data'); });
    expect(list).toEqual([{ classNumber: '3119', code: 'COMP 170', section: '001', title: 'Intro to OOP', risk: null }]);
  });

  test('nothing to list is an empty list, not a crash', () => {
    for (const v of [null, undefined, [], [null, 'x', {}], 'schedule']) expect(registerList(v)).toEqual([]);
  });
});

describe('the text that is copied', () => {
  const list = registerList([COMP170, MATH131]);
  test('the numbers alone, in order', () => {
    expect(classNumbersText(list)).toBe('3119, 4021');
    expect(classNumbersText([])).toBe('');
    expect(classNumbersText(null)).toBe('');
  });
  test('the list with course names, one class a line', () => {
    expect(registerListText(list, 'Spring 2027')).toBe(
      'Class numbers for Spring 2027\nCOMP 170 section 001: class number 3119\nMATH 131 section 002: class number 4021'
    );
    expect(registerListText([], 'Spring 2027')).toBe('');
  });
  test('has no em dash (it goes into other apps as is)', () => {
    expect(registerListText(list, 'Spring 2027')).not.toMatch(/—/);
  });
});

describe('copyText', () => {
  const mockClipboard = { present: true, result: true, throws: false, text: null };
  let copyText;
  let reset;

  beforeEach(() => {
    jest.resetModules();
    Object.assign(mockClipboard, { present: true, result: true, throws: false, text: null });
    jest.doMock('expo-clipboard', () => {
      if (!mockClipboard.present) throw new Error("Cannot find native module 'ExpoClipboard'");
      return {
        setStringAsync: jest.fn(async (text) => {
          if (mockClipboard.throws) throw new Error('clipboard unavailable');
          mockClipboard.text = text;
          return mockClipboard.result;
        }),
      };
    });
    Platform.OS = 'ios';
    ({ copyText, __resetCopyTextForTests: reset } = require('../copy-text'));
    reset();
    jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction' });
  });
  afterEach(() => jest.restoreAllMocks());

  test('puts the text on the clipboard', async () => {
    expect(await copyText('3119, 4021')).toBe('copied');
    expect(mockClipboard.text).toBe('3119, 4021');
    expect(Share.share).not.toHaveBeenCalled();
  });

  test('a build with no clipboard shows the share sheet instead', async () => {
    mockClipboard.present = false;
    expect(await copyText('3119, 4021')).toBe('shared');
    expect(Share.share).toHaveBeenCalledWith({ message: '3119, 4021' });
  });

  test('a clipboard that refuses or breaks falls back to the share sheet too', async () => {
    mockClipboard.result = false;
    expect(await copyText('3119')).toBe('shared');
    mockClipboard.result = true;
    mockClipboard.throws = true;
    expect(await copyText('3119')).toBe('shared');
  });

  test('a dismissed share sheet, or one that breaks, is "failed"', async () => {
    mockClipboard.present = false;
    Share.share.mockResolvedValueOnce({ action: Share.dismissedAction });
    expect(await copyText('3119')).toBe('failed');
    Share.share.mockRejectedValueOnce(new Error('no share sheet'));
    expect(await copyText('3119')).toBe('failed');
  });

  test('nothing to copy is "failed" and touches nothing', async () => {
    for (const v of ['', null, undefined, 3119]) expect(await copyText(v)).toBe('failed');
    expect(mockClipboard.text).toBeNull();
    expect(Share.share).not.toHaveBeenCalled();
  });

  test('on web it uses the browser\'s clipboard', async () => {
    Platform.OS = 'web';
    const writeText = jest.fn(async () => {});
    const had = globalThis.navigator;
    Object.defineProperty(globalThis, 'navigator', { value: { clipboard: { writeText } }, configurable: true });
    expect(await copyText('3119, 4021')).toBe('copied');
    expect(writeText).toHaveBeenCalledWith('3119, 4021');
    writeText.mockRejectedValueOnce(new Error('not allowed'));
    expect(await copyText('3119')).toBe('failed');
    Object.defineProperty(globalThis, 'navigator', { value: had, configurable: true });
  });
});
