// Watch poller: blank-status handling and Expo push sending. Fakes only: no
// Firestore, no LOCUS, no network.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { usableStatus, sendExpoPushes, capWatchesPerUser, MAX_WATCHES_PER_USER } = require('../watch-poller');

// --- per-user watch cap --------------------------------------------------------
// The rules cannot count documents, so one account can create any number of
// watches. Past the cap they must not cost section reads, state reads or
// LOCUS searches, or push other people's subjects out of the poll.

const watch = (uid, n) => ({ uid, classNumber: String(n), termCode: '1272' });

test('capWatchesPerUser: accounts at or under the cap keep every watch', () => {
  const watches = [watch('a', 1), watch('a', 2), watch('b', 3)];
  const { kept, overCap } = capWatchesPerUser(watches, 2);
  assert.deepEqual(kept, watches);
  assert.deepEqual(overCap, []);
});

test('capWatchesPerUser: an account over the cap keeps its first ones, in order', () => {
  const watches = [watch('a', 1), watch('b', 9), watch('a', 2), watch('a', 3), watch('a', 4)];
  const { kept, overCap } = capWatchesPerUser(watches, 2);
  assert.deepEqual(kept, [watch('a', 1), watch('b', 9), watch('a', 2)]);
  assert.deepEqual(overCap, [{ uid: 'a', total: 4 }]);
});

test('capWatchesPerUser: one account flooding watches does not cost anyone else theirs', () => {
  const flood = Array.from({ length: 5000 }, (_, i) => watch('attacker', i));
  const { kept, overCap } = capWatchesPerUser([...flood, watch('student', 77)]);
  assert.equal(kept.filter((w) => w.uid === 'attacker').length, MAX_WATCHES_PER_USER);
  assert.deepEqual(kept.filter((w) => w.uid === 'student'), [watch('student', 77)]);
  assert.deepEqual(overCap, [{ uid: 'attacker', total: 5000 }]);
});

// --- blank scraped status ------------------------------------------------------

test('usableStatus: real statuses pass through trimmed', () => {
  assert.equal(usableStatus('Open'), 'Open');
  assert.equal(usableStatus(' Closed '), 'Closed');
  assert.equal(usableStatus('Wait List'), 'Wait List');
});

test('usableStatus: blank / missing / non-string reads are unusable (null)', () => {
  for (const bad of ['', '   ', undefined, null, 5]) assert.equal(usableStatus(bad), null);
});

// --- push sending --------------------------------------------------------------

const msg = (to) => ({ to, title: 't', body: 'b' });
const okFetch = (tickets) => async () => ({ ok: true, status: 200, json: async () => ({ data: tickets }) });

test('sendExpoPushes: accepted tickets are reported accepted', async () => {
  const r = await sendExpoPushes([msg('ExponentPushToken[a]')], { fetchImpl: okFetch([{ status: 'ok' }]) });
  assert.deepEqual(r.accepted, [true]);
  assert.deepEqual(r.deadTokens, []);
});

test('sendExpoPushes: DeviceNotRegistered marks the token dead', async () => {
  const r = await sendExpoPushes(
    [msg('ExponentPushToken[a]'), msg('ExponentPushToken[b]')],
    { fetchImpl: okFetch([
      { status: 'error', message: 'gone', details: { error: 'DeviceNotRegistered' } },
      { status: 'ok' },
    ]) },
  );
  assert.deepEqual(r.accepted, [false, true]);
  assert.deepEqual(r.deadTokens, ['ExponentPushToken[a]']);
});

test('sendExpoPushes: other errors are not treated as dead tokens', async () => {
  const r = await sendExpoPushes([msg('ExponentPushToken[a]')], {
    fetchImpl: okFetch([{ status: 'error', details: { error: 'MessageRateExceeded' } }]),
  });
  assert.deepEqual(r.accepted, [false]);
  assert.deepEqual(r.deadTokens, []);
});

test('sendExpoPushes: a hanging request is aborted and reported as not accepted', async () => {
  const hanging = (url, opts) => new Promise((resolve, reject) => {
    opts.signal.addEventListener('abort', () => reject(new Error('aborted')));
  });
  const t0 = Date.now();
  const r = await sendExpoPushes([msg('ExponentPushToken[a]')], { fetchImpl: hanging, timeoutMs: 50 });
  assert.ok(Date.now() - t0 < 2000);
  assert.deepEqual(r.accepted, [false]);
  assert.deepEqual(r.deadTokens, []);
});

// --- the seat-opened message ---------------------------------------------------
// The app reads data.classNumber + data.termCode to open the section, shows
// the buttons registered for categoryId, and names the section from
// data.courseCode + data.sectionNumber (Rambler1/seat-alert.js, push.js).

const { seatOpenMessage, SEAT_OPEN_CATEGORY } = require('../watch-poller');

const openEntry = (section) => ({ classNumber: '4821', termCode: '1272', section });

test('seatOpenMessage: names the course, section and meeting time', () => {
  const msg = seatOpenMessage('ExponentPushToken[a]', openEntry({
    courseCode: 'COMP 271', sectionNumber: '002',
    meetingDays: 'MoWeFr', meetingTimeStart: '10:25AM', meetingTimeEnd: '11:15AM',
  }));
  assert.deepEqual(msg, {
    to: 'ExponentPushToken[a]',
    title: 'Seat opened: COMP 271',
    body: 'COMP 271 Sec 002 (MoWeFr 10:25AM-11:15AM) is now Open. Grab it in LOCUS!',
    categoryId: 'seat-open',
    data: { classNumber: '4821', termCode: '1272', courseCode: 'COMP 271', sectionNumber: '002' },
  });
  assert.equal(SEAT_OPEN_CATEGORY, 'seat-open');
});

test('seatOpenMessage: builds the course code from subject + catalog number when it is missing', () => {
  const msg = seatOpenMessage('t', openEntry({ subject: 'THTR', catalogNumber: '100', sectionNumber: 1 }));
  assert.equal(msg.title, 'Seat opened: THTR 100');
  assert.equal(msg.body, 'THTR 100 Sec 1 (TBA) is now Open. Grab it in LOCUS!');
  assert.deepEqual(msg.data, { classNumber: '4821', termCode: '1272', courseCode: 'THTR 100', sectionNumber: '1' });
});

test('seatOpenMessage: a section with no number says "?" and sends an empty one', () => {
  const msg = seatOpenMessage('t', openEntry({ courseCode: 'COMP 271' }));
  assert.match(msg.body, /^COMP 271 Sec \? \(TBA\)/);
  assert.equal(msg.data.sectionNumber, '');
});

test('seatOpenMessage: the body has no em dash (the app shows it as is)', () => {
  const msg = seatOpenMessage('t', openEntry({ courseCode: 'COMP 271', sectionNumber: '002' }));
  assert.ok(!/[—–]/.test(msg.title + msg.body));
});
