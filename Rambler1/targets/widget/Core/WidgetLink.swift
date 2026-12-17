import Foundation

// WidgetLink — the address a tap on the widget opens the app with.
//
// A widget can't open a screen; it hands the app a URL and the app decides
// where that goes (Rambler1/components/WidgetLinkGate.js). The format is
// written down on the app side in Rambler1/widget-link.js, and
// __tests__/widget-constants.test.js checks the scheme agrees with it and
// with app.json.
enum WidgetLink {
  static let scheme = "ramblerregistrar"
  static let dayMapHost = "day-map"

  /// The map of the day a class is on: ramblerregistrar://day-map?weekday=2
  /// (1 = Sunday ... 7 = Saturday). Without a usable weekday, today's map.
  static func dayMap(weekday: Int?) -> URL? {
    var components = URLComponents()
    components.scheme = scheme
    components.host = dayMapHost
    if let weekday = weekday, (1...7).contains(weekday) {
      components.queryItems = [URLQueryItem(name: "weekday", value: String(weekday))]
    }
    return components.url
  }

  /// The registration widget's tap: the Schedule tab.
  static let registrationHost = "registration"
  static var registration: URL? {
    var components = URLComponents()
    components.scheme = scheme
    components.host = registrationHost
    return components.url
  }

  /// Where a tap should go for what the widget is showing: the class's day
  /// map, or nowhere in particular (just open the app) when there is no
  /// class to point at.
  static func url(for display: WidgetDisplay) -> URL? {
    if case .classInfo(let d) = display { return dayMap(weekday: d.weekday) }
    return nil
  }
}
