/**
 * use-window-risk.js
 *
 * Hook: for a list of course codes, how likely each is to be full by the time
 * this student's registration window opens. Joins the student's window
 * (registration-window-store) with each course's fill history (courses/{code}
 * .fillStats) through planning-insights.windowFillRisk.
 *
 * Fill history changes once a term, so courses already looked up this session
 * are kept in memory. A lookup that fails is not kept, so it is tried again
 * the next time a screen asks.
 */

import { useEffect, useMemo, useState } from 'react';
import { fetchCourseDetail, fetchFastestFilling } from './firestore-data';
import { useRegistrationWindow } from './registration-window-store';
import {
  windowFillRisk,
  fillStatsFromRow,
  summarizeWindowRisk,
  windowRiskLine,
} from './planning-insights';
import { normCode } from './plan-utils';

const _known = new Map(); // course code -> fill_stats row (object) | null (course has none)

// Long lists (a core area can have 100+ course options) are not looked up one
// course at a time. One query returns every course that filled within the
// first week last time; a course missing from that set cannot be "likely
// full" or "tight" for a slot inside registration week, so it is reported
// with no risk. Kept apart from _known so a later single lookup of the same
// course still fetches its real history ("likely open" needs it).
const BULK_THRESHOLD = 12;
const FAST_FILLING_LIMIT = 1000;
let _fastSetLoaded = false;
let _fastSetPromise = null;

function loadFastSet() {
  if (_fastSetLoaded) return Promise.resolve(true);
  if (!_fastSetPromise) {
    _fastSetPromise = fetchFastestFilling(FAST_FILLING_LIMIT)
      .then((rows) => {
        // [] is also what a failed read returns; only a non-empty answer is
        // trusted as "this is the whole fast-filling set".
        if (!Array.isArray(rows) || rows.length === 0) return false;
        for (const row of rows) {
          const code = normCode(row.code);
          if (code && !_known.has(code)) _known.set(code, row.fill_stats || null);
        }
        _fastSetLoaded = true;
        return true;
      })
      .catch(() => false)
      .finally(() => { _fastSetPromise = null; });
  }
  return _fastSetPromise;
}

/**
 * @param {string[]} courseCodes
 * @param {object} [opts]
 * @param {string} [opts.forTerm] term of the schedule being shown; risks are
 *   only reported when it is the term the window is for.
 * @param {Object<string, object|null>} [opts.rows] fill_stats rows the caller
 *   already has (code -> row), so those courses are not fetched again.
 * @returns {{ window: object|null, termCode: string,
 *             risks: Map<string, object|null>,
 *             summary: { total: number, atRisk: number, full: number, tight: number },
 *             line: string, atRiskCodes: string[], loading: boolean }}
 */
export function useWindowRisks(courseCodes, { forTerm, rows } = {}) {
  const { window, termCode } = useRegistrationWindow();
  const codes = useMemo(
    () => [...new Set((courseCodes || []).map(normCode).filter(Boolean))],
    // Recompute only when the set of codes changes, not on every new array.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [(courseCodes || []).map(normCode).join('|')]
  );
  const [version, setVersion] = useState(0);
  const [failed, setFailed] = useState(() => new Set());

  // Rows handed in by the caller count as known.
  useEffect(() => {
    if (!rows) return;
    let changed = false;
    for (const [code, row] of Object.entries(rows)) {
      const norm = normCode(code);
      if (!norm || row === undefined || _known.has(norm)) continue;
      _known.set(norm, row || null);
      changed = true;
    }
    if (changed) setVersion((v) => v + 1);
  }, [rows]);

  // Nothing to compare against without a window: skip the reads entirely.
  const active = !!window && !window.hasOpened && (forTerm == null || String(forTerm) === String(window.termCode));

  const bulk = codes.length > BULK_THRESHOLD;

  useEffect(() => {
    if (!active) return undefined;
    const missing = codes.filter((c) => !_known.has(c) && !failed.has(c));
    if (missing.length === 0) return undefined;
    let cancelled = false;
    if (bulk) {
      if (_fastSetLoaded) return undefined;
      loadFastSet().then((ok) => {
        if (cancelled) return;
        if (!ok) setFailed((prev) => new Set([...prev, ...missing]));
        setVersion((v) => v + 1);
      });
      return () => { cancelled = true; };
    }
    Promise.all(
      missing.map((code) =>
        fetchCourseDetail(code).then(
          (detail) => ({ code, detail }),
          () => ({ code, detail: null })
        )
      )
    ).then((results) => {
      const nowFailed = [];
      for (const { code, detail } of results) {
        if (detail) _known.set(code, detail.fill_stats || null);
        else nowFailed.push(code);
      }
      if (cancelled) return;
      if (nowFailed.length) setFailed((prev) => new Set([...prev, ...nowFailed]));
      setVersion((v) => v + 1);
    });
    return () => { cancelled = true; };
  }, [active, codes, failed, bulk]);

  return useMemo(() => {
    const risks = new Map();
    let pending = 0;
    for (const code of codes) {
      if (!active) { risks.set(code, null); continue; }
      if (!_known.has(code)) {
        // In bulk mode, absent from the loaded fast-filling set means "did
        // not fill in the first week": nothing to warn about, nothing pending.
        if (!failed.has(code) && !(bulk && _fastSetLoaded)) pending += 1;
        risks.set(code, null);
        continue;
      }
      risks.set(code, windowFillRisk(fillStatsFromRow(_known.get(code)), window, { forTerm }));
    }
    const summary = summarizeWindowRisk([...risks.values()]);
    const atRiskCodes = codes.filter((c) => {
      const r = risks.get(c);
      return r && (r.level === 'full' || r.level === 'tight');
    });
    return {
      window, termCode, risks, summary, atRiskCodes,
      line: windowRiskLine(summary),
      loading: pending > 0,
    };
    // `version` re-runs this when a lookup lands in the module cache.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [codes, active, window, termCode, forTerm, failed, version, bulk]);
}

export function __resetWindowRiskCacheForTests() {
  _known.clear();
  _fastSetLoaded = false;
  _fastSetPromise = null;
}
