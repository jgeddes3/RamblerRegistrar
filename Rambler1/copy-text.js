// copy-text.js — put a piece of text on the clipboard.
//
// -> 'copied'   it is on the clipboard
//    'shared'   this build has no clipboard, so the phone's share sheet was
//               shown instead (it has Copy in it) and the student used it
//    'failed'   neither worked, or the share sheet was dismissed
//
// The clipboard is a native module (expo-clipboard) that a build made before
// it was added does not have, and asking for it there throws. So it is asked
// for late, and the share sheet stands in. Web uses the browser's clipboard.
// Never throws.

import { Platform, Share } from 'react-native';

let clipboard; // undefined = not asked yet, null = not there
function nativeClipboard() {
  if (clipboard !== undefined) return clipboard;
  clipboard = null;
  try {
    // eslint-disable-next-line global-require
    const mod = require('expo-clipboard');
    if (mod && typeof mod.setStringAsync === 'function') clipboard = mod;
  } catch (e) {
    clipboard = null;
  }
  return clipboard;
}

export async function copyText(text) {
  const value = typeof text === 'string' ? text : '';
  if (!value) return 'failed';

  if (Platform.OS === 'web') {
    try {
      await globalThis.navigator.clipboard.writeText(value);
      return 'copied';
    } catch (e) {
      return 'failed';
    }
  }

  const mod = nativeClipboard();
  if (mod) {
    try {
      // false only where the platform refuses; then fall through to sharing.
      if ((await mod.setStringAsync(value)) !== false) return 'copied';
    } catch (e) {
      // fall through
    }
  }

  try {
    const result = await Share.share({ message: value });
    return result && result.action === Share.dismissedAction ? 'failed' : 'shared';
  } catch (e) {
    return 'failed';
  }
}

export function __resetCopyTextForTests() {
  clipboard = undefined;
}
