// seat-watch-loader.js — reads the account's watched sections and builds the
// seat-watch widget's snapshot (seat-watch.js).
//
//   { state: 'failed' }           a read failed: change nothing
//   { state: 'ok', snapshot }     snapshot.rows is [] when nothing is watched
//
// fetchWatches answers [] both for "nothing watched" and for a failed read,
// so an empty watch list is taken at its word; a watch list whose sections
// cannot be read is a failure.

import { buildSeatWatchSnapshot } from './seat-watch';

/**
 * api: { fetchWatches, getSectionsByClassNumbers } from firestore-data.
 * fallbackTermCode: the term for watches saved without one (older watches).
 * Never throws.
 */
export async function loadSeatWatch({ uid, api, fallbackTermCode, now = new Date() } = {}) {
  if (!uid || !api) return { state: 'failed' };
  try {
    const watches = (await api.fetchWatches(uid)) || [];
    if (watches.length === 0) return { state: 'ok', snapshot: buildSeatWatchSnapshot({ sections: [], now }) };

    // Section documents live under their term.
    const byTerm = new Map();
    for (const w of watches) {
      const term = w.term_code || fallbackTermCode;
      if (!term || !w.class_number) continue;
      if (!byTerm.has(term)) byTerm.set(term, []);
      byTerm.get(term).push(String(w.class_number));
    }
    const perTerm = await Promise.all(
      [...byTerm].map(([term, numbers]) => api.getSectionsByClassNumbers(term, numbers)) // [] when the read fails
    );
    const sections = perTerm.flat().filter(Boolean);
    // Watches exist but no section came back: the read failed (or every
    // watched section has left LOCUS, which the app's watch list handles).
    if (sections.length === 0) return { state: 'failed' };
    return { state: 'ok', snapshot: buildSeatWatchSnapshot({ sections, now }) };
  } catch (e) {
    return { state: 'failed' };
  }
}
