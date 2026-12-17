import ActivityKit
import SwiftUI
import WidgetKit

// The registration countdown on the Lock Screen and in the Dynamic Island.
//
// The app asks for it (modules/rambler-widget-bridge, decided in
// Rambler1/registration-activity.js); iOS starts it two hours before the
// student's window opens. It needs no updates while it runs: the clock is
// the system's, and the activity is marked stale at the opening time, which
// is what switches it to "Open now".
struct RegistrationLiveActivity: Widget {
  private static func rows(_ attributes: RegistrationActivityAttributes) -> [RegistrationRow] {
    attributes.rows.map { RegistrationRow(classNumber: $0.classNumber, label: $0.label, risk: nil) }
  }

  /// Stale means the opening time has passed. The date check covers the
  /// moment before the system has redrawn it as stale.
  private static func isOpen(_ context: ActivityViewContext<RegistrationActivityAttributes>) -> Bool {
    context.isStale || Date() >= context.attributes.opensAt
  }

  var body: some WidgetConfiguration {
    ActivityConfiguration(for: RegistrationActivityAttributes.self) { context in
      // The Lock Screen banner. Light on purpose: the Lock Screen draws it
      // on its own material, and the app's parchment reads on both.
      RegistrationBanner(
        termLabel: context.attributes.termLabel,
        opensAt: context.attributes.opensAt,
        isEstimate: context.attributes.isEstimate,
        rows: Self.rows(context.attributes),
        isOpen: Self.isOpen(context),
        palette: .light,
        opensAtText: Display.time(context.attributes.opensAt, calendar: .current))
        .activityBackgroundTint(Palette.light.background)
        .activitySystemActionForegroundColor(Palette.light.ink)
        .widgetURL(WidgetLink.registration)
    } dynamicIsland: { context in
      let open = Self.isOpen(context)
      return DynamicIsland {
        DynamicIslandExpandedRegion(.leading) {
          VStack(alignment: .leading, spacing: 2) {
            Text("Registration").font(.caption).foregroundStyle(.secondary)
            Text(context.attributes.termLabel).font(.headline)
          }
        }
        DynamicIslandExpandedRegion(.trailing) {
          if open {
            Text("Open now").font(.headline)
          } else {
            RegistrationClock(opensAt: context.attributes.opensAt)
              .font(.title3.weight(.semibold))
              .multilineTextAlignment(.trailing)
          }
        }
        DynamicIslandExpandedRegion(.bottom) {
          RegistrationClassList(rows: Self.rows(context.attributes), palette: .dark)
            .frame(maxWidth: .infinity, alignment: .leading)
        }
      } compactLeading: {
        Image(systemName: "calendar.badge.clock")
      } compactTrailing: {
        if open {
          Text("Open")
        } else {
          RegistrationClock(opensAt: context.attributes.opensAt)
            .frame(maxWidth: 56)
            .multilineTextAlignment(.trailing)
        }
      } minimal: {
        Image(systemName: "calendar.badge.clock")
      }
      .widgetURL(WidgetLink.registration)
    }
  }
}
