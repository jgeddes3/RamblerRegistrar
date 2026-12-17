import SwiftUI

// The app's colours (Rambler1/theme.js), with a dark set for the widget:
// unlike the app, which is light only, a Home Screen widget follows the
// phone's appearance.
struct Palette {
  let background: Color
  let ink: Color
  let stone: Color
  let brand: Color
  let hairline: Color
  /// A transfer that won't fit (WARN.fg in theme.js).
  let warning: Color

  static let light = Palette(
    background: Color(hex: "#FBF9F4") ?? .white,   // PARCHMENT
    ink: Color(hex: "#26191E") ?? .black,          // INK
    stone: Color(hex: "#7A7069") ?? .gray,         // STONE
    brand: Color(hex: "#A30046") ?? .red,          // MAROON
    hairline: Color(hex: "#E9E2D8") ?? .gray,      // HAIRLINE
    warning: Color(hex: "#92400E") ?? .orange)     // WARN.fg

  static let dark = Palette(
    background: Color(hex: "#1D1518") ?? .black,
    ink: Color(hex: "#F6F1EA") ?? .white,
    stone: Color(hex: "#B5AAA1") ?? .gray,
    brand: Color(hex: "#F08FB4") ?? .pink,         // maroon lifted to read on dark
    hairline: Color(hex: "#3A2D31") ?? .gray,
    warning: Color(hex: "#F5C06A") ?? .orange)

  static func of(_ scheme: ColorScheme) -> Palette { scheme == .dark ? .dark : .light }
}

extension Color {
  /// "#RRGGBB" -> Color, or nil for anything else (the snapshot's course
  /// colour is optional and comes from outside this program).
  init?(hex: String?) {
    guard var text = hex?.trimmingCharacters(in: .whitespaces) else { return nil }
    if text.hasPrefix("#") { text.removeFirst() }
    guard text.count == 6, let value = UInt32(text, radix: 16) else { return nil }
    self.init(
      .sRGB,
      red: Double((value >> 16) & 0xFF) / 255,
      green: Double((value >> 8) & 0xFF) / 255,
      blue: Double(value & 0xFF) / 255,
      opacity: 1)
  }
}
