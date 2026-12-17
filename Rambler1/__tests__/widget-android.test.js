// widget-android.test.js — the Android Home Screen widget: what is stored,
// what Android's widget task draws, and what the face says.
// The library's real primitives and tree builder are used (only its native
// module is replaced), so a prop the library would reject fails here.
import fixture from './fixtures/widget-snapshot-v1.json';

const mockDraws = [];
let mockWidgetsOnScreen = [{ widgetName: 'Today', widgetId: 7, width: 320, height: 220 }];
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

import AsyncStorage from '@react-native-async-storage/async-storage';
import { buildWidgetTree } from 'react-native-android-widget/src/api/build-widget-tree';
import { requestWidgetUpdate } from 'react-native-android-widget';
import {
  ANDROID_WIDGET_NAME, ANDROID_SNAPSHOT_KEY, androidWidgetModule, widgetTaskHandler,
  redrawTodayWidget, loadDisplay, parseStored,
} from '../widget-android';

// Monday Nov 2 2026, 7:00 AM: COMP 271 at 10:25 is next, PHIL 130 follows.
const MONDAY_7AM = new Date(2026, 10, 2, 7, 0);

// Every piece of text in a drawn widget tree, in order.
const texts = (node, out = []) => {
  if (!node) return out;
  if (node.type === 'TextWidget') out.push(node.props.text);
  (node.children || []).forEach((c) => texts(c, out));
  return out;
};
const find = (node, type, out = []) => {
  if (!node) return out;
  if (node.type === type) out.push(node);
  (node.children || []).forEach((c) => find(c, type, out));
  return out;
};
const lastDraw = () => mockDraws[mockDraws.length - 1];

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.setSystemTime(MONDAY_7AM);
  jest.clearAllMocks();
  mockDraws.length = 0;
  mockWidgetsOnScreen = [{ widgetName: 'Today', widgetId: 7, width: 320, height: 220 }];
  await AsyncStorage.clear();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  console.log.mockRestore();
  jest.useRealTimers();
});

describe('the store widget-bridge.js talks to', () => {
  it('keeps the snapshot and redraws the widget with it', async () => {
    expect(await androidWidgetModule.writeSnapshot(JSON.stringify(fixture))).toBe(true);
    expect(JSON.parse(await AsyncStorage.getItem(ANDROID_SNAPSHOT_KEY))).toEqual(fixture);
    expect(await androidWidgetModule.readSnapshot()).toBe(JSON.stringify(fixture));
    expect(requestWidgetUpdate).toHaveBeenCalledWith(expect.objectContaining({ widgetName: ANDROID_WIDGET_NAME }));
    expect(texts(lastDraw())).toEqual(expect.arrayContaining(['NEXT CLASS', 'COMP 271', '10:25 AM']));
  });

  it('clearing it leaves a widget that asks the student to sign in', async () => {
    await androidWidgetModule.writeSnapshot(JSON.stringify(fixture));
    expect(await androidWidgetModule.clearSnapshot()).toBe(true);
    expect(await AsyncStorage.getItem(ANDROID_SNAPSHOT_KEY)).toBeNull();
    expect(texts(lastDraw())).toEqual(['Rambler Registrar', 'Open the app and sign in to see your next class.']);
  });

  it('keeps each kind of snapshot under its own key, and only the next-class one redraws', async () => {
    const G = 'group.x';
    await androidWidgetModule.writeSnapshot(JSON.stringify(fixture), G, 'nextClassSnapshot', 'NextClassWidget');
    const draws = mockDraws.length;
    await androidWidgetModule.writeSnapshot('{"v":1,"classes":[]}', G, 'registrationSnapshot', 'RegistrationWidget');
    expect(mockDraws.length).toBe(draws); // no Today redraw for the registration snapshot

    expect(JSON.parse(await androidWidgetModule.readSnapshot(G, 'nextClassSnapshot'))).toEqual(fixture);
    expect(await androidWidgetModule.readSnapshot(G, 'registrationSnapshot')).toBe('{"v":1,"classes":[]}');
    expect(JSON.parse(await AsyncStorage.getItem(ANDROID_SNAPSHOT_KEY))).toEqual(fixture);

    await androidWidgetModule.clearSnapshot(G, 'registrationSnapshot', 'RegistrationWidget');
    expect(await androidWidgetModule.readSnapshot(G, 'registrationSnapshot')).toBeNull();
    expect(await AsyncStorage.getItem(ANDROID_SNAPSHOT_KEY)).not.toBeNull(); // untouched
  });

  it('with no widget on the home screen the snapshot is still stored', async () => {
    mockWidgetsOnScreen = [];
    expect(await androidWidgetModule.writeSnapshot(JSON.stringify(fixture))).toBe(true);
    expect(await redrawTodayWidget()).toBe(false);
    expect(mockDraws).toEqual([]);
  });

  it('a build without the widget library: storing works and nothing throws', async () => {
    requestWidgetUpdate.mockRejectedValueOnce(new Error("'AndroidWidget' could not be found"));
    expect(await androidWidgetModule.writeSnapshot(JSON.stringify(fixture))).toBe(true);
    expect(await AsyncStorage.getItem(ANDROID_SNAPSHOT_KEY)).not.toBeNull();
  });
});

