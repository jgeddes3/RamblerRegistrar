// seat-alerts-pause.js — pausing seat alerts, and the Android Quick Settings
// tile that asks for it.
//
// What "paused" means: this phone's push address is taken off the account
// (users/{uid}.expoPushToken). The backend's seat poller sends nothing to an
// account without one, so no alert arrives, with the app open or closed.
// Resuming registers the phone again. A seat that opens while alerts are
// paused is not announced afterwards: paused means missed, and the screens
// that show the pause say so.
//
// The choice is kept on the phone, tagged with the account, so the app does
// not quietly register the phone again on its next launch (App.js's
// PushTokenGate checks it).
//
// The tile (modules/rambler-android) cannot do any of this itself: it has no
// session. A tap opens the app with an address,
//   ramblerregistrar://seat-alerts?pause=1   (or pause=0)
// and components/SeatAlertsPauseGate.js applies it. This file is the pure
// parts and the store; nothing here throws.

import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { LINK_SCHEME } from './widget-link';

export const SEAT_ALERTS_PAUSED_KEY = '@rambler_seat_alerts_paused';
export const SEAT_ALERTS_HOST = 'seat-alerts';

// ---- the address the tile opens the app with -----------------------------------
/**
 * -> { pause: true | false | null } for one of ours (null = just open the
 *    app, nothing asked), or null when the URL is something else.
 */
export function parseSeatAlertsLink(url) {
  if (typeof url !== 'string') return null;
  const match = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)\/?(?:\?([^#]*))?(?:#.*)?$/i.exec(url.trim());
  if (!match) return null;
  const [, scheme, host, query = ''] = match;
  if (scheme.toLowerCase() !== LINK_SCHEME || host.toLowerCase() !== SEAT_ALERTS_HOST) return null;
  let pause = null;
  for (const pair of query.split('&')) {
    const [key, value] = pair.split('=');
    if (key === 'pause' && (value === '1' || value === '0')) pause = value === '1';
  }
  return { pause };
}

// ---- the store ---------------------------------------------------------------------
// { uid, paused }: whose choice this is. uid undefined = not read yet.
let _state = { uid: undefined, paused: false };
const _listeners = new Set();
const subscribe = (l) => { _listeners.add(l); return () => _listeners.delete(l); };
const setState = (next) => {
  if (next.uid === _state.uid && next.paused === _state.paused) return;
  _state = next;
  _listeners.forEach((l) => l());
};
export const getSeatAlertsPause = () => _state;

/** { uid, paused }; uid is undefined until this account's choice has been read. */
export function useSeatAlertsPause() {
  return useSyncExternalStore(subscribe, getSeatAlertsPause, getSeatAlertsPause);
}

/** Read this account's choice from the phone. A failed read counts as not paused. */
export async function hydrateSeatAlertsPause(storage, uid) {
  let paused = false;
  try {
    const raw = uid ? await storage.getItem(SEAT_ALERTS_PAUSED_KEY) : null;
    const value = raw ? JSON.parse(raw) : null;
    paused = !!value && value.uid === uid && value.paused === true;
  } catch (e) {
    paused = false;
  }
  setState({ uid: uid || null, paused });
  return paused;
}

/**
 * Pause or resume seat alerts for this account on this phone.
 * api: { saveUserProfile, registerAndSaveToken }.
 * Resolves:
 *   'paused'    the phone is off the account; no alerts will come
 *   'resumed'   the phone is registered again
 *   'no-token'  resumed, but the phone could not be registered (notifications
 *               are off for the app, or it is offline): alerts will not arrive
 *               until that is fixed
 *   'failed'    the pause could not be saved: alerts are still on
 */
export async function setSeatAlertsPaused({ uid, paused, api, storage }) {
  if (!uid || !api || !storage) return 'failed';
  try {
    if (paused) {
      // The account first: if this fails, alerts are honestly still on.
      const saved = await api.saveUserProfile(uid, { expoPushToken: null });
      if (!saved) return 'failed';
      await storage.setItem(SEAT_ALERTS_PAUSED_KEY, JSON.stringify({ uid, paused: true })).catch(() => {});
      setState({ uid, paused: true });
      return 'paused';
    }
    await storage.removeItem(SEAT_ALERTS_PAUSED_KEY).catch(() => {});
    setState({ uid, paused: false });
    const token = await api.registerAndSaveToken(uid);
    return token ? 'resumed' : 'no-token';
  } catch (e) {
    console.log('[seat-alerts] pause change skipped:', e.message || String(e));
    return 'failed';
  }
}

// ---- the tile ------------------------------------------------------------------------
let _native; // undefined = not looked up yet, null = not in this build
function native() {
  if (_native === undefined) {
    try {
      _native = Platform.OS === 'android' ? requireOptionalNativeModule('RamblerAndroid') || null : null;
    } catch (e) {
      _native = null;
    }
  }
  return _native;
}

export const seatAlertsTileSupported = () => !!native();

/** Tell the Quick Settings tile what to show. Resolves false where there is no tile. */
export async function syncSeatAlertsTile({ signedIn, paused, watching }) {
  const mod = native();
  if (!mod) return false;
  try {
    const count = Number.isFinite(watching) && watching > 0 ? Math.floor(watching) : 0;
    return (await mod.setSeatAlertsTile(signedIn === true, paused === true, count)) === true;
  } catch (e) {
    console.log('[seat-alerts] tile not updated:', e.message || String(e));
    return false;
  }
}

export function __resetSeatAlertsPauseForTests() {
  _state = { uid: undefined, paused: false };
  _listeners.clear();
  _native = undefined;
}
