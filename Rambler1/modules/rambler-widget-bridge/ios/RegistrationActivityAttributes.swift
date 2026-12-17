import Foundation

#if canImport(ActivityKit)
import ActivityKit

// What the registration countdown on the Lock Screen and in the Dynamic
// Island is told when it is started.
//
// THIS FILE EXISTS TWICE, and the two copies must stay identical below this
// comment: here (the app asks for the countdown) and in
// targets/widget/RegistrationActivityAttributes.swift (the widget extension
// draws it). iOS matches the two by the type's name. They can't share one
// file: the app's copy is compiled into a pod, the widget's into the
// extension. Rambler1/__tests__/widget-constants.test.js fails if they drift.
// ---- identical from here ----
@available(iOS 16.2, *)
struct RegistrationActivityAttributes: ActivityAttributes {
  /// Nothing changes while it runs: the clock is drawn by the system, and
  /// "Open now" comes from the activity going stale at the opening time.
  struct ContentState: Codable, Hashable {
    var started: Bool
  }

  struct Row: Codable, Hashable {
    /// What LOCUS asks for; "" when no section is picked yet.
    var classNumber: String
    /// "COMP 271 · 002"
    var label: String
  }

  /// "Fall 2027"
  var termLabel: String
  var opensAt: Date
  /// The time is the app's estimate, not one entered from LOCUS.
  var isEstimate: Bool
  /// The first few classes to sign up for, in the order to try them.
  var rows: [Row]
}
// ---- identical to here ----
#endif
