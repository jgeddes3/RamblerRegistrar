// widget-constants.test.js — the names the app and its widget must agree on.
// They are written down in more than one language (JS, the app config, and
// the widget's Swift); the lint rule for that is this test.
import fs from 'fs';
import path from 'path';

jest.mock('expo', () => ({ requireOptionalNativeModule: () => null }));
import {
  APP_GROUP, SNAPSHOT_KEY, WIDGET_KIND, REGISTRATION_KEY, REGISTRATION_WIDGET_KIND, PENDING_LINK_KEY,
} from '../widget-bridge';
import { SNAPSHOT_VERSION } from '../widget-snapshot';
import { LINK_SCHEME, DAY_MAP_HOST, REGISTRATION_HOST } from '../widget-link';
import { REGISTRATION_SNAPSHOT_VERSION } from '../registration-plan';

const ROOT = path.join(__dirname, '..');
const appJson = JSON.parse(fs.readFileSync(path.join(ROOT, 'app.json'), 'utf8')).expo;

test('the App Group is the bundle identifier with "group." in front', () => {
  expect(APP_GROUP).toBe(`group.${appJson.ios.bundleIdentifier}`);
});

test('the app is entitled to the group it writes to', () => {
  expect(appJson.ios.entitlements['com.apple.security.application-groups']).toEqual([APP_GROUP]);
});

test('the Swift module holds no names of its own: JS passes them in', () => {
  const swift = fs.readFileSync(
    path.join(ROOT, 'modules/rambler-widget-bridge/ios/RamblerWidgetBridgeModule.swift'), 'utf8');
  for (const name of [APP_GROUP, SNAPSHOT_KEY, WIDGET_KIND]) expect(swift).not.toContain(`"${name}"`);
  expect(swift).toContain('Name("RamblerWidgetBridge")');
  for (const fn of ['writeSnapshot', 'clearSnapshot', 'readSnapshot']) expect(swift).toContain(`AsyncFunction("${fn}")`);
});

test('the local module is declared for autolinking under the class the Swift file defines', () => {
  const config = JSON.parse(fs.readFileSync(path.join(ROOT, 'modules/rambler-widget-bridge/expo-module.config.json'), 'utf8'));
  expect(config.apple.modules).toEqual(['RamblerWidgetBridgeModule']);
});

// ---- the widget target (targets/widget) ---------------------------------------
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const swiftString = (source, name) => {
  const m = source.match(new RegExp(`static let ${name} = "([^"]*)"`));
  return m ? m[1] : null;
};

test("the widget's Swift names match the app's", () => {
  const swift = read('targets/widget/_shared/WidgetConstants.swift');
  expect(swiftString(swift, 'appGroup')).toBe(APP_GROUP);
  expect(swiftString(swift, 'snapshotKey')).toBe(SNAPSHOT_KEY);
  expect(swiftString(swift, 'nextClassKind')).toBe(WIDGET_KIND);
});

test('the widget is registered under the kind the app asks to redraw, and reads the shared names', () => {
  expect(read('targets/widget/NextClassWidget.swift')).toContain('StaticConfiguration(kind: WidgetConstants.nextClassKind');
  const store = read('targets/widget/_shared/SnapshotStore.swift');
  expect(store).toContain('UserDefaults(suiteName: WidgetConstants.appGroup)');
  expect(store).toContain('forKey: WidgetConstants.snapshotKey');
});

test('the widget reads the snapshot version the app writes', () => {
  const m = read('targets/widget/_shared/ScheduleSnapshot.swift').match(/static let supportedVersion = (\d+)/);
  expect(Number(m && m[1])).toBe(SNAPSHOT_VERSION);
});

test('the widget target: a widget, under the app\'s bundle id, entitled to the same group', () => {
  // eslint-disable-next-line global-require
  const target = require('../targets/widget/expo-target.config.js')(appJson);
  expect(target.type).toBe('widget');
  expect(target.bundleIdentifier).toBe('.widget'); // -> <app bundle id>.widget
  expect(target.entitlements['com.apple.security.application-groups']).toEqual([APP_GROUP]);
  expect(appJson.plugins).toContain('@bacons/apple-targets');
});

