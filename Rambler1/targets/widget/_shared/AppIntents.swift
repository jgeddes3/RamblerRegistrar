import AppIntents
import Foundation

// AppIntents — what Siri, the Shortcuts app, Spotlight, the Action button
// and Control Center can ask this app to do.
//
// Three things, all answered from the snapshot the app already leaves for
// its widgets, so none of them needs the network or a sign-in step:
//   "What's my next class?"   spoken, without opening the app
//   "When do I leave?"        spoken, without opening the app
//   "Open today's map"        opens the app on the day map
//
// The words spoken are in SpokenAnswers.swift (tested there). This file is
// only the plumbing: it is compiled into the app and into the widget
// extension, because Control Center runs its button from the extension.
//
// iOS 16 and later. On iOS 15 none of this exists and the app is unchanged.

@available(iOS 16.0, *)
struct NextClassIntent: AppIntent {
  static var title: LocalizedStringResource = "What's my next class?"
  static var description = IntentDescription("Says your next class, when it starts and where it is.")
  static var openAppWhenRun: Bool = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let answer = SpokenAnswers.nextClass(SnapshotStore.read(), at: Date(), calendar: .current)
    return .result(dialog: "\(answer)")
  }
}

@available(iOS 16.0, *)
struct LeaveTimeIntent: AppIntent {
  static var title: LocalizedStringResource = "When do I leave?"
  static var description = IntentDescription("Says when to leave for your next class, or how far the walk is.")
  static var openAppWhenRun: Bool = false

  func perform() async throws -> some IntentResult & ProvidesDialog {
    let answer = SpokenAnswers.leaveTime(SnapshotStore.read(), at: Date(), calendar: .current)
    return .result(dialog: "\(answer)")
  }
}

// Opening a page: the intent can't navigate the app itself (the app's
// screens are JavaScript, and on a cold start they aren't running yet when
// this is called). So it leaves a note saying where to go, and the app
// picks the note up as soon as it comes to the front
// (components/WidgetLinkGate.js). openAppWhenRun brings the app forward.
@available(iOS 16.0, *)
struct OpenDayMapIntent: AppIntent {
  static var title: LocalizedStringResource = "Open today's map"
  static var description = IntentDescription("Opens the map of today's classes, with walking directions.")
  static var openAppWhenRun: Bool = true

  func perform() async throws -> some IntentResult {
    PendingLink.leave(WidgetLink.dayMap(weekday: nil))
    return .result()
  }
}

// The phrases Siri knows without any setup. Only in the app itself: iOS
// reads them from the app, not from an extension. The widget extension has
// no ExpoModulesCore, which is how this file tells the two apart.
#if canImport(ExpoModulesCore)
@available(iOS 16.4, *)
struct RamblerShortcuts: AppShortcutsProvider {
  static var appShortcuts: [AppShortcut] {
    AppShortcut(
      intent: NextClassIntent(),
      phrases: [
        "What's my next class in \(.applicationName)",
        "Next class in \(.applicationName)",
        "Ask \(.applicationName) for my next class",
      ],
      shortTitle: "Next class",
      systemImageName: "calendar")
    AppShortcut(
      intent: LeaveTimeIntent(),
      phrases: [
        "When do I leave in \(.applicationName)",
        "When should I leave for class in \(.applicationName)",
        "Ask \(.applicationName) when to leave",
      ],
      shortTitle: "When to leave",
      systemImageName: "figure.walk")
    AppShortcut(
      intent: OpenDayMapIntent(),
      phrases: [
        "Open today's map in \(.applicationName)",
        "Show my day in \(.applicationName)",
      ],
      shortTitle: "Today's map",
      systemImageName: "map")
  }
}
#endif