describe('what Android\'s widget task draws', () => {
  const run = async (widgetAction, info = { widgetName: 'Today', widgetId: 7, width: 320, height: 220 }) => {
    const renderWidget = jest.fn();
    await widgetTaskHandler({ widgetInfo: info, widgetAction, renderWidget });
    return renderWidget.mock.calls.length ? buildWidgetTree(renderWidget.mock.calls[0][0]) : null;
  };

  beforeEach(async () => {
    await AsyncStorage.setItem(ANDROID_SNAPSHOT_KEY, JSON.stringify(fixture));
  });

  it('draws the next class, its leave-by time and the rest of the day', async () => {
    const tree = await run('WIDGET_UPDATE');
    expect(texts(tree)).toEqual([
      'NEXT CLASS', '10:25 AM', 'COMP 271', 'Data Structures', 'Cuneo Hall-Room 109', 'Leave by 10:15 AM',
      '2:00 PM', 'PHIL 130', 'Cuneo Hall',
    ]);
    expect(find(tree, 'ListWidget')).toHaveLength(1);
  });

  it('draws when the widget is added and when it is resized', async () => {
    expect(texts(await run('WIDGET_ADDED'))).toContain('COMP 271');
    expect(texts(await run('WIDGET_RESIZED'))).toContain('COMP 271');
  });

  it('a short widget shows the class and leaves the list out', async () => {
    const tree = await run('WIDGET_RESIZED', { widgetName: 'Today', widgetId: 7, width: 320, height: 110 });
    expect(texts(tree)).toEqual([
      'NEXT CLASS', '10:25 AM', 'COMP 271', 'Data Structures', 'Cuneo Hall-Room 109', 'Leave by 10:15 AM',
    ]);
    expect(find(tree, 'ListWidget')).toEqual([]);
  });

  it('during a class: until when, and how far the next one is', async () => {
    jest.setSystemTime(new Date(2026, 10, 2, 10, 40));
    expect(texts(await run('WIDGET_UPDATE'))).toEqual([
      'NOW', 'Until 11:15 AM', 'COMP 271', 'Data Structures', 'Cuneo Hall-Room 109', 'Same building',
      '2:00 PM', 'PHIL 130', 'Cuneo Hall',
    ]);
  });

  it('a tap opens the map of the day the class is on', async () => {
    const tree = await run('WIDGET_UPDATE');
    expect(tree.props.clickAction).toBe('OPEN_URI');
    expect(tree.props.clickActionData).toEqual({ uri: 'ramblerregistrar://day-map?weekday=2' });
    jest.setSystemTime(new Date(2026, 10, 2, 20, 0)); // evening: next is Tuesday's
    expect((await run('WIDGET_UPDATE')).props.clickActionData).toEqual({ uri: 'ramblerregistrar://day-map?weekday=3' });
  });

  it('with nothing to count down to, it says why and a tap opens the app', async () => {
    await AsyncStorage.setItem(ANDROID_SNAPSHOT_KEY, JSON.stringify({ ...fixture, blocks: [] }));
    const tree = await run('WIDGET_UPDATE');
    expect(texts(tree)).toEqual(['No classes yet', 'Add classes to your Fall 2026 schedule in the app.']);
    expect(tree.props.clickAction).toBe('OPEN_APP');
  });

  it('something stored that is not a snapshot: asks to open the app', async () => {
    await AsyncStorage.setItem(ANDROID_SNAPSHOT_KEY, '{not json');
    expect(texts(await run('WIDGET_UPDATE'))).toEqual(['Rambler Registrar', 'Open the app to refresh your schedule.']);
  });

  it('ignores another widget, a delete, and a tap', async () => {
    expect(await run('WIDGET_UPDATE', { widgetName: 'Other', widgetId: 1, width: 1, height: 1 })).toBeNull();
    expect(await run('WIDGET_DELETED')).toBeNull();
    expect(await run('WIDGET_CLICK')).toBeNull();
    await expect(widgetTaskHandler(undefined)).resolves.toBeUndefined();
  });
});

describe('reading what is stored', () => {
  it('tells nothing stored from something unreadable', () => {
    expect(parseStored(null)).toBeNull();
    expect(parseStored('')).toBeNull();
    expect(parseStored('{not json')).toBe('unreadable');
    expect(parseStored('"text"')).toBe('unreadable');
    expect(parseStored(JSON.stringify(fixture))).toEqual(fixture);
  });

  it('a failed read asks to open the app instead of throwing', async () => {
    const broken = { getItem: jest.fn(async () => { throw new Error('disk'); }) };
    expect(await loadDisplay(MONDAY_7AM, broken)).toEqual({
      kind: 'message', title: 'Rambler Registrar', detail: 'Open the app to refresh your schedule.',
    });
  });
});
