import SwiftUI
import WidgetKit

// Everything this extension offers.
@main
struct RamblerWidgetBundle: WidgetBundle {
  var body: some Widget {
    NextClassWidget()
    RegistrationWidget()
    RegistrationLiveActivity()
  }
}
