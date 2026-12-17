// use-term-schedule.js — what is on the student's schedule for a term, for
// the pages that ADD to it from elsewhere (Search, the course pop-up): so a
// section already there says "On schedule", and an add can be checked
// against the classes it would sit beside (add-check.js).
//
//   const { ids, sections, ready } = useTermSchedule(uid, termCode);
//     ids       Set of class-number strings on the schedule
//     sections  their section rows (for the time-conflict check)
//     ready     false until read, and after a read that failed
//
// It reads again whenever any page changes a schedule (firestore-data tells
// it). A failed read leaves it not ready with nothing marked: the pages then
// behave as they did before this existed, and the add itself still says
// "already on your schedule".
//
// `enabled` false (signed out, or a pop-up that is not showing) reads nothing.

import { useEffect, useState } from 'react';
import { fetchSchedule, getSectionsByClassNumbers, subscribeScheduleChanges } from './firestore-data';

const EMPTY = { ids: new Set(), sections: [], ready: false };

export function useTermSchedule(uid, termCode, { enabled = true } = {}) {
  const [state, setState] = useState(EMPTY);
  const on = !!enabled && !!uid && !!termCode;

  useEffect(() => {
    if (!on) {
      setState(EMPTY);
      return undefined;
    }
    let alive = true;
    let seq = 0;
    const load = async () => {
      const mine = ++seq;
      try {
        const sched = await fetchSchedule(uid, termCode); // throws on read error
        const list = ((sched && sched.section_ids) || []).map(String);
        const sections = list.length ? (await getSectionsByClassNumbers(termCode, list)) || [] : [];
        if (!alive || mine !== seq) return; // a newer read is on its way
        setState({ ids: new Set(list), sections, ready: true });
      } catch (e) {
        if (alive && mine === seq) setState(EMPTY);
      }
    };
    load();
    const stop = subscribeScheduleChanges(load);
    return () => {
      alive = false;
      stop();
    };
  }, [on, uid, termCode]);

  return state;
}
