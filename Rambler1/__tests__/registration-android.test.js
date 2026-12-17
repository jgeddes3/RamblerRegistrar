// registration-android.test.js — the Android registration widget: drawn from
// the snapshot the app keeps for the iOS one. The library's real primitives
// and tree builder are used; only its native module is replaced.
import fixtureFile from './fixtures/registration-snapshot-v1.json';

const mockDraws = [];
let mockWidgetsOnScreen = [];
jest.mock('react-native-android-widget', () => {
  const { buildWidgetTree } = jest.requireActual('react-native-android-widget/src/api/build-widget-tree');
  return {
    FlexWidget: jest.requireActual('react-native-android-widget/src/widgets/FlexWidget').FlexWidget,
    TextWidget: jest.requireActual('react-native-android-widget/src/widgets/TextWidget').TextWidget,
    ListWidget: jest.requireActual('react-native-android-widget/src/widgets/ListWidget').ListWidget,
    requestWidgetUpdate: jest.fn(async ({ widgetName, renderWidget, widgetNotFound }) => {
      const widgets = mockWidgetsOnScreen.filter((w) => w.widgetName === widgetName);
      if (widgets.length === 0 && widgetNotFound) widgetNotFound();
      for (const info of widgets) mockDraws.push({ widgetName, tree: buildWidgetTree(await renderWidget(info)) });
    }),
  };
});

import AsyncStorage from '@react-native-async-storage/async-storage';
import { buildWidgetTree } from 'react-native-android-widget/src/api/build-widget-tree';
import { androidWidgetModule, widgetTaskHandler } from '../widget-android';
import { REGISTRATION_STORAGE_KEY, REGISTRATION_BRIDGE_KEY, ANDROID_SNAPSHOT_KEY } from '../widget-android-names';
import { redrawRegistrationWidget } from '../registration-android';

const at = (y, m, d, hh = 0, mm = 0) => new Date(y, m - 1, d, hh, mm);
const fixture = { ...fixtureFile, opensAt: at(2027, 4, 14, 10, 0).toISOString() };
const NOW = at(2027, 4, 2, 9, 0); // twelve days out
const INFO = { widgetName: 'Registration', widgetId: 11, width: 320, height: 240 };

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
const run = async (widgetAction, info = INFO) => {
  const renderWidget = jest.fn();
  await widgetTaskHandler({ widgetInfo: info, widgetAction, renderWidget });
  return renderWidget.mock.calls.length ? buildWidgetTree(renderWidget.mock.calls[0][0]) : null;
};

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'setImmediate', 'queueMicrotask'] });
  jest.setSystemTime(NOW);
  jest.clearAllMocks();
  mockDraws.length = 0;
  mockWidgetsOnScreen = [INFO, { widgetName: 'Today', widgetId: 7, width: 320, height: 220 }];
  await AsyncStorage.clear();
  jest.spyOn(console, 'log').mockImplementation(() => {});
});
afterEach(() => {
  console.log.mockRestore();
  jest.useRealTimers();
});

describe('when the app writes the registration snapshot', () => {
  it('it is kept under its own key and the registration widget redraws, not the Today widget', async () => {
    await androidWidgetModule.writeSnapshot(JSON.stringify(fixture), 'group', REGISTRATION_BRIDGE_KEY, 'RegistrationWidget');
    expect(JSON.parse(await AsyncStorage.getItem(REGISTRATION_STORAGE_KEY)).term.label).toBe('Fall 2027');
    expect(await AsyncStorage.getItem(ANDROID_SNAPSHOT_KEY)).toBeNull();
    expect(mockDraws.map((d) => d.widgetName)).toEqual(['Registration']);
    expect(texts(mockDraws[0].tree)).toEqual(expect.arrayContaining(['In 12 days', 'Wed, Apr 14 at 10:00 AM']));
  });

  it('clearing it (sign-out) leaves a widget that asks to sign in', async () => {
    await androidWidgetModule.writeSnapshot(JSON.stringify(fixture), 'group', REGISTRATION_BRIDGE_KEY, 'RegistrationWidget');
    await androidWidgetModule.clearSnapshot('group', REGISTRATION_BRIDGE_KEY, 'RegistrationWidget');
    expect(await AsyncStorage.getItem(REGISTRATION_STORAGE_KEY)).toBeNull();
    expect(texts(mockDraws[mockDraws.length - 1].tree)).toEqual([
      'Rambler Registrar', 'Open the app and sign in to see when you register.',
    ]);
  });

  it('with no registration widget on the home screen, nothing is drawn', async () => {
    mockWidgetsOnScreen = [];
    await androidWidgetModule.writeSnapshot(JSON.stringify(fixture), 'group', REGISTRATION_BRIDGE_KEY, 'RegistrationWidget');
    expect(await redrawRegistrationWidget()).toBe(false);
    expect(mockDraws).toEqual([]);
  });
});

