// seat-watch-android.test.js — the Android seat-watch widget: what the app
// stores, what Android's widget task draws, and the Refresh button working
// with the app closed. The library's real primitives and tree builder are
// used; only its native module is replaced.
const mockDraws = [];
let mockWidgetsOnScreen = [{ widgetName: 'SeatWatch', widgetId: 9, width: 320, height: 220 }];
jest.mock('react-native-android-widget', () => {
  const { buildWidgetTree } = jest.requireActual('react-native-android-widget/src/api/build-widget-tree');
  return {
    FlexWidget: jest.requireActual('react-native-android-widget/src/widgets/FlexWidget').FlexWidget,
    TextWidget: jest.requireActual('react-native-android-widget/src/widgets/TextWidget').TextWidget,
    ListWidget: jest.requireActual('react-native-android-widget/src/widgets/ListWidget').ListWidget,
    requestWidgetUpdate: jest.fn(async ({ widgetName, renderWidget, widgetNotFound }) => {
      const widgets = mockWidgetsOnScreen.filter((w) => w.widgetName === widgetName);
      if (widgets.length === 0 && widgetNotFound) widgetNotFound();
      for (const info of widgets) mockDraws.push(buildWidgetTree(await renderWidget(info)));
    }),
  };
});
const mockAuth = { currentUser: { uid: 'u1', isAnonymous: false }, authStateReady: jest.fn(async () => {}) };
jest.mock('../firebaseConfig', () => ({ auth: mockAuth }));
jest.mock('../firestore-data', () => ({
  fetchWatches: jest.fn(),
  getSectionsByClassNumbers: jest.fn(),
}));
jest.mock('../term', () => ({ getRegistrationTerm: () => ({ code: '1276', label: 'Fall 2027' }) }));

import AsyncStorage from '@react-native-async-storage/async-storage';
import { buildWidgetTree } from 'react-native-android-widget/src/api/build-widget-tree';
import {
  syncSeatWatch, refreshSeatWatchFromAccount, seatWatchTaskHandler, redrawSeatWatchWidget, readSeatWatch,
  NOTE_CHECKING, NOTE_FAILED, __resetSeatWatchAndroidForTests,
} from '../seat-watch-android';
import { widgetTaskHandler } from '../widget-android';
import { SEAT_WATCH_SNAPSHOT_KEY, ANDROID_SNAPSHOT_KEY, REFRESH_SEAT_WATCH } from '../widget-android-names';
import { buildSeatWatchSnapshot } from '../seat-watch';
import { fetchWatches, getSectionsByClassNumbers } from '../firestore-data';

const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
const NOW = at(2027, 4, 14, 10, 5);
const section = (subject, catalog_number, class_number, total, over = {}) => ({
  subject, catalog_number, class_number, section_number: '001', status: 'Closed',
  enrollment_cap: 30, enrollment_total: total, enrollment_read_at: at(2027, 4, 14, 10, 0).toISOString(), ...over,
});
const FULL = [section('COMP', '271', '4127', 30), section('PHIL', '181', '5310', 30)];
const ONE_OPEN = [section('COMP', '271', '4127', 27, { status: 'Open' }), section('PHIL', '181', '5310', 30)];
const snap = (sections) => buildSeatWatchSnapshot({ sections, now: NOW });

const texts = (node, out = []) => {
  if (!node) return out;
  if (node.type === 'TextWidget') out.push(node.props.text);
  (node.children || []).forEach((c) => texts(c, out));
  return out;
};
const find = (node, pred, out = []) => {
  if (!node) return out;
  if (pred(node)) out.push(node);
  (node.children || []).forEach((c) => find(c, pred, out));
  return out;
};
const lastDraw = () => mockDraws[mockDraws.length - 1];

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.setSystemTime(NOW);
  jest.clearAllMocks();
  mockDraws.length = 0;
  mockWidgetsOnScreen = [{ widgetName: 'SeatWatch', widgetId: 9, width: 320, height: 220 }];
  mockAuth.currentUser = { uid: 'u1', isAnonymous: false };
  __resetSeatWatchAndroidForTests();
  await AsyncStorage.clear();
  fetchWatches.mockResolvedValue([{ class_number: '4127', term_code: '1276' }, { class_number: '5310', term_code: '1276' }]);
  getSectionsByClassNumbers.mockResolvedValue(ONE_OPEN);
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  console.log.mockRestore();
  jest.useRealTimers();
});

