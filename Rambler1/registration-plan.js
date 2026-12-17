// registration-plan.js — PURE: what a student needs in front of them when
// their registration window opens. Zero react / firebase / native.
//
// Two things, both built from what the app already knows:
//   - classesToRegister: the classes to sign up for, in the order to try
//     them (the ones most likely to be full by your window first), each with
//     the class number LOCUS asks for.
//   - buildRegistrationSnapshot: that list plus when the window opens, as
//     one small JSON document for the Home Screen / Lock Screen registration
//     widget (targets/widget). Same idea as widget-snapshot.js.
//
// Shared on purpose: anything that shows "your registration list" (a widget,
// a notification on registration morning) should take it from here so every
// surface agrees on the order.
//
// What is NOT in the snapshot: the account id, class year, hours earned, or
// anything else the window was worked out from. Only the time itself.
//
// The Swift side decodes this in targets/widget/_shared/RegistrationSnapshot.swift;
// the contract is __tests__/fixtures/registration-snapshot-v1.json.

import { windowFillRisk, fillStatsFromRow } from './planning-insights';
import { termLabelFor, normCode } from './plan-utils';

export const REGISTRATION_SNAPSHOT_VERSION = 1;

const RISK_ORDER = { full: 0, tight: 1 };
const text = (v, max) => (v == null ? '' : String(v).trim().slice(0, max));

/**
 * Riskiest first: 'full' (likely full by your window), then 'tight', then
 * the rest. Otherwise the order given is kept, so two classes with the same
 * risk stay in schedule order.
 */
export function orderForRegistration(classes) {
  return (classes || [])
    .map((c, index) => ({ c, index, rank: RISK_ORDER[c.risk] ?? 2 }))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((x) => x.c);
}

/**
 * The classes to register for, in the order to try them.
 *
 * sections: the saved schedule's section rows for the term being registered
 *   for (firestore-data's snake_case rows). Each section is its own entry:
 *   a lecture and its lab are two class numbers to enter.
 * planCodes: course codes from the multi-year plan for that term, used only
 *   when the schedule has no sections yet (so there are no class numbers).
 * fillRows: { '<COURSE CODE>': fill_stats row | null } (courses/{code}).
 * window: registration-window.resolveWindow()'s result, or null.
 *
 * -> [{ code, title, section, classNumber, risk: 'full'|'tight'|'open'|null }]
 * risk is planning-insights.windowFillRisk's level. It is worked out as if
 * the window had not opened yet even once it has: the order on screen must
 * not reshuffle at the moment the student starts typing class numbers.
 */
export function classesToRegister({ sections, planCodes, fillRows, window } = {}) {
  const rows = fillRows || {};
  const asUnopened = window ? { ...window, hasOpened: false } : null;
  const riskOf = (code) => {
    const risk = windowFillRisk(fillStatsFromRow(rows[normCode(code)]), asUnopened);
    return risk ? risk.level : null;
  };

  const fromSections = (sections || [])
    .map((s) => {
      const code = normCode(`${s.subject || ''} ${s.catalog_number || ''}`);
      return code
        ? {
          code,
          title: text(s.title, 80),
          section: text(s.section_number, 12),
          classNumber: text(s.class_number, 12),
          risk: riskOf(code),
        }
        : null;
    })
    .filter(Boolean);
  if (fromSections.length > 0) return orderForRegistration(fromSections);

  const seen = new Set();
  const fromPlan = [];
  for (const raw of planCodes || []) {
    const code = normCode(raw);
    if (!code || seen.has(code)) continue;
    seen.add(code);
    fromPlan.push({ code, title: '', section: '', classNumber: '', risk: riskOf(code) });
  }
  return orderForRegistration(fromPlan);
}

/**
 * The registration widget's document.
 * termCode: the term being registered for. window: resolveWindow()'s result,
 * or null when there is nothing to estimate from (no class year yet).
 *
 * -> {
 *   v, generatedAt (ISO),
 *   term: { code, label },
 *   opensAt: ISO instant | null,
 *   source: 'yours' | 'estimate' | null,   // null with no window
 *   classes: [{ code, title, section, classNumber, risk }],
 * }
 */
export function buildRegistrationSnapshot({
  termCode, window, sections, planCodes, fillRows, now = new Date(),
} = {}) {
  const code = String(termCode || '');
  const opensAt = window && window.opensAt instanceof Date && !Number.isNaN(window.opensAt.getTime())
    ? window.opensAt
    : null;
  return {
    v: REGISTRATION_SNAPSHOT_VERSION,
    generatedAt: now.toISOString(),
    term: { code, label: text(termLabelFor(code), 40) },
    opensAt: opensAt ? opensAt.toISOString() : null,
    source: opensAt ? (window.source === 'yours' ? 'yours' : 'estimate') : null,
    classes: classesToRegister({ sections, planCodes, fillRows, window: opensAt ? window : null }),
  };
}

// The same snapshot apart from when it was made?
export function sameRegistrationSnapshot(a, b) {
  if (!a || !b) return a === b;
  const strip = ({ generatedAt, ...rest }) => rest;
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}
