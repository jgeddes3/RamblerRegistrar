// StartupFailure — the screen shown when the app cannot start or a screen
// breaks, in place of a launch screen that never goes away or a crash.
//
// Deliberately bare: only React Native's own pieces, no theme file, no custom
// font, nothing of the app's and nothing of Expo's at load. index.js shows it
// when loading the app itself failed, so anything it leaned on could be the
// thing that is broken. (The one time this was needed, every Expo library on
// the phone was missing: see index.js.)
import React, { useEffect } from 'react';
import { View, Text, ScrollView, TouchableOpacity, StyleSheet } from 'react-native';

const MAROON = '#A30046';
const WHITE = '#FFFFFF';

// The launch-screen library is asked for only when it is used, inside a try:
// if it cannot load, the phone takes the launch screen down by itself once
// this screen is drawn, because nothing ever asked it to hold on.
export const hideLaunchScreen = () => {
  try {
    const hiding = require('expo-splash-screen').hideAsync();
    if (hiding && typeof hiding.catch === 'function') hiding.catch(() => {});
  } catch (e) {
    // Already down, or not there (web, or the library is missing).
  }
};

export default function StartupFailure({ title, message, detail, onRetry }) {
  // Whatever happened, the launch screen must not stay over this.
  useEffect(() => { hideLaunchScreen(); }, []);
  return (
    <View style={s.page} onLayout={hideLaunchScreen}>
      <ScrollView contentContainerStyle={s.content}>
        <Text accessibilityRole="header" style={s.title}>{title}</Text>
        <Text style={s.message}>{message}</Text>
        {onRetry ? (
          <TouchableOpacity style={s.button} onPress={onRetry} accessibilityRole="button">
            <Text style={s.buttonText}>Try again</Text>
          </TouchableOpacity>
        ) : null}
        {detail ? (
          <View style={s.detailBox}>
            <Text style={s.detailLabel}>What went wrong</Text>
            <Text style={s.detail} selectable>{detail}</Text>
          </View>
        ) : null}
      </ScrollView>
    </View>
  );
}

/**
 * The root component for an app whose own code failed to load (index.js).
 * There is nothing to retry inside the app in that case: it has to be closed
 * and opened again.
 */
export function failureRoot(detail) {
  return function AppFailedToLoad() {
    return (
      <StartupFailure
        title="Rambler Registrar could not start"
        message="Close the app and open it again. If you see this again, send a picture of this screen to the developer."
        detail={detail}
      />
    );
  };
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: MAROON },
  content: { flexGrow: 1, justifyContent: 'center', padding: 28 },
  title: { color: WHITE, fontSize: 24, fontWeight: '600' },
  message: { color: WHITE, fontSize: 17, lineHeight: 24, marginTop: 12 },
  button: {
    marginTop: 24, minHeight: 48, borderRadius: 8, backgroundColor: WHITE,
    alignItems: 'center', justifyContent: 'center',
  },
  buttonText: { color: MAROON, fontSize: 17, fontWeight: '600' },
  detailBox: { marginTop: 28, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: WHITE, paddingTop: 12 },
  detailLabel: { color: WHITE, fontSize: 13, fontWeight: '600' },
  detail: { color: WHITE, fontSize: 13, lineHeight: 18, marginTop: 4 },
});