describe("what Android's widget task draws", () => {
  beforeEach(async () => {
    await AsyncStorage.setItem(REGISTRATION_STORAGE_KEY, JSON.stringify(fixture));
  });

  it('weeks out: the day count, the time, how many may be full, and the list with class numbers', async () => {
    const tree = await run('WIDGET_UPDATE');
    expect(texts(tree)).toEqual([
      'REGISTRATION', 'Fall 2027', 'In 12 days', 'Wed, Apr 14 at 10:00 AM', '5 classes, 3 may be full',
      '4821', 'COMP 271 · 002', 'May be full',
      '4822', 'COMP 271 · 02L', 'May be full',
      '2718', 'MATH 162 · 001', 'Tight',
      '3301', 'PHIL 130 · 004',
      '3120', 'UCWR 110 · 012',
    ]);
    expect(find(tree, 'ListWidget')).toHaveLength(1);
  });

  it('the count moves on by itself as days pass', async () => {
    jest.setSystemTime(at(2027, 4, 13, 8, 0));
    expect(texts(await run('WIDGET_UPDATE'))).toContain('Tomorrow');
    jest.setSystemTime(at(2027, 4, 14, 7, 30));
    expect(texts(await run('WIDGET_UPDATE'))).toContain('Today');
  });

  it('once open: says so and keeps the list', async () => {
    jest.setSystemTime(at(2027, 4, 14, 10, 5));
    const said = texts(await run('WIDGET_UPDATE'));
    expect(said).toEqual(expect.arrayContaining([
      'REGISTRATION OPEN', 'Open now', 'Since Wed, Apr 14 at 10:00 AM', '5 classes to register', '4821',
    ]));
  });

  it('an estimated time says to check LOCUS', async () => {
    await AsyncStorage.setItem(REGISTRATION_STORAGE_KEY, JSON.stringify({ ...fixture, source: 'estimate' }));
    expect(texts(await run('WIDGET_ADDED'))).toContain('Estimate. Check LOCUS.');
  });

  it('a short widget keeps the countdown and leaves the list out', async () => {
    const tree = await run('WIDGET_RESIZED', { ...INFO, height: 110 });
    expect(texts(tree)).toEqual([
      'REGISTRATION', 'Fall 2027', 'In 12 days', 'Wed, Apr 14 at 10:00 AM', '5 classes, 3 may be full',
    ]);
    expect(find(tree, 'ListWidget')).toEqual([]);
  });

  it('a tap opens the registration address the iOS widget uses', async () => {
    const tree = await run('WIDGET_UPDATE');
    expect(tree.props.clickAction).toBe('OPEN_URI');
    expect(tree.props.clickActionData).toEqual({ uri: 'ramblerregistrar://registration' });
  });

  it('after registration week: says it is over, and a tap opens the app', async () => {
    jest.setSystemTime(at(2027, 5, 1, 9, 0));
    const tree = await run('WIDGET_UPDATE');
    expect(texts(tree)).toEqual(['Registration', 'Fall 2027 registration week is over. Open the app for the next one.']);
    expect(tree.props.clickAction).toBe('OPEN_APP');
  });

  it('nothing stored, or something unreadable, asks to open the app', async () => {
    await AsyncStorage.removeItem(REGISTRATION_STORAGE_KEY);
    expect(texts(await run('WIDGET_ADDED'))).toContain('Open the app and sign in to see when you register.');
    await AsyncStorage.setItem(REGISTRATION_STORAGE_KEY, '{not json');
    expect(texts(await run('WIDGET_ADDED'))).toContain('Open the app to refresh your registration time.');
  });

  it('a delete or a tap needs nothing from the task', async () => {
    expect(await run('WIDGET_DELETED')).toBeNull();
    expect(await run('WIDGET_CLICK')).toBeNull();
  });
});
