// registration-android.js — the Android registration widget: drawing it from
// the stored registration snapshot, and what Android's widget task does for
// it.
//
// The snapshot is the one the app already keeps for the iOS registration
// widget (registration-plan.js, written through widget-bridge.js by
// RegistrationWidgetGate). On Android it lands in AsyncStorage under its own
// key (widget-android.js), and this file draws from there. It never reads the
// network or the account: the day count moves on by itself each time Android
// asks for a redraw (every half hour at most), and the app rewrites the
// snapshot when the time or the classes change.
//
// Nothing here throws.

import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { registrationContent, registrationDisplay } from './registration-widget-now';
import { RegistrationAndroidWidget } from './components/RegistrationAndroidWidget';
import { REGISTRATION_ANDROID_WIDGET_NAME, REGISTRATION_STORAGE_KEY } from './widget-android-names';

function parse(raw) {
  if (raw == null || raw === '') return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : 'unreadable';
  } catch (e) {
    return 'unreadable';
  }
}

/** What the widget should show at `now`, from what is stored. */
export async function loadRegistrationDisplay(now = new Date(), storage = AsyncStorage) {
  let read;
  try {
    read = parse(await storage.getItem(REGISTRATION_STORAGE_KEY));
  } catch (e) {
    read = 'unreadable';
  }
  return registrationDisplay(registrationContent(read, now), now);
}

/** Redraw every registration widget on the home screen. False when there is none. */
export async function redrawRegistrationWidget(now = new Date(), storage = AsyncStorage) {
  try {
    const display = await loadRegistrationDisplay(now, storage);
    let found = true;
    await requestWidgetUpdate({
      widgetName: REGISTRATION_ANDROID_WIDGET_NAME,
      renderWidget: (info) => <RegistrationAndroidWidget display={display} height={info && info.height} />,
      widgetNotFound: () => { found = false; },
    });
    return found;
  } catch (e) {
    console.log('[widget] android registration redraw skipped:', e.message || String(e));
    return false;
  }
}

/** Added, resized, or the periodic refresh: draw from what is stored. */
export async function registrationTaskHandler(props) {
  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED': {
      const display = await loadRegistrationDisplay(new Date());
      props.renderWidget(<RegistrationAndroidWidget display={display} height={props.widgetInfo.height} />);
      break;
    }
    default:
      break; // a tap opens the app natively
  }
}
