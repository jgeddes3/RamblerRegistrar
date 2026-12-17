// ImportScreen.test.js — "Import from LOCUS": nothing is added or saved
// before the student confirms it.
// RNTL v14: render() is ASYNC — always `await render(...)`.
import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';

jest.mock('@expo/vector-icons', () => ({ Ionicons: 'Ionicons' }));
jest.mock('../AppContext', () => ({ useAppContext: () => ({ user: { uid: 'student-1', isAnonymous: false } }) }));
jest.mock('../term', () => ({
  useRegistrationTerm: () => ({ code: '1272', label: 'Spring 2027' }),
  scheduleTermOptions: (term) => [{ code: '1266', label: 'Fall 2026' }, term],
}));
jest.mock('../firestore-data', () => ({
  getSectionsByClassNumbers: jest.fn(),
  getCourseSections: jest.fn(),
  addSectionToSchedule: jest.fn(),
}));

const mockDevice = { supported: true, page: { state: 'picked', uri: 'file:///page.jpg' }, text: 'page text' };
jest.mock('../scan-device', () => ({
  scanSupported: () => mockDevice.supported,
  pickPage: jest.fn(async () => mockDevice.page),
  readPageText: jest.fn(async () => mockDevice.text),
}));

const mockInterpret = jest.fn();
const mockAdd = jest.fn();
jest.mock('../scan-import', () => ({
  interpretScan: (...args) => mockInterpret(...args),
  addScannedSections: (...args) => mockAdd(...args),
  addedSummary: (did, label) => `${did.added.length} added to ${label}`,
}));

const mockSaveWindow = jest.fn(async () => true);
jest.mock('../registration-window-store', () => ({ saveWindow: (...args) => mockSaveWindow(...args) }));

import ImportScreen from '../screens/ImportScreen';
import { pickPage, readPageText } from '../scan-device';

const SPRING = { code: '1272', label: 'Spring 2027' };
const COMP170 = {
  class_number: '3119', subject: 'COMP', catalog_number: '170', section_number: '001', title: 'Intro to OOP',
  meeting_days: 'TuTh', meeting_time_start: '1:00PM', meeting_time_end: '2:15PM', building: 'Dumbach Hall', status: 'Open',
};
const MATH131 = {
  class_number: '4021', subject: 'MATH', catalog_number: '131', section_number: '002', title: 'Applied Calculus I',
  meeting_days: 'MoWeFr', meeting_time_start: '9:20AM', meeting_time_end: '10:10AM', building: 'Cuneo Hall', status: 'Closed',
};
const FOUND_CLASSES = {
  state: 'found',
  classes: { term: SPRING, matches: [{ section: COMP170, why: 'class-number' }, { section: MATH131, why: 'class-number' }], unsure: [] },
  appointment: null,
};

const navigation = { navigate: jest.fn() };

beforeEach(() => {
  jest.clearAllMocks();
  Object.assign(mockDevice, { supported: true, page: { state: 'picked', uri: 'file:///page.jpg' }, text: 'page text' });
  mockInterpret.mockResolvedValue(FOUND_CLASSES);
  mockAdd.mockResolvedValue({ added: [COMP170, MATH131], already: [], failed: [], full: false });
});

test('says what it does with the picture before asking for one', async () => {
  const view = await render(<ImportScreen navigation={navigation} />);
  expect(view.getByText(/The picture is not uploaded or kept\./)).toBeTruthy();
  expect(view.getByLabelText('Take a photo of a LOCUS page')).toBeTruthy();
  expect(view.getByLabelText('Choose a screenshot of a LOCUS page')).toBeTruthy();
});

