import AppIntents
import SwiftUI
import WidgetKit

// A button for Control Center, the Lock Screen's corners and the Action
// button (iOS 18 and later): one press opens today's map in the app.
// It runs OpenDayMapIntent, the same thing Siri's "Open today's map" does.
@available(iOS 18.0, *)
struct DayMapControl: ControlWidget {
  var body: some ControlWidgetConfiguration {
    StaticControlConfiguration(kind: WidgetConstants.dayMapControlKind) {
      ControlWidgetButton(action: OpenDayMapIntent()) {
        Label("Today's map", systemImage: "map")
      }
    }
    .displayName("Today's map")
    .description("Opens the map of today's classes, with walking directions.")
  }
}
