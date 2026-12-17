// registration-activity.js — PURE: whether, and when, to put the registration
// countdown on the Lock Screen and in the Dynamic Island (an iOS "Live
// Activity"). The native half is in modules/rambler-widget-bridge.
//
// The registration widget is always there once added. This is the louder
// companion for the last stretch: two hours before the window opens it
// appears by itself, runs a clock down to the opening, then says "Open now"
// with the class numbers until the system retires it.
//
// What iOS allows shapes the numbers below:
//   - A Live Activity lives at most 8 hours. Starting 2 hours before leaves
//     6 hours of "Open now", which covers the registering.
//   - iOS 26 can be asked, while the app is open, to start one later by
//     itself. Earlier versions can only start one there and then, so on
//     those it appears only if the app is opened in the last 2 hours.
//   - The app can only ask while it is open, so the request is made on any
//     visit in the week before.

export const START_BEFORE_MS = 2 * 60 * 60 * 1000;
export const SCHEDULE_WITHIN_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_ROWS = 4;

const clock = (d) => {
  const h = d.getHours();
  return `${h % 12 || 12}:${String(d.getMinutes()).padStart(2, '0')} ${h >= 12 ? 'PM' : 'AM'}`;
};

/**
 * snapshot: registration-plan.buildRegistrationSnapshot()'s document, or
 * null when nobody is signed in.
 *
 * -> { action: 'end' }     take down anything showing or scheduled (nobody
 *                          signed in, no time, or the window is over a week off)
 *    { action: 'none' }    leave things as they are (the window has opened)
 *    { action: 'start', payload }
 * payload is what the native side needs, and nothing it must work out:
 *   { termLabel, opensAtMs, startAtMs, isEstimate, rows: [{ classNumber,
 *     label }], alertTitle, alertBody }
 * startAtMs is 2 hours before the opening, or now when that has passed.
 */
export function countdownPlan(snapshot, now = new Date()) {
  if (!snapshot) return { action: 'end' };
  const opensAt = snapshot.opensAt ? new Date(snapshot.opensAt) : null;
  // No time to count down to (none known, or the term changed): nothing
  // should be left scheduled for an old one.
  if (!opensAt || Number.isNaN(opensAt.getTime())) return { action: 'end' };
  const untilOpen = opensAt.getTime() - now.getTime();
  // Already open: one that is showing says "Open now" by itself.
  if (untilOpen <= 0) return { action: 'none' };
  // Too far out to ask yet. Nothing should be scheduled for a window this
  // far away, so if the student has just moved their time out here, the
  // countdown asked for at the old time comes down.
  if (untilOpen > SCHEDULE_WITHIN_MS) return { action: 'end' };

  const classes = Array.isArray(snapshot.classes) ? snapshot.classes : [];
  const rows = classes.slice(0, MAX_ROWS).map((c) => ({
    classNumber: String(c.classNumber || ''),
    label: c.section ? `${c.code} · ${c.section}` : String(c.code || ''),
  }));
  const term = (snapshot.term && snapshot.term.label) || '';
  const withNumbers = rows.some((r) => r.classNumber);
  return {
    action: 'start',
    payload: {
      termLabel: term,
      opensAtMs: opensAt.getTime(),
      startAtMs: Math.max(opensAt.getTime() - START_BEFORE_MS, now.getTime()),
      isEstimate: snapshot.source !== 'yours',
      rows,
      // Shown once, when the countdown appears.
      alertTitle: `Registration opens at ${clock(opensAt)}`,
      alertBody: withNumbers
        ? 'Your class numbers are on your Lock Screen.'
        : `${term} registration is counting down on your Lock Screen.`.trim(),
    },
  };
}
