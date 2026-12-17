import Foundation

// The names this widget shares with the app. The app's copies are in
// Rambler1/widget-bridge.js (and app.json for the group);
// Rambler1/__tests__/widget-constants.test.js fails if they drift.
enum WidgetConstants {
  /// The storage area the app and the widget are both entitled to.
  static let appGroup = "group.com.johngeddes.ramblerregistrar"
  /// Where in it the app leaves the schedule snapshot.
  static let snapshotKey = "nextClassSnapshot"
  /// This widget's kind: what the app names when it asks for a redraw.
  static let nextClassKind = "NextClassWidget"
  /// The registration widget's snapshot and kind.
  static let registrationKey = "registrationSnapshot"
  static let registrationKind = "RegistrationWidget"
  /// Where an App Intent leaves the address the app should open (PendingLink).
  static let pendingLinkKey = "pendingLink"
  /// The Control Center button's kind.
  static let dayMapControlKind = "DayMapControl"
}