test("the plugin's own storage module stays out of the app: its pod needs iOS 16.4, the app supports 15.1", () => {
  const pkg = JSON.parse(read('package.json'));
  expect(pkg.expo.autolinking.exclude).toContain('@bacons/apple-targets');
});

test('the shared logic stays Foundation-only so it can be tested on a Mac without the app', () => {
  // AppIntents.swift is the one shared file that needs more (Siri); the
  // words it speaks come from SpokenAnswers, which is Foundation-only.
  const dir = path.join(ROOT, 'targets/widget/_shared');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.swift') && f !== 'AppIntents.swift')) {
    const imports = [...fs.readFileSync(path.join(dir, file), 'utf8').matchAll(/^import (\w+)/gm)].map((m) => m[1]);
    expect([file, imports]).toEqual([file, ['Foundation']]);
  }
});

test('the link address: one scheme in the app config, JS and the widget', () => {
  expect(appJson.scheme).toBe(LINK_SCHEME);
  const swift = read('targets/widget/_shared/WidgetLink.swift');
  expect(swiftString(swift, 'scheme')).toBe(LINK_SCHEME);
  expect(swiftString(swift, 'dayMapHost')).toBe(DAY_MAP_HOST);
  expect(read('targets/widget/NextClassWidget.swift')).toContain('.widgetURL(WidgetLink.url(for: entry.display))');
});

test('the page the link opens is registered where the link handler sends it', () => {
  expect(read('App.js')).toContain('<Stack.Screen name="DayMap" component={DayMapScreen}');
  expect(read('components/WidgetLinkGate.js')).toContain("navigation.navigate('More', { screen: 'DayMap'");
});

// ---- the Android widget (react-native-android-widget) --------------------------
describe('the Android widget', () => {
  const appJson = require('../app.json');
  const plugin = appJson.expo.plugins.find((p) => Array.isArray(p) && p[0] === 'react-native-android-widget');

  test('is registered under the name the app redraws', () => {
    const names = jest.requireActual('../widget-android-names');
    expect(plugin).toBeTruthy();
    expect(plugin[1].widgets.map((w) => w.name)).toEqual([
      names.ANDROID_WIDGET_NAME, names.SEAT_WATCH_WIDGET_NAME, names.REGISTRATION_ANDROID_WIDGET_NAME,
    ]);
  });

  test('knows each snapshot by the key the bridge stores it under', () => {
    const names = jest.requireActual('../widget-android-names');
    expect(names.NEXT_CLASS_SNAPSHOT_KEY).toBe(SNAPSHOT_KEY);
    expect(names.REGISTRATION_BRIDGE_KEY).toBe(REGISTRATION_KEY);
  });

  test("the registration widget's tap opens the address the app reads", () => {
    expect(read('components/RegistrationAndroidWidget.js')).toContain('REGISTRATION_HOST');
  });

  test('each refreshes as often as Android allows, and can be resized both ways', () => {
    for (const widget of plugin[1].widgets) {
      expect(widget.updatePeriodMillis).toBe(30 * 60 * 1000);
      expect(widget.resizeMode).toBe('horizontal|vertical');
    }
  });

  test('the seat-watch snapshot has a key of its own, apart from the Today widget\'s', () => {
    const names = jest.requireActual('../widget-android-names');
    expect(names.SEAT_WATCH_SNAPSHOT_KEY).not.toBe(names.ANDROID_SNAPSHOT_KEY);
    expect(names.SEAT_WATCH_SNAPSHOT_KEY.startsWith(`${names.ANDROID_SNAPSHOT_KEY}:`)).toBe(true);
  });

  test('ships the fonts its face is drawn in', () => {
    const face = read('components/TodayWidget.js');
    for (const font of plugin[1].fonts) {
      expect(fs.existsSync(path.join(ROOT, font))).toBe(true);
      expect(face).toContain(path.basename(font, '.ttf'));
    }
    // The other faces use fonts that are shipped too.
    const used = (read('components/SeatWatchWidget.js') + read('components/RegistrationAndroidWidget.js'))
      .match(/CormorantGaramond-\w+/g) || [];
    for (const name of used) expect(plugin[1].fonts.join(' ')).toContain(`${name}.ttf`);
  });

  test('the app starts from index.js, which registers the widget task on Android only', () => {
    expect(require('../package.json').main).toBe('index.js');
    const entry = read('index.js');
    // The app is loaded inside a try, after the seat-alert task, so a failure
    // to load shows a screen instead of a launch screen that never leaves.
    expect(entry).toMatch(/require\('\.\/seat-alert-task'\);\s*Root = require\('\.\/App'\)\.default;/);
    expect(entry).toContain('if (registerRootComponent) registerRootComponent(Root);');
    expect(entry).toMatch(/Platform\.OS === 'android'[\s\S]*registerWidgetTaskHandler\(widgetTaskHandler\)/);
  });

  test('the tap opens the same day-map address the iOS widget uses', () => {
    const face = read('components/TodayWidget.js');
    expect(face).toContain("from '../widget-link'");
    expect(appJson.expo.scheme).toBe(LINK_SCHEME);
  });
});

