// RegistrationAndroidWidget — the Android Home Screen widget for
// registration: how far off the student's window is, when exactly, and the
// classes to register for with the class numbers LOCUS asks for.
//
// The Android counterpart of the iOS registration widget, drawn with
// react-native-android-widget's primitives like TodayWidget. The words come
// from registration-widget-now.js (the same ones iOS shows); the list scrolls
// and the widget resizes. A tap opens the app at the registration address
// the iOS widget uses (widget-link.js).

import React from 'react';
import { FlexWidget, TextWidget, ListWidget } from 'react-native-android-widget';
import { LINK_SCHEME, REGISTRATION_HOST } from '../widget-link';
import { MAROON, INK, STONE, HAIRLINE, SURFACE, WARN, DANGER } from '../theme';

const SERIF = 'CormorantGaramond-SemiBold';
export const REGISTRATION_URI = `${LINK_SCHEME}://${REGISTRATION_HOST}`;

// Below this height there is room for the countdown but not for the list.
export const COMPACT_MAX_HEIGHT = 150;

const frame = {
  height: 'match_parent',
  width: 'match_parent',
  backgroundColor: SURFACE,
  borderRadius: 16,
  padding: 12,
  flexDirection: 'column',
};

// What a risky class is marked with, and in which colour.
const RISK = {
  full: { text: 'May be full', color: DANGER.fg },
  tight: { text: 'Tight', color: WARN.fg },
};

/**
 * display: registration-widget-now.registrationDisplay()'s result.
 * height: the widget's height in dp (widgetInfo.height), when known.
 */
export function RegistrationAndroidWidget({ display, height }) {
  if (!display || display.kind === 'message') {
    return (
      <FlexWidget style={{ ...frame, justifyContent: 'center' }} clickAction="OPEN_APP">
        <TextWidget
          text={display ? display.title : 'Registration'}
          style={{ fontSize: 18, fontFamily: SERIF, color: MAROON }}
        />
        <TextWidget
          text={display ? display.detail : 'Open the app to refresh your registration time.'}
          style={{ fontSize: 14, color: INK, marginTop: 4 }}
          maxLines={3}
        />
      </FlexWidget>
    );
  }

  const compact = Number.isFinite(height) && height < COMPACT_MAX_HEIGHT;
  const showRows = !compact && display.rows.length > 0;
  const open = { clickAction: 'OPEN_URI', clickActionData: { uri: REGISTRATION_URI } };
  return (
    <FlexWidget style={frame} {...open}>
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <TextWidget text={display.eyebrow} style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.12, color: MAROON }} />
        <TextWidget text={display.term} style={{ fontSize: 12, color: STONE }} />
      </FlexWidget>
      <TextWidget text={display.headline} style={{ fontSize: 26, fontFamily: SERIF, color: INK, marginTop: 2 }} maxLines={1} />
      <TextWidget text={display.when} style={{ fontSize: 13, color: INK }} maxLines={1} truncate="END" />
      {display.estimateNote ? (
        <TextWidget text={display.estimateNote} style={{ fontSize: 12, color: STONE }} maxLines={1} />
      ) : null}
      <TextWidget
        text={display.summary}
        style={{ fontSize: 13, fontWeight: '600', color: display.summaryWarns ? DANGER.fg : INK, marginTop: 2 }}
        maxLines={1}
        truncate="END"
      />
      {showRows ? (
        <FlexWidget style={{ width: 'match_parent', flex: 1, flexDirection: 'column', marginTop: 6, borderTopWidth: 1, borderTopColor: HAIRLINE }}>
          <ListWidget style={{ height: 'match_parent', width: 'match_parent' }}>
            {display.rows.map((row, i) => (
              <FlexWidget
                key={`${row.label}-${i}`}
                style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', paddingVertical: 5 }}
                {...open}
              >
                <TextWidget
                  text={row.classNumber || '·'}
                  style={{ fontSize: 14, fontWeight: '700', color: INK, width: 56 }}
                />
                <TextWidget text={row.label} style={{ fontSize: 13, color: INK, marginRight: 8 }} maxLines={1} truncate="END" />
                {row.risk && RISK[row.risk] ? (
                  <TextWidget text={RISK[row.risk].text} style={{ fontSize: 12, fontWeight: '600', color: RISK[row.risk].color }} />
                ) : null}
              </FlexWidget>
            ))}
          </ListWidget>
        </FlexWidget>
      ) : null}
    </FlexWidget>
  );
}
