import ExpoModulesCore
import Foundation
import WidgetKit

// RamblerWidgetBridge — the app's side of the hand-off to its widget.
//
// The widget (targets/widget) is a separate program. The only thing the two
// share is an App Group: a storage area both are entitled to. The app writes
// one JSON string there (the schedule snapshot, built and tested in
// widget-snapshot.js) and tells WidgetKit to redraw; the widget reads it.
//
// The group, key and widget kind are passed in from JS (widget-bridge.js is
// the one place they are written down) so this file holds no names to keep
// in step.
//
// Every function answers false, never throws, when the shared storage is
// not there. That is the case in a build without the App Group entitlement:
// the app must keep working exactly as before, just without a widget.
public class RamblerWidgetBridgeModule: Module {
  public func definition() -> ModuleDefinition {
    Name("RamblerWidgetBridge")

    // Store the snapshot and redraw the widget. true = stored.
    AsyncFunction("writeSnapshot") { (json: String, appGroup: String, key: String, widgetKind: String) -> Bool in
      guard let defaults = Self.sharedDefaults(appGroup) else { return false }
      defaults.set(json, forKey: key)
      WidgetCenter.shared.reloadTimelines(ofKind: widgetKind)
      return true
    }

    // Remove the snapshot (sign-out, account deletion) and redraw: the
    // widget must stop showing a schedule the moment nobody is signed in.
    AsyncFunction("clearSnapshot") { (appGroup: String, key: String, widgetKind: String) -> Bool in
      guard let defaults = Self.sharedDefaults(appGroup) else { return false }
      defaults.removeObject(forKey: key)
      WidgetCenter.shared.reloadTimelines(ofKind: widgetKind)
      return true
    }

    // What is stored now, or nil. For checking the hand-off from the app.
    AsyncFunction("readSnapshot") { (appGroup: String, key: String) -> String? in
      return Self.sharedDefaults(appGroup)?.string(forKey: key)
    }

    // The registration countdown on the Lock Screen and in the Dynamic
    // Island. Answers with a word (see RegistrationCountdownActivity), never
    // throws. On the main queue: the request must come from the app while
    // it is in front.
    AsyncFunction("startRegistrationCountdown") { (json: String) -> String in
      #if canImport(ActivityKit)
      return RegistrationCountdownActivity.start(json: json)
      #else
      return "unsupported"
      #endif
    }
    .runOnQueue(.main)

    AsyncFunction("endRegistrationCountdown") { () -> Bool in
      #if canImport(ActivityKit)
      return RegistrationCountdownActivity.end()
      #else
      return true
      #endif
    }
    .runOnQueue(.main)
  }

  // UserDefaults(suiteName:) hands back an object even when the app is not
  // entitled to the group; it then writes somewhere the widget can't see.
  // The container URL is nil in exactly that case, so ask it first.
  private static func sharedDefaults(_ appGroup: String) -> UserDefaults? {
    guard FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: appGroup) != nil else {
      return nil
    }
    return UserDefaults(suiteName: appGroup)
  }
}
