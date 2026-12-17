// StartupScreen — what shows between the launch screen and the app.
//
// It draws the launch screen's own picture in the same place (the app icon,
// fitted to the width, centred), so taking the launch screen down changes
// nothing the eye can see. If startup then takes more than a moment, a
// progress bar and a line saying what is loading appear under the logo, so a
// slow start never looks like a frozen one.
import React, { useEffect, useState } from 'react';
import { View, Text, Image, StyleSheet } from 'react-native';
import { startupProgress, SHOW_PROGRESS_AFTER_MS, SLOW_AFTER_MS } from '../startup';
import { hideLaunchScreen } from './StartupFailure';
import { MAROON, SURFACE } from '../theme';

export default function StartupScreen({ statuses }) {
  const [elapsed, setElapsed] = useState('none'); // none -> progress -> slow
  useEffect(() => {
    const show = setTimeout(() => setElapsed('progress'), SHOW_PROGRESS_AFTER_MS);
    const slow = setTimeout(() => setElapsed('slow'), SLOW_AFTER_MS);
    return () => { clearTimeout(show); clearTimeout(slow); };
  }, []);

  const { fraction, label } = startupProgress(statuses);
  const percent = Math.round(fraction * 100);

  return (
    <View style={s.page} onLayout={hideLaunchScreen}>
      <Image source={require('../assets/icon.png')} style={s.logo} resizeMode="contain" accessibilityIgnoresInvertColors />
      {elapsed !== 'none' ? (
        <View style={s.progress}>
          <View
            style={s.track}
            accessible
            accessibilityRole="progressbar"
            accessibilityLabel="Starting Rambler Registrar"
            accessibilityValue={{ min: 0, max: 100, now: percent }}
          >
            {/* Never empty: a bar with nothing in it reads as stuck. */}
            <View style={[s.fill, { width: `${Math.max(percent, 8)}%` }]} />
          </View>
          <Text style={s.label} accessibilityLiveRegion="polite">{label}</Text>
          {elapsed === 'slow' ? (
            <Text style={s.slow}>This is taking longer than usual. The app will open in a few seconds either way.</Text>
          ) : null}
        </View>
      ) : null}
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1, backgroundColor: MAROON, alignItems: 'center', justifyContent: 'center' },
  logo: { width: '100%', aspectRatio: 1 },
  // Over the lower part of the screen, so the logo does not move when it appears.
  progress: { position: 'absolute', left: 40, right: 40, bottom: '14%', alignItems: 'center' },
  track: { alignSelf: 'stretch', height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.3)', overflow: 'hidden' },
  fill: { height: 6, borderRadius: 3, backgroundColor: SURFACE },
  label: { color: SURFACE, fontSize: 17, marginTop: 14, textAlign: 'center' },
  slow: { color: SURFACE, fontSize: 14, lineHeight: 20, marginTop: 8, textAlign: 'center' },
});