test('a photo is read, and the classes found are listed ticked, with nothing added yet', async () => {
  const view = await render(<ImportScreen navigation={navigation} />);
  await fireEvent.press(view.getByLabelText('Take a photo of a LOCUS page'));
  await waitFor(() => expect(view.getByText('Classes found for Spring 2027')).toBeTruthy());
  expect(pickPage).toHaveBeenCalledWith('camera');
  expect(readPageText).toHaveBeenCalledWith('file:///page.jpg');
  expect(mockInterpret.mock.calls[0][0]).toMatchObject({ text: 'page text', terms: [{ code: '1266', label: 'Fall 2026' }, SPRING] });
  expect(view.getByText('COMP 170 Section 001')).toBeTruthy();
  expect(view.getByText('TuTh 1:00PM to 2:15PM, Dumbach Hall')).toBeTruthy();
  expect(view.getByText('Class number 3119')).toBeTruthy();
  expect(view.getByText('Closed in LOCUS')).toBeTruthy(); // MATH 131
  expect(view.getAllByRole('checkbox').every((c) => c.props.accessibilityState.checked)).toBe(true);
  expect(mockAdd).not.toHaveBeenCalled();
});

test('only the ticked classes are added, to the term they were found in', async () => {
  const view = await render(<ImportScreen navigation={navigation} />);
  await fireEvent.press(view.getByLabelText('Choose a screenshot of a LOCUS page'));
  await waitFor(() => expect(view.getByText('Classes found for Spring 2027')).toBeTruthy());
  await fireEvent.press(view.getByLabelText(/^MATH 131 Section 002/)); // untick
  mockAdd.mockResolvedValue({ added: [COMP170], already: [], failed: [], full: false });
  await fireEvent.press(view.getByLabelText('Add 1 class to my Spring 2027 schedule'));
  await waitFor(() => expect(view.getByText('1 added to Spring 2027')).toBeTruthy());
  expect(mockAdd).toHaveBeenCalledTimes(1);
  expect(mockAdd.mock.calls[0][0]).toMatchObject({ uid: 'student-1', termCode: '1272', sections: [COMP170] });
  await fireEvent.press(view.getByLabelText('Open my schedule'));
  expect(navigation.navigate).toHaveBeenCalledWith('Schedule');
});

test('with every class unticked the button cannot be pressed', async () => {
  const view = await render(<ImportScreen navigation={navigation} />);
  await fireEvent.press(view.getByLabelText('Take a photo of a LOCUS page'));
  await waitFor(() => expect(view.getByText('Classes found for Spring 2027')).toBeTruthy());
  await fireEvent.press(view.getByLabelText(/^COMP 170 Section 001/));
  await fireEvent.press(view.getByLabelText(/^MATH 131 Section 002/));
  const button = view.getByLabelText('Add 0 classes to my Spring 2027 schedule');
  expect(button.props.accessibilityState.disabled).toBe(true);
  await fireEvent.press(button);
  expect(mockAdd).not.toHaveBeenCalled();
});

test('a registration time is shown, and saved only when the student presses Save', async () => {
  mockInterpret.mockResolvedValue({
    state: 'found', classes: null,
    appointment: { opensAt: new Date(2026, 10, 9, 9, 30), termCode: '1272', termLabel: 'Spring 2027' },
  });
  const view = await render(<ImportScreen navigation={navigation} />);
  await fireEvent.press(view.getByLabelText('Take a photo of a LOCUS page'));
  await waitFor(() => expect(view.getByText('Registration time found')).toBeTruthy());
  expect(view.getByText(/Mon, Nov 9 at 9:30 AM, for Spring 2027\./)).toBeTruthy();
  expect(mockSaveWindow).not.toHaveBeenCalled();
  await fireEvent.press(view.getByLabelText('Save as my registration time'));
  await waitFor(() => expect(view.getByText(/Saved as your registration time\./)).toBeTruthy());
  expect(mockSaveWindow).toHaveBeenCalledWith({ uid: 'student-1', termCode: '1272', opensAt: new Date(2026, 10, 9, 9, 30) });
});

test('a course whose section could not be read is named, with a way to pick it', async () => {
  mockInterpret.mockResolvedValue({
    state: 'found', classes: { term: SPRING, matches: [], unsure: [{ code: 'COMP 170', count: 2 }] }, appointment: null,
  });
  const view = await render(<ImportScreen navigation={navigation} />);
  await fireEvent.press(view.getByLabelText('Take a photo of a LOCUS page'));
  await waitFor(() => expect(view.getByText('Named on the page, section not read')).toBeTruthy());
  expect(view.getByText(/COMP 170 \(2 sections in Spring 2027\)\./)).toBeTruthy();
  await fireEvent.press(view.getByLabelText('Open Search'));
  expect(navigation.navigate).toHaveBeenCalledWith('Search');
});

