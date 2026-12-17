// widget-android.js — the Android half of the Home Screen widget.
//
// On iOS the widget is a separate Swift program and the app hands it a
// snapshot through shared storage (widget-bridge.js). On Android the widget
// is drawn from JS by react-native-android-widget, so "the native half" is
// this file:
//   - androidWidgetModule: the same three calls the iOS module answers
//     (writeSnapshot / clearSnapshot / readSnapshot), kept in AsyncStorage,
//     so widget-bridge.js needs no second code path;
//   - widgetTaskHandler: what Android runs, without the app open, when the
//     widget is added, resized or due its half-hourly refresh.
//
// Android refreshes a widget on its own at most every 30 minutes, so between
// refreshes the face can be up to half an hour behind (a class that just
// started may still read "NEXT CLASS"). Opening the app redraws it at once.
//
// Nothing here throws: a build without the widget library (Expo Go, an older
// build) just has no widget to redraw.

import React from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { requestWidgetUpdate } from 'react-native-android-widget';
import { widgetContent, widgetDisplay } from './widget-now';
import { TodayWidget } from './components/TodayWidget';

import {
  ANDROID_WIDGET_NAME, ANDROID_SNAPSHOT_KEY, NEXT_CLASS_SNAPSHOT_KEY, SEAT_WATCH_WIDGET_NAME,
  REGISTRATION_ANDROID_WIDGET_NAME, REGISTRATION_BRIDGE_KEY,
} from './widget-android-names';

export { ANDROID_WIDGET_NAME, ANDROID_SNAPSHOT_KEY };

// The stored text -> a snapshot object, null (nothing stored), or
// 'unreadable' (something is stored that isn't JSON).
export function parseStored(raw) {
  if (raw == null || raw === '') return null;
  try {
    const value = JSON.parse(raw);
    return value && typeof value === 'object' ? value : 'unreadable';
  } catch (e) {
    return 'unreadable';
  }
}

/** What the widget should show at `now`, from what is stored. */
export async function loadDisplay(now = new Date(), storage = AsyncStorage) {
  let read;
  try {
    read = parseStored(await storage.getItem(ANDROID_SNAPSHOT_KEY));
  } catch (e) {
    read = 'unreadable';
  }
  return widgetDisplay(widgetContent(read, now), now);
}

// Redraw every Today widget on the home screen. Resolves false when there is
// none to draw or no widget library in this build.
export async function redrawTodayWidget(now = new Date(), storage = AsyncStorage) {
  try {
    const display = await loadDisplay(now, storage);
    let found = true;
    await requestWidgetUpdate({
      widgetName: ANDROID_WIDGET_NAME,
      renderWidget: (info) => <TodayWidget display={display} height={info && info.height} />,
      widgetNotFound: () => { found = false; },
    });
    return found;
  } catch (e) {
    console.log('[widget] android redraw skipped:', e.message || String(e));
    return false;
  }
}

// widget-bridge.js keeps more than one snapshot through the same three calls,
// each under its own key (the next-class one, the registration one). The
// next-class snapshot keeps the key the Today widget reads; any other gets a
// key of its own, so one never overwrites another.
const storageKeyFor = (key) =>
  (!key || key === NEXT_CLASS_SNAPSHOT_KEY ? ANDROID_SNAPSHOT_KEY : `${ANDROID_SNAPSHOT_KEY}:${key}`);
// Which Android widget is drawn from which snapshot: redraw it when its
// snapshot changes.
const drawsTodayWidget = (key) => !key || key === NEXT_CLASS_SNAPSHOT_KEY;
async function redrawFor(key) {
  if (drawsTodayWidget(key)) {
    await redrawTodayWidget();
  } else if (key === REGISTRATION_BRIDGE_KEY) {
    // Its own file, loaded only when needed (registration-android.js).
    await require('./registration-android').redrawRegistrationWidget();
  }
}

// The calls widget-bridge.js makes on a native module, with the iOS module's
// argument order. `group` and `kind` mean nothing on Android.
export const androidWidgetModule = {
  async writeSnapshot(json, _group, key) {
    await AsyncStorage.setItem(storageKeyFor(key), json);
    await redrawFor(key);
    return true; // stored: the widget draws it now or when it is next added
  },
  async clearSnapshot(_group, key) {
    await AsyncStorage.removeItem(storageKeyFor(key));
    await redrawFor(key);
    return true;
  },
  readSnapshot(_group, key) {
    return AsyncStorage.getItem(storageKeyFor(key));
  },
};

/**
 * Runs headless when Android asks for a widget: added to the home screen,
 * resized, its periodic refresh, or a button on it. The Today widget draws
 * from what is stored and never reads the network or the account.
 */
export async function widgetTaskHandler(props) {
  const info = props && props.widgetInfo;
  if (!info) return;
  if (info.widgetName === SEAT_WATCH_WIDGET_NAME) {
    // The seat-watch widget has its own file (it reads the account).
    await require('./seat-watch-android').seatWatchTaskHandler(props);
    return;
  }
  if (info.widgetName === REGISTRATION_ANDROID_WIDGET_NAME) {
    await require('./registration-android').registrationTaskHandler(props);
    return;
  }
  if (info.widgetName !== ANDROID_WIDGET_NAME) return;
  switch (props.widgetAction) {
    case 'WIDGET_ADDED':
    case 'WIDGET_UPDATE':
    case 'WIDGET_RESIZED': {
      const display = await loadDisplay(new Date());
      props.renderWidget(<TodayWidget display={display} height={info.height} />);
      break;
    }
    default:
      break; // taps open the app or the day map natively; nothing to do on delete
  }
}
