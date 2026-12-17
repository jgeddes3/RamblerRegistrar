// scan-device.test.js — getting a photo of a LOCUS page and reading its text.
import { Platform } from 'react-native';

const mockPicker = { camera: 'granted', result: null, throws: false };
jest.mock('expo-image-picker', () => ({
  requestCameraPermissionsAsync: jest.fn(async () => ({ status: mockPicker.camera })),
  launchCameraAsync: jest.fn(async () => {
    if (mockPicker.throws) throw new Error('camera unavailable');
    return mockPicker.result;
  }),
  launchImageLibraryAsync: jest.fn(async () => mockPicker.result),
}));

// The text reader: present or absent, per test.
const mockReader = { present: true, supported: true, lines: [], throws: false };
jest.mock('expo-text-extractor', () => {
  if (!mockReader.present) throw new Error("Cannot find native module 'ExpoTextExtractor'");
  return {
    get isSupported() { return mockReader.supported; },
    extractTextFromImage: jest.fn(async () => {
      if (mockReader.throws) throw new Error('could not decode image');
      return mockReader.lines;
    }),
  };
}, { virtual: false });

import * as ImagePicker from 'expo-image-picker';
import { scanSupported, pickPage, readPageText, __resetScanDeviceForTests } from '../scan-device';

beforeEach(() => {
  jest.resetModules();
  __resetScanDeviceForTests();
  Platform.OS = 'ios';
  Object.assign(mockPicker, { camera: 'granted', result: null, throws: false });
  Object.assign(mockReader, { present: true, supported: true, lines: [], throws: false });
  jest.clearAllMocks();
});

describe('scanSupported', () => {
  test('true on a phone whose build has the text reader', () => {
    expect(scanSupported()).toBe(true);
  });
  test('false in a build made before the reader was added, without throwing', () => {
    mockReader.present = false;
    expect(() => scanSupported()).not.toThrow();
    expect(scanSupported()).toBe(false);
  });
  test('false when the phone says it cannot', () => {
    mockReader.supported = false;
    expect(scanSupported()).toBe(false);
  });
  test('false on web', () => {
    Platform.OS = 'web';
    expect(scanSupported()).toBe(false);
  });
});

describe('pickPage', () => {
  const picked = { canceled: false, assets: [{ uri: 'file:///tmp/page.jpg' }] };

  test('a photo from the camera, full size and unedited', async () => {
    mockPicker.result = picked;
    expect(await pickPage('camera')).toEqual({ state: 'picked', uri: 'file:///tmp/page.jpg' });
    expect(ImagePicker.launchCameraAsync).toHaveBeenCalledWith({ mediaTypes: ['images'], allowsEditing: false, quality: 1 });
  });

  test('a screenshot from the library needs no camera permission', async () => {
    mockPicker.result = picked;
    mockPicker.camera = 'denied';
    expect(await pickPage('library')).toEqual({ state: 'picked', uri: 'file:///tmp/page.jpg' });
    expect(ImagePicker.requestCameraPermissionsAsync).not.toHaveBeenCalled();
  });

  test('a refused camera is "denied", and the camera is not opened', async () => {
    mockPicker.camera = 'denied';
    expect(await pickPage('camera')).toEqual({ state: 'denied' });
    expect(ImagePicker.launchCameraAsync).not.toHaveBeenCalled();
  });

  test('backing out is "cancelled"', async () => {
    mockPicker.result = { canceled: true, assets: null };
    expect(await pickPage('library')).toEqual({ state: 'cancelled' });
  });

  test('a picker that breaks is "failed", not a crash', async () => {
    mockPicker.throws = true;
    expect(await pickPage('camera')).toEqual({ state: 'failed' });
    mockPicker.throws = false;
    mockPicker.result = { canceled: false, assets: [] };
    expect(await pickPage('library')).toEqual({ state: 'failed' });
  });
});

describe('readPageText', () => {
  test('gives the lines the phone read, one per line', async () => {
    mockReader.lines = ['COMP 170 - Introduction', '3119 001 LEC', 42, null];
    expect(await readPageText('file:///tmp/page.jpg')).toBe('COMP 170 - Introduction\n3119 001 LEC');
  });
  test('a picture with no text on it is an empty string', async () => {
    expect(await readPageText('file:///tmp/cat.jpg')).toBe('');
  });
  test('a picture that cannot be read is null', async () => {
    mockReader.throws = true;
    expect(await readPageText('file:///tmp/page.jpg')).toBeNull();
  });
  test('with no picture, null', async () => {
    expect(await readPageText('')).toBeNull();
  });
  test('in a build with no reader, null', async () => {
    mockReader.present = false;
    expect(await readPageText('file:///tmp/page.jpg')).toBeNull();
  });
});