// ---- the registration widget ------------------------------------------------------
test("the registration widget's names match the app's", () => {
  const swift = read('targets/widget/_shared/WidgetConstants.swift');
  expect(swiftString(swift, 'registrationKey')).toBe(REGISTRATION_KEY);
  expect(swiftString(swift, 'registrationKind')).toBe(REGISTRATION_WIDGET_KIND);
  const widget = read('targets/widget/RegistrationWidget.swift');
  expect(widget).toContain('StaticConfiguration(kind: WidgetConstants.registrationKind');
  expect(widget).toContain('forKey: WidgetConstants.registrationKey');
  expect(read('targets/widget/RamblerWidgetBundle.swift')).toContain('RegistrationWidget()');
});

test('the registration widget reads the snapshot version the app writes', () => {
  const m = read('targets/widget/_shared/RegistrationSnapshot.swift').match(/static let supportedVersion = (\d+)/);
  expect(Number(m && m[1])).toBe(REGISTRATION_SNAPSHOT_VERSION);
});

test("the registration widget's tap address is one the app reads", () => {
  const swift = read('targets/widget/_shared/WidgetLink.swift');
  expect(swiftString(swift, 'registrationHost')).toBe(REGISTRATION_HOST);
  expect(read('targets/widget/RegistrationWidget.swift')).toContain('.widgetURL(WidgetLink.registration)');
});

// ---- the registration countdown (Live Activity) -----------------------------------
test('the countdown\'s attributes are the same in the app\'s module and in the widget', () => {
  // iOS matches the two by type name; the fields must match too, or the
  // widget can't read what the app started.
  const between = (source) => {
    const m = source.match(/\/\/ ---- identical from here ----([\s\S]*?)\/\/ ---- identical to here ----/);
    return m ? m[1] : null;
  };
  const inModule = between(read('modules/rambler-widget-bridge/ios/RegistrationActivityAttributes.swift'));
  const inWidget = between(read('targets/widget/RegistrationActivityAttributes.swift'));
  expect(inModule).toContain('struct RegistrationActivityAttributes: ActivityAttributes');
  expect(inWidget).toBe(inModule);
});

test('the countdown is offered by the widget bundle and allowed by the app config', () => {
  expect(read('targets/widget/RamblerWidgetBundle.swift')).toContain('RegistrationLiveActivity()');
  expect(appJson.ios.infoPlist.NSSupportsLiveActivities).toBe(true);
  const module = read('modules/rambler-widget-bridge/ios/RamblerWidgetBridgeModule.swift');
  for (const fn of ['startRegistrationCountdown', 'endRegistrationCountdown']) {
    expect(module).toContain(`AsyncFunction("${fn}")`);
  }
});

