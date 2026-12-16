// widget-constants.test.js — the names the app and its widget must agree on.
// They are written down in more than one language (JS, the app config, and
// the widget's Swift); the lint rule for that is this test.
import fs from 'fs';
import path from 'path';

jest.mock('expo', () => ({ requireOptionalNativeModule: () => null }));
import { APP_GROUP, SNAPSHOT_KEY, WIDGET_KIND } from '../widget-bridge';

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
