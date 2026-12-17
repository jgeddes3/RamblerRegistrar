// SeatWatchWidget — the Android Home Screen widget that lists the classes a
// student is watching for a seat, with what LOCUS last said about each and a
// Refresh button that works without opening the app.
//
// Drawn with react-native-android-widget's primitives, like TodayWidget. The
// words come from seat-watch.js. Colours come from theme.js.

import React from 'react';
import { FlexWidget, TextWidget, ListWidget } from 'react-native-android-widget';
import { REFRESH_SEAT_WATCH } from '../widget-android-names';
import { MAROON, INK, STONE, HAIRLINE, SURFACE, OK, DANGER } from '../theme';

const SERIF = 'CormorantGaramond-SemiBold';

const frame = {
  height: 'match_parent',
  width: 'match_parent',
  backgroundColor: SURFACE,
  borderRadius: 16,
  padding: 12,
  flexDirection: 'column',
};

const SEAT_COLOR = { open: OK.fg, waitlist: INK, full: STONE, unknown: STONE };

// The Refresh button: a 48dp-tall target in the header's right corner.
function RefreshButton() {
  return (
    <FlexWidget
      style={{ height: 48, paddingHorizontal: 12, justifyContent: 'center', alignItems: 'center' }}
      clickAction={REFRESH_SEAT_WATCH}
    >
      <TextWidget text="Refresh" style={{ fontSize: 14, fontWeight: '700', color: MAROON }} />
    </FlexWidget>
  );
}

function Header({ note }) {
  return (
    <FlexWidget style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
      <FlexWidget style={{ flexDirection: 'column' }}>
        <TextWidget text="SEAT WATCH" style={{ fontSize: 11, fontWeight: '700', letterSpacing: 0.12, color: MAROON }} />
        {note ? <TextWidget text={note.text} style={{ fontSize: 12, color: note.warning ? DANGER.fg : STONE }} /> : null}
      </FlexWidget>
      <RefreshButton />
    </FlexWidget>
  );
}

/**
 * display: seat-watch.seatWatchDisplay()'s result.
 * note: { text, warning } shown under the eyebrow: 'Checking…' while a
 * refresh runs, or why the last one failed.
 */
export function SeatWatchWidget({ display, note }) {
  if (!display || display.kind === 'message') {
    return (
      <FlexWidget style={frame} clickAction="OPEN_APP">
        <Header note={note} />
        <TextWidget
          text={display ? display.title : 'Seat watch'}
          style={{ fontSize: 18, fontFamily: SERIF, color: INK }}
        />
        <TextWidget
          text={display ? display.detail : 'Open the app to refresh your watched classes.'}
          style={{ fontSize: 14, color: INK, marginTop: 4 }}
          maxLines={3}
        />
      </FlexWidget>
    );
  }

  const anyOpen = display.rows.some((r) => r.state === 'open');
  return (
    <FlexWidget style={frame}>
      <Header note={note} />
      <TextWidget
        text={display.headline}
        style={{ fontSize: 20, fontFamily: SERIF, color: anyOpen ? OK.fg : INK }}
        maxLines={1}
      />
      {display.asOf ? <TextWidget text={display.asOf} style={{ fontSize: 12, color: STONE }} maxLines={1} /> : null}
      <FlexWidget style={{ width: 'match_parent', flex: 1, flexDirection: 'column', marginTop: 6, borderTopWidth: 1, borderTopColor: HAIRLINE }}>
        <ListWidget style={{ height: 'match_parent', width: 'match_parent' }}>
          {display.rows.map((row, i) => (
            <FlexWidget
              key={`${row.title}-${i}`}
              style={{ width: 'match_parent', flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', paddingVertical: 6 }}
              clickAction="OPEN_APP"
            >
              <TextWidget text={row.title} style={{ fontSize: 14, fontWeight: '700', color: INK }} maxLines={1} />
              <TextWidget
                text={row.seats}
                style={{ fontSize: 13, fontWeight: row.state === 'open' ? '700' : '400', color: SEAT_COLOR[row.state] || STONE }}
                maxLines={1}
              />
            </FlexWidget>
          ))}
        </ListWidget>
      </FlexWidget>
    </FlexWidget>
  );
}