describe('what the app hands over', () => {
  it('stores the list under its own key and draws it', async () => {
    expect(await syncSeatWatch({ uid: 'u1', load: async () => ({ state: 'ok', snapshot: snap(ONE_OPEN) }) })).toBe('written');
    expect(JSON.parse(await AsyncStorage.getItem(SEAT_WATCH_SNAPSHOT_KEY)).rows).toHaveLength(2);
    expect(await AsyncStorage.getItem(ANDROID_SNAPSHOT_KEY)).toBeNull(); // the Today widget's is untouched
    expect(texts(lastDraw())).toEqual([
      'SEAT WATCH', 'Refresh', '1 of 2 has a seat', 'LOCUS read 10:00 AM',
      'COMP 271-001', '3 seats open', 'PHIL 181-001', 'Full',
    ]);
  });

  it('an unchanged list says so', async () => {
    const load = async () => ({ state: 'ok', snapshot: snap(ONE_OPEN) });
    await syncSeatWatch({ uid: 'u1', load });
    expect(await syncSeatWatch({ uid: 'u1', load })).toBe('unchanged');
  });

  it('signing out clears it, and the widget asks to sign in', async () => {
    await syncSeatWatch({ uid: 'u1', load: async () => ({ state: 'ok', snapshot: snap(ONE_OPEN) }) });
    expect(await syncSeatWatch({ uid: null })).toBe('cleared');
    expect(await AsyncStorage.getItem(SEAT_WATCH_SNAPSHOT_KEY)).toBeNull();
    expect(texts(lastDraw())).toContain('Open the app and sign in to see the classes you are watching.');
  });

  it('a failed read leaves what the widget has', async () => {
    await syncSeatWatch({ uid: 'u1', load: async () => ({ state: 'ok', snapshot: snap(ONE_OPEN) }) });
    expect(await syncSeatWatch({ uid: 'u1', load: async () => ({ state: 'failed' }) })).toBe('failed');
    expect((await readSeatWatch()).rows).toHaveLength(2);
  });

  it('with no widget on the home screen the list is still stored', async () => {
    mockWidgetsOnScreen = [];
    expect(await syncSeatWatch({ uid: 'u1', load: async () => ({ state: 'ok', snapshot: snap(FULL) }) })).toBe('written');
    expect(await redrawSeatWatchWidget()).toBe(false);
    expect(mockDraws).toEqual([]);
  });
});

describe('refreshing with the app closed', () => {
  it('waits for the saved sign-in, reads the account, stores and draws', async () => {
    expect(await refreshSeatWatchFromAccount()).toBe('written');
    expect(mockAuth.authStateReady).toHaveBeenCalled();
    expect(fetchWatches).toHaveBeenCalledWith('u1');
    expect(getSectionsByClassNumbers).toHaveBeenCalledWith('1276', ['4127', '5310']);
    expect(texts(lastDraw())).toContain('1 of 2 has a seat');
  });

  it('nobody signed in: the list is cleared', async () => {
    await AsyncStorage.setItem(SEAT_WATCH_SNAPSHOT_KEY, JSON.stringify(snap(ONE_OPEN)));
    mockAuth.currentUser = null;
    expect(await refreshSeatWatchFromAccount()).toBe('cleared');
    expect(fetchWatches).not.toHaveBeenCalled();
    expect(await AsyncStorage.getItem(SEAT_WATCH_SNAPSHOT_KEY)).toBeNull();
  });

  it('a browsing (anonymous) session is not an account', async () => {
    mockAuth.currentUser = { uid: 'anon', isAnonymous: true };
    expect(await refreshSeatWatchFromAccount()).toBe('cleared');
    expect(fetchWatches).not.toHaveBeenCalled();
  });

  it('offline: reported as failed, and the stored list stays', async () => {
    await AsyncStorage.setItem(SEAT_WATCH_SNAPSHOT_KEY, JSON.stringify(snap(FULL)));
    getSectionsByClassNumbers.mockResolvedValue([]);
    expect(await refreshSeatWatchFromAccount()).toBe('failed');
    expect((await readSeatWatch()).rows).toHaveLength(2);
  });
});

