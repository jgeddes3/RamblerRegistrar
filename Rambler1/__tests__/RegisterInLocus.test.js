// RegisterInLocus.test.js — the Schedule tab's hand-off to LOCUS.
// RNTL v14: render() and fireEvent are ASYNC — always await them.
import React from 'react';
import { Linking } from 'react-native';
import { render, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));

let mockRisks = new Map();
jest.mock('../use-window-risk', () => ({ useWindowRisks: jest.fn(() => ({ risks: mockRisks })) }));

const mockCopy = jest.fn(async () => 'copied');
jest.mock('../copy-text', () => ({ copyText: (...args) => mockCopy(...args) }));

import RegisterInLocus from '../components/RegisterInLocus';
import { useWindowRisks } from '../use-window-risk';

const SPRING = { code: '1272', label: 'Spring 2027' };
const sec = (class_number, subject, catalog_number, section_number, title) =>
  ({ class_number, subject, catalog_number, section_number, title });
const COMP170 = sec('3119', 'COMP', '170', '001', 'Intro to OOP');
const MATH131 = sec('4021', 'MATH', '131', '002', 'Applied Calculus I');
const UCWR110 = sec('5237', 'UCWR', '110', '014', 'Writing Responsibly');
const SCHEDULE = [COMP170, MATH131, UCWR110];

const numbersShown = (view) => view.getAllByLabelText(/^Class number \d/).map((n) => n.props.children);

beforeEach(() => {
  jest.clearAllMocks();
  mockRisks = new Map();
  mockCopy.mockResolvedValue('copied');
  jest.spyOn(Linking, 'openURL').mockResolvedValue(true);
});
afterEach(() => jest.restoreAllMocks());

test('an empty schedule shows nothing', async () => {
  const view = await render(<RegisterInLocus sections={[]} term={SPRING} registering />);
  expect(view.toJSON()).toBeNull();
});

test('one row on the Schedule tab says how many class numbers there are, for which term', async () => {
  const view = await render(<RegisterInLocus sections={SCHEDULE} term={SPRING} registering />);
  expect(view.getByText('Register in LOCUS')).toBeTruthy();
  expect(view.getByText('3 class numbers for Spring 2027')).toBeTruthy();
  expect(view.queryByText('Copy class numbers')).toBeNull(); // the list is not open yet
});

test('for a term that is not being registered for, it is named for what it holds', async () => {
  const view = await render(<RegisterInLocus sections={[COMP170]} term={{ code: '1266', label: 'Fall 2026' }} registering={false} />);
  expect(view.getByText('Class numbers for LOCUS')).toBeTruthy();
  expect(view.getByText('1 class number for Fall 2026')).toBeTruthy();
});

test('opening it lists every class with its class number', async () => {
  const view = await render(<RegisterInLocus sections={SCHEDULE} term={SPRING} registering />);
  await fireEvent.press(view.getByLabelText('Register in LOCUS: 3 class numbers for Spring 2027'));
  expect(view.getByText('COMP 170 Section 001')).toBeTruthy();
  expect(view.getByText('Applied Calculus I')).toBeTruthy();
  expect(numbersShown(view)).toEqual(['3119', '4021', '5237']);
  expect(view.getByText(/LOCUS adds a class by its class number, not its course code\./)).toBeTruthy();
  // No fill history known: no claim about the order.
  expect(view.queryByText(/in the order to enter them/)).toBeNull();
});

test('the classes most likely to be full come first, and the sheet says so', async () => {
  mockRisks = new Map([['UCWR 110', { level: 'full' }], ['MATH 131', { level: 'tight' }], ['COMP 170', { level: 'open' }]]);
  const view = await render(<RegisterInLocus sections={SCHEDULE} term={SPRING} registering />);
  // Nothing is asked about fill history until the sheet is open: the risk
  // line above the grid has read it by then, so this never reads it twice.
  expect(useWindowRisks).not.toHaveBeenCalled();
  await fireEvent.press(view.getByLabelText(/^Register in LOCUS/));
  expect(useWindowRisks).toHaveBeenCalledWith(['COMP 170', 'MATH 131', 'UCWR 110'], { forTerm: '1272' });
  expect(numbersShown(view)).toEqual(['5237', '4021', '3119']);
  expect(view.getByText(/in the order to enter them: the classes most likely to be full/)).toBeTruthy();
});

test('"Copy class numbers" copies the numbers in order and says what was copied', async () => {
  const view = await render(<RegisterInLocus sections={SCHEDULE} term={SPRING} registering />);
  await fireEvent.press(view.getByLabelText(/^Register in LOCUS/));
  await fireEvent.press(view.getByLabelText('Copy 3 class numbers'));
  expect(mockCopy).toHaveBeenCalledWith('3119, 4021, 5237');
  await waitFor(() => expect(view.getByText('Copied 3 class numbers.')).toBeTruthy());
});

test('the list with course names can be copied too', async () => {
  const view = await render(<RegisterInLocus sections={[COMP170]} term={SPRING} registering />);
  await fireEvent.press(view.getByLabelText(/^Register in LOCUS/));
  await fireEvent.press(view.getByLabelText('Copy the list with course names'));
  expect(mockCopy).toHaveBeenCalledWith('Class numbers for Spring 2027\nCOMP 170 section 001: class number 3119');
});

test('a copy that fails says so and what to do instead', async () => {
  mockCopy.mockResolvedValue('failed');
  const view = await render(<RegisterInLocus sections={SCHEDULE} term={SPRING} registering />);
  await fireEvent.press(view.getByLabelText(/^Register in LOCUS/));
  await fireEvent.press(view.getByLabelText('Copy 3 class numbers'));
  await waitFor(() => expect(view.getByText(/could not be copied\. Press and hold a number/)).toBeTruthy());
});

test('"Open LOCUS" opens LOCUS in the browser, and says it leaves the app', async () => {
  const view = await render(<RegisterInLocus sections={SCHEDULE} term={SPRING} registering />);
  await fireEvent.press(view.getByLabelText(/^Register in LOCUS/));
  expect(view.getByText(/Opens locus\.luc\.edu in your browser\./)).toBeTruthy();
  await fireEvent.press(view.getByLabelText('Open LOCUS in your browser'));
  expect(Linking.openURL).toHaveBeenCalledWith('https://locus.luc.edu');
});

test('LOCUS that will not open gives the address to type', async () => {
  Linking.openURL.mockRejectedValue(new Error('no browser'));
  const view = await render(<RegisterInLocus sections={SCHEDULE} term={SPRING} registering />);
  await fireEvent.press(view.getByLabelText(/^Register in LOCUS/));
  await fireEvent.press(view.getByLabelText('Open LOCUS in your browser'));
  await waitFor(() => expect(view.getByText(/Go to locus\.luc\.edu in your browser\./)).toBeTruthy());
});

test('closing it puts the list away', async () => {
  const view = await render(<RegisterInLocus sections={SCHEDULE} term={SPRING} registering />);
  await fireEvent.press(view.getByLabelText(/^Register in LOCUS/));
  await fireEvent.press(view.getByLabelText('Close class numbers'));
  expect(view.queryByText('Copy class numbers')).toBeNull();
});
