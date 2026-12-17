import SwiftUI
import WidgetKit

// Everything this extension offers.
@main
struct RamblerWidgetBundle: WidgetBundle {
  var body: some Widget {
    NextClassWidget()
    RegistrationWidget()
    RegistrationLiveActivity()
    // Control Center buttons exist from iOS 18.
    if #available(iOS 18.0, *) {
      DayMapControl()
    }
  }
}