test('what the native side decodes is what registration-activity.js sends', () => {
  // eslint-disable-next-line global-require
  const { countdownPlan } = require('../registration-activity');
  const opensAt = new Date(Date.now() + 3600 * 1000).toISOString();
  const { payload } = countdownPlan({
    term: { label: 'Fall 2027' }, opensAt, source: 'yours',
    classes: [{ code: 'COMP 271', section: '002', classNumber: '4821' }],
  });
  const swift = read('modules/rambler-widget-bridge/ios/RegistrationCountdownActivity.swift');
  const decodable = swift.match(/struct Payload: Decodable \{([\s\S]*?)\n    struct Row/)[1];
  const fields = [...decodable.matchAll(/let (\w+):/g)].map((m) => m[1]).sort();
  expect(fields).toEqual(Object.keys(payload).sort());
  const rowFields = [...swift.match(/struct Row: Decodable \{([\s\S]*?)\}/)[1].matchAll(/let (\w+):/g)].map((m) => m[1]).sort();
  expect(rowFields).toEqual(Object.keys(payload.rows[0]).sort());
});

// ---- the Smart Stack ----------------------------------------------------------------
test('every Next Class entry tells iOS how much it matters, from the tested score', () => {
  const widget = read('targets/widget/NextClassWidget.swift');
  expect(widget).toContain('var relevance: TimelineEntryRelevance?');
  expect(widget).toContain('score: NextClass.relevance(for: content, at: date, calendar: calendar)');
});

// ---- Siri, Shortcuts and Control Center -------------------------------------------
test('the note an App Intent leaves is read under the same key, in the same format', () => {
  expect(swiftString(read('targets/widget/_shared/WidgetConstants.swift'), 'pendingLinkKey')).toBe(PENDING_LINK_KEY);
  // "<seconds>|<url>": written by PendingLink.swift, read by the bridge module.
  expect(read('targets/widget/_shared/PendingLink.swift')).toContain('"\\(Int(date.timeIntervalSince1970))|\\(url.absoluteString)"');
  const module = read('modules/rambler-widget-bridge/ios/RamblerWidgetBridgeModule.swift');
  expect(module).toContain('AsyncFunction("takePendingLink")');
  expect(module).toContain('stored.firstIndex(of: "|")');
});

test('the three intents exist, and the phrases Siri knows are only in the app', () => {
  const intents = read('targets/widget/_shared/AppIntents.swift');
  for (const name of ['NextClassIntent', 'LeaveTimeIntent', 'OpenDayMapIntent']) {
    expect(intents).toContain(`struct ${name}: AppIntent`);
  }
  // Spoken answers come from the tested sentences, not from this file.
  expect(intents).toContain('SpokenAnswers.nextClass(');
  expect(intents).toContain('SpokenAnswers.leaveTime(');
  // Every phrase has to name the app, or iOS rejects it.
  const provider = intents.slice(intents.indexOf('#if canImport(ExpoModulesCore)'));
  expect(provider).toContain('struct RamblerShortcuts: AppShortcutsProvider');
  const phrases = [...provider.matchAll(/^\s+"([^"]+)",?$/gm)].map((m) => m[1]);
  expect(phrases.length).toBeGreaterThanOrEqual(6);
  for (const phrase of phrases) expect(phrase).toContain('\\(.applicationName)');
});

test('the Control Center button is in the widget bundle and runs the open-map intent', () => {
  expect(read('targets/widget/RamblerWidgetBundle.swift')).toContain('DayMapControl()');
  const control = read('targets/widget/DayMapControl.swift');
  expect(control).toContain('ControlWidgetButton(action: OpenDayMapIntent())');
  expect(control).toContain('StaticControlConfiguration(kind: WidgetConstants.dayMapControlKind)');
});
