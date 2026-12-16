import SwiftUI
import WidgetKit

// Everything this extension offers. One widget for now; an App Intents
// control or a second widget would be listed here.
@main
struct RamblerWidgetBundle: WidgetBundle {
  var body: some Widget {
    NextClassWidget()
  }
}
