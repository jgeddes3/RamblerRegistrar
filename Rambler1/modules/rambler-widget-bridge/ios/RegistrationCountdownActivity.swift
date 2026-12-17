import Foundation

#if canImport(ActivityKit)
import ActivityKit

// Starts and ends the registration countdown (a Live Activity). Called from
// RamblerWidgetBridgeModule; what to start and when is decided in
// Rambler1/registration-activity.js, so this file only carries it out.
//
// Every path answers with a word and never throws: the app must run exactly
// as before on a phone, or an iOS version, where this can't work.
//   "unsupported"  this iOS version has no Live Activities
//   "disabled"     the person turned Live Activities off for the app
//   "later"        too early to start one here and now, and this iOS version
//                  can't be asked to start one later (before iOS 26)
//   "unchanged"    one for this opening time is already showing or scheduled
//   "started"      showing now
//   "scheduled"    iOS will start it at the given time
//   "failed"       the request was refused; the reason is logged
enum RegistrationCountdownActivity {
  struct Payload: Decodable {
    let termLabel: String
    let opensAtMs: Double
    let startAtMs: Double
    let isEstimate: Bool
    let rows: [Row]
    let alertTitle: String
    let alertBody: String

    struct Row: Decodable {
      let classNumber: String
      let label: String
    }
  }

  /// The opening time of the countdown last asked for. A scheduled one may
  /// not be listed among the app's activities until it starts, so this is
  /// what stops a second being scheduled on every visit.
  private static let requestedKey = "ramblerRegistrationCountdownOpensAtMs"

  static func start(json: String) -> String {
    guard #available(iOS 16.2, *) else { return "unsupported" }
    guard let data = json.data(using: .utf8),
          let payload = try? JSONDecoder().decode(Payload.self, from: data)
    else { return "failed" }
    guard ActivityAuthorizationInfo().areActivitiesEnabled else { return "disabled" }

    let opensAt = Date(timeIntervalSince1970: payload.opensAtMs / 1000)
    let startAt = Date(timeIntervalSince1970: payload.startAtMs / 1000)
    let now = Date()
    guard opensAt > now else { return "failed" }

    let defaults = UserDefaults.standard
    let showing = Activity<RegistrationActivityAttributes>.activities
    let sameShowing = showing.contains { abs($0.attributes.opensAt.timeIntervalSince(opensAt)) < 1 }
    let sameRequested = defaults.double(forKey: requestedKey) == payload.opensAtMs
    if sameShowing || sameRequested { return "unchanged" }

    // A different opening time (the student corrected it): take the old one down.
    for activity in showing {
      Task { await activity.end(nil, dismissalPolicy: .immediate) }
    }

    let attributes = RegistrationActivityAttributes(
      termLabel: payload.termLabel,
      opensAt: opensAt,
      isEstimate: payload.isEstimate,
      rows: payload.rows.map { .init(classNumber: $0.classNumber, label: $0.label) })
    // Stale at the opening time: that is what turns the clock into "Open now".
    let content = ActivityContent(
      state: RegistrationActivityAttributes.ContentState(started: true), staleDate: opensAt)

    do {
      // Less than a minute away counts as now.
      if startAt.timeIntervalSince(now) < 60 {
        _ = try Activity.request(attributes: attributes, content: content, pushType: nil)
        defaults.set(payload.opensAtMs, forKey: requestedKey)
        return "started"
      }
      guard #available(iOS 26.0, *) else { return "later" }
      let alert = AlertConfiguration(
        title: LocalizedStringResource(String.LocalizationValue(payload.alertTitle)),
        body: LocalizedStringResource(String.LocalizationValue(payload.alertBody)),
        sound: .default)
      // `startDate:` and not the newer `start:` spelling: both are in current
      // SDKs, but only this one is certain to be in the Xcode 26.0 SDK that
      // EAS builds SDK 54 apps with. It is deprecated in favour of `start:`,
      // which does the same thing; switch when the build image moves on.
      _ = try Activity.request(
        attributes: attributes, content: content, pushType: nil,
        style: .standard, alertConfiguration: alert, startDate: startAt)
      defaults.set(payload.opensAtMs, forKey: requestedKey)
      return "scheduled"
    } catch {
      NSLog("[RamblerWidgetBridge] registration countdown not started: %@", String(describing: error))
      return "failed"
    }
  }

  /// Take down anything showing and forget what was asked for (sign-out, or
  /// no registration time any more). true when there was nothing in the way.
  static func end() -> Bool {
    guard #available(iOS 16.2, *) else { return true }
    UserDefaults.standard.removeObject(forKey: requestedKey)
    for activity in Activity<RegistrationActivityAttributes>.activities {
      Task { await activity.end(nil, dismissalPolicy: .immediate) }
    }
    return true
  }
}
#endif
