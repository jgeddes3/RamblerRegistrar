// The Next Class widget, as @bacons/apple-targets should add it to the
// Xcode project that `expo prebuild` generates. Every file in this folder
// is compiled into the widget extension.
//
// Signing needs two things on the Apple Developer account, neither of which
// this file can create (see the README's widget section):
//   - the bundle identifier below, registered as an App ID, and
//   - the App Group the app and widget share, enabled on both App IDs.

/** @type {import('@bacons/apple-targets/app.plugin').ConfigFunction} */
module.exports = (config) => ({
  type: 'widget',
  name: 'RamblerWidget',
  // Shown under the widget in the gallery's search.
  displayName: 'Rambler Registrar',
  // A leading dot appends to the app's: com.johngeddes.ramblerregistrar.widget
  bundleIdentifier: '.widget',
  // The views use iOS 17's widget container background. The app itself still
  // installs on 15.1; older phones just aren't offered the widget.
  deploymentTarget: '17.0',
  entitlements: {
    // The same group as the app (app.json), so there is one place to change it.
    'com.apple.security.application-groups':
      config.ios.entitlements['com.apple.security.application-groups'],
  },
  colors: {
    // MAROON (theme.js): the tint of the widget's edit controls.
    $accent: '#A30046',
  },
});
