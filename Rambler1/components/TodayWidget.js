// TodayWidget — the Android Home Screen widget's face.
//
// Drawn with react-native-android-widget's primitives (they become Android
// RemoteViews), not React Native views, so only what that library offers is
// used here. The words come from widget-now.js, the same ones the iOS widget
// shows.
//
// What it shows: the class under way or the next one (time, place, when to
// leave or how far the walk is), then the rest of that day as a list. The
// list scrolls and the widget resizes, which the iOS widget cannot do.
//
// Colours come from theme.js, which is plain constants, so the widget task
// can read it without the app running.

import React from 'react';
import { FlexWidget, TextWidget, ListWidget } from 'react-native-android-widget';
import { LINK_SCHEME, DAY_MAP_HOST } from '../widget-link';
import { MAROON, INK, STONE, HAIRLINE, SURFACE, DANGER } from '../theme';

const WARNING = DANGER.fg;

const SERIF = 'CormorantGaramond-SemiBold';
const SERIF_BODY = 'CormorantGaramond-Regular';

// Below this height there is room for the class but not for the day's list.
export const COMPACT_MAX_HEIGHT = 150;

const dayMapUri = (weekday) =>
  `${LINK_SCHEME}://${DAY_MAP_HOST}${weekday >= 1 && weekday <= 7 ? `?weekday=${weekday}` : ''}`;

const frame = {
  height: 'match_parent',
  width: 'match_parent',
  backgroundColor: SURFACE,
  borderRadius: 16,
  padding: 12,
  flexDirection: 'column',
};

function Message({ title, detail }) {
  return (
    <FlexWidget style={{ ...frame, justifyContent: 'center' }} clickAction="OPEN_APP">
      <TextWidget text={title} style={{ fontSize: 18, fontFamily: SERIF, color: MAROON }} />
      <TextWidget text={detail} style={{ fontSize: 14, color: INK, marginTop: 4 }} maxLines={3} />
    </FlexWidget>
  );
}

// The one line under the place: when to leave, how far the walk is, or what
// comes after the class under way.
function detailLine(display) {
  if (display.leaveLine) return { text: display.leaveLine, color: INK };
  if (display.walkLine) return { text: display.walkLine, color: display.walkWarning ? WARNING : INK };
  if (display.footnote) return { text: display.footnote, color: STONE };
  return null;
}

function ClassFace({ display, compact }) {
  const line = detailLine(display);
  const showRows = !compact && display.rows.length > 0;
  return (
    <FlexWidget
      style={frame}
      clickAction="OPEN_URI"
      clickActionData={{ uri: dayMapUri(display.weekday) }}
    >
      <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <TextWidget text={display.eyebrow} style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.12, color: MAROON }} />
        <TextWidget text={display.headlineTime} style={{ fontSize: 15, fontWeight: '700', color: INK }} />
      </FlexWidget>
      <TextWidget text={display.code} style={{ fontSize: 24, fontFamily: SERIF, color: INK, marginTop: 2 }} maxLines={1} />
      {display.title ? (
        <TextWidget text={display.title} style={{ fontSize: 15, fontFamily: SERIF_BODY, color: STONE }} maxLines={1} truncate="END" />
      ) : null}
      {display.place ? (
        <TextWidget text={display.place} style={{ fontSize: 13, color: INK, marginTop: 2 }} maxLines={1} truncate="END" />
      ) : null}
      {line ? (
        <TextWidget text={line.text} style={{ fontSize: 13, fontWeight: '600', color: line.color, marginTop: 2 }} maxLines={1} truncate="END" />
      ) : null}
      {showRows ? (
        <FlexWidget style={{ width: 'match_parent', flex: 1, flexDirection: 'column', marginTop: 8, borderTopWidth: 1, borderTopColor: HAIRLINE }}>
          <ListWidget style={{ height: 'match_parent', width: 'match_parent' }}>
            {display.rows.map((row, i) => (
              <FlexWidget
                key={`${row.time}-${row.code}-${i}`}
                style={{ width: 'match_parent', flexDirection: 'row', alignItems: 'center', paddingVertical: 5 }}
                clickAction="OPEN_URI"
                clickActionData={{ uri: dayMapUri(display.weekday) }}
              >
                <TextWidget text={row.time} style={{ fontSize: 13, color: STONE, width: 72 }} />
                <TextWidget text={row.code} style={{ fontSize: 14, fontWeight: '700', color: INK, marginRight: 8 }} />
                <TextWidget text={row.place} style={{ fontSize: 13, color: STONE }} maxLines={1} truncate="END" />
              </FlexWidget>
            ))}
          </ListWidget>
        </FlexWidget>
      ) : null}
    </FlexWidget>
  );
}

/**
 * display: widget-now.widgetDisplay()'s result.
 * height: the widget's height in dp (widgetInfo.height), when known.
 */
export function TodayWidget({ display, height }) {
  if (!display || display.kind === 'message') {
    return <Message title={display ? display.title : 'Rambler Registrar'} detail={display ? display.detail : 'Open the app to refresh your schedule.'} />;
  }
  const compact = Number.isFinite(height) && height < COMPACT_MAX_HEIGHT;
  return <ClassFace display={display} compact={compact} />;
}