describe("what Android's widget task does", () => {
  const INFO = { widgetName: 'SeatWatch', widgetId: 9, width: 320, height: 220 };
  const run = async (widgetAction, extra = {}) => {
    const renderWidget = jest.fn();
    await widgetTaskHandler({ widgetInfo: INFO, widgetAction, renderWidget, ...extra });
    return renderWidget.mock.calls.map((c) => buildWidgetTree(c[0]));
  };

  it('added or resized: draws what is stored without reading the account', async () => {
    await AsyncStorage.setItem(SEAT_WATCH_SNAPSHOT_KEY, JSON.stringify(snap(FULL)));
    const [tree] = await run('WIDGET_ADDED');
    expect(texts(tree)).toContain('No seats yet');
    expect(texts((await run('WIDGET_RESIZED'))[0])).toContain('No seats yet');
    expect(fetchWatches).not.toHaveBeenCalled();
  });

  it('the half-hourly update reads the account first', async () => {
    await AsyncStorage.setItem(SEAT_WATCH_SNAPSHOT_KEY, JSON.stringify(snap(FULL)));
    const [tree] = await run('WIDGET_UPDATE');
    expect(fetchWatches).toHaveBeenCalledTimes(1);
    expect(texts(tree)).toContain('1 of 2 has a seat'); // a seat opened since
  });

  it('Refresh says it is checking, then shows the new reading', async () => {
    await AsyncStorage.setItem(SEAT_WATCH_SNAPSHOT_KEY, JSON.stringify(snap(FULL)));
    const draws = await run('WIDGET_CLICK', { clickAction: REFRESH_SEAT_WATCH });
    expect(draws).toHaveLength(2);
    expect(texts(draws[0])).toEqual(expect.arrayContaining([NOTE_CHECKING.text, 'No seats yet']));
    expect(texts(draws[1])).toContain('1 of 2 has a seat');
    expect(texts(draws[1])).not.toContain(NOTE_CHECKING.text);
  });

  it('Refresh that fails says so and keeps the last reading', async () => {
    await AsyncStorage.setItem(SEAT_WATCH_SNAPSHOT_KEY, JSON.stringify(snap(FULL)));
    getSectionsByClassNumbers.mockResolvedValue([]);
    const draws = await run('WIDGET_CLICK', { clickAction: REFRESH_SEAT_WATCH });
    expect(texts(draws[1])).toEqual(expect.arrayContaining([NOTE_FAILED.text, 'No seats yet', 'COMP 271-001']));
  });

  it('the Refresh button sends the action the task listens for, and rows open the app', async () => {
    await AsyncStorage.setItem(SEAT_WATCH_SNAPSHOT_KEY, JSON.stringify(snap(ONE_OPEN)));
    const [tree] = await run('WIDGET_ADDED');
    expect(find(tree, (n) => n.props && n.props.clickAction === REFRESH_SEAT_WATCH)).toHaveLength(1);
    expect(find(tree, (n) => n.props && n.props.clickAction === 'OPEN_APP').length).toBeGreaterThanOrEqual(2);
    expect(find(tree, (n) => n.type === 'ListWidget')).toHaveLength(1);
  });

  it('nothing watched: says how to watch a class, and still offers Refresh', async () => {
    await AsyncStorage.setItem(SEAT_WATCH_SNAPSHOT_KEY, JSON.stringify(snap([])));
    const [tree] = await run('WIDGET_ADDED');
    expect(texts(tree)).toEqual([
      'SEAT WATCH', 'Refresh', 'No classes watched',
      'In the app, tap the bell on a full section to watch it for a seat.',
    ]);
  });

  it('another click on the widget does nothing', async () => {
    expect(await run('WIDGET_CLICK', { clickAction: 'SOMETHING_ELSE' })).toEqual([]);
    expect(await run('WIDGET_DELETED')).toEqual([]);
  });
});
