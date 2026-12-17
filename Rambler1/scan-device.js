// scan-device.js — the device side of scan to import: getting a photo, and
// reading the text off it.
//
// The text is read ON THE PHONE (Apple's Vision on iPhone, Google's ML Kit on
// Android, through expo-text-extractor). The photo is not uploaded anywhere
// and is not kept: the app only holds the text it read, for as long as the
// Import page is open.
//
// Same contract as push.js: nothing here throws, and where the phone cannot
// do it (web, Expo Go, a build made before this was added) it says so
// instead.

import { Platform } from 'react-native';
import * as ImagePicker from 'expo-image-picker';

// The text reader is a native module that is simply absent from older builds
// and Expo Go, and asking for it there throws. So it is asked for late, once,
// and "not there" is an answer.
let reader; // undefined = not asked yet, null = not there
function textReader() {
  if (reader !== undefined) return reader;
  reader = null;
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return reader;
  try {
    // eslint-disable-next-line global-require
    const mod = require('expo-text-extractor');
    if (mod && mod.isSupported && typeof mod.extractTextFromImage === 'function') reader = mod;
  } catch (e) {
    reader = null;
  }
  return reader;
}

/** Whether this phone, in this build, can read text off a photo. */
export const scanSupported = () => !!textReader();

/**
 * source: 'camera' | 'library'.
 * -> { state: 'picked', uri } | { state: 'cancelled' } | { state: 'denied' } | { state: 'failed' }
 * denied: the app may not use the camera (or the photos) on this phone.
 */
export async function pickPage(source) {
  try {
    if (source === 'camera') {
      const { status } = await ImagePicker.requestCameraPermissionsAsync();
      if (status !== 'granted') return { state: 'denied' };
    }
    // Full size, no editing step: a cropped or shrunk page loses its small print.
    const options = { mediaTypes: ['images'], allowsEditing: false, quality: 1 };
    const result = source === 'camera'
      ? await ImagePicker.launchCameraAsync(options)
      : await ImagePicker.launchImageLibraryAsync(options);
    if (!result || result.canceled) return { state: 'cancelled' };
    const asset = result.assets && result.assets[0];
    return asset && asset.uri ? { state: 'picked', uri: asset.uri } : { state: 'failed' };
  } catch (e) {
    return { state: 'failed' };
  }
}

/**
 * The text on the picture at `uri`, one read line per line, or null when it
 * could not be read at all. '' when it was read and there is no text on it.
 */
export async function readPageText(uri) {
  const mod = textReader();
  if (!mod || !uri) return null;
  try {
    const lines = await mod.extractTextFromImage(uri);
    return (Array.isArray(lines) ? lines : []).filter((l) => typeof l === 'string').join('\n');
  } catch (e) {
    return null;
  }
}

export function __resetScanDeviceForTests() {
  reader = undefined;
}