test('nothing found says what a picture needs, and offers another try', async () => {
  mockInterpret.mockResolvedValue({ state: 'nothing' });
  const view = await render(<ImportScreen navigation={navigation} />);
  await fireEvent.press(view.getByLabelText('Take a photo of a LOCUS page'));
  await waitFor(() => expect(view.getByText('Nothing could be read from that')).toBeTruthy());
  await fireEvent.press(view.getByLabelText('Try another page'));
  expect(view.getByLabelText('Take a photo of a LOCUS page')).toBeTruthy();
});

test('classes that could not be checked offer Try again on the same page', async () => {
  mockInterpret.mockResolvedValueOnce({ state: 'failed' });
  const view = await render(<ImportScreen navigation={navigation} />);
  await fireEvent.press(view.getByLabelText('Take a photo of a LOCUS page'));
  await waitFor(() => expect(view.getByText('The classes could not be checked')).toBeTruthy());
  await fireEvent.press(view.getByLabelText('Try again'));
  await waitFor(() => expect(view.getByText('Classes found for Spring 2027')).toBeTruthy());
  expect(pickPage).toHaveBeenCalledTimes(1); // the page was not asked for again
  expect(mockInterpret).toHaveBeenCalledTimes(2);
});

test('a refused camera says so and points to the screenshot', async () => {
  mockDevice.page = { state: 'denied' };
  const view = await render(<ImportScreen navigation={navigation} />);
  await fireEvent.press(view.getByLabelText('Take a photo of a LOCUS page'));
  await waitFor(() => expect(view.getByText(/not allowed to use the camera/)).toBeTruthy());
  expect(mockInterpret).not.toHaveBeenCalled();
});

test('backing out of the camera changes nothing', async () => {
  mockDevice.page = { state: 'cancelled' };
  const view = await render(<ImportScreen navigation={navigation} />);
  await fireEvent.press(view.getByLabelText('Take a photo of a LOCUS page'));
  await waitFor(() => expect(pickPage).toHaveBeenCalled());
  expect(view.getByLabelText('Take a photo of a LOCUS page')).toBeTruthy();
  expect(mockInterpret).not.toHaveBeenCalled();
});

test('a picture the phone cannot read points to pasting', async () => {
  mockDevice.text = null;
  const view = await render(<ImportScreen navigation={navigation} />);
  await fireEvent.press(view.getByLabelText('Take a photo of a LOCUS page'));
  await waitFor(() => expect(view.getByText(/could not be read on this phone/)).toBeTruthy());
  expect(mockInterpret).not.toHaveBeenCalled();
});

test('pasted text is read the same way', async () => {
  const view = await render(<ImportScreen navigation={navigation} />);
  const read = view.getByLabelText('Read the pasted text');
  expect(read.props.accessibilityState.disabled).toBe(true); // nothing pasted yet
  await fireEvent.changeText(view.getByLabelText('Text copied from a LOCUS page'), 'COMP 170 - 001 (3119)');
  await fireEvent.press(view.getByLabelText('Read the pasted text'));
  await waitFor(() => expect(view.getByText('Classes found for Spring 2027')).toBeTruthy());
  expect(mockInterpret.mock.calls[0][0].text).toBe('COMP 170 - 001 (3119)');
  expect(pickPage).not.toHaveBeenCalled();
});

test('a build that cannot read photos offers only pasting, and says why', async () => {
  mockDevice.supported = false;
  const view = await render(<ImportScreen navigation={navigation} />);
  expect(view.queryByLabelText('Take a photo of a LOCUS page')).toBeNull();
  expect(view.getByText(/This version of the app cannot read a photo\./)).toBeTruthy();
  expect(view.getByLabelText('Text copied from a LOCUS page')).toBeTruthy();
});
