import SwiftUI
import AppKit

// widget-preview — draws the widget's faces to PNG on a Mac, at iPhone widget
// sizes, in light and dark, for each state the schedule can be in. A way to
// look at layout changes without a device:
//
//   npm run widget:preview      (from Rambler1/; writes targets/.build/preview)
//
// It compiles the widget's real views and Core against the same fixture the
// tests use. Not part of the app or the widget: this folder has no
// expo-target.config, so the build ignores it. Sizes and margins here are
// close to an iPhone's, not exact, and the Lock Screen column only shows the
// text: the system draws the real thing in its own tint.
let chicago: Calendar = {
  var c = Calendar(identifier: .gregorian); c.timeZone = TimeZone(identifier: "America/Chicago")!; return c
}()
func at(_ y: Int, _ mo: Int, _ d: Int, _ h: Int, _ mi: Int) -> Date {
  var c = DateComponents(); c.year = y; c.month = mo; c.day = d; c.hour = h; c.minute = mi
  return chicago.date(from: c)!
}
let fixturePath = CommandLine.arguments[1]
let outDir = CommandLine.arguments[2]
let json = try! String(contentsOfFile: fixturePath, encoding: .utf8)
let read = SnapshotRead.decode(json)

func display(_ read: SnapshotRead, _ now: Date) -> WidgetDisplay {
  Display.make(NextClass.content(for: read, at: now, calendar: chicago), at: now, calendar: chicago)
}

@MainActor func save<V: View>(_ name: String, _ view: V, size: CGSize) {
  let renderer = ImageRenderer(content: view.frame(width: size.width, height: size.height))
  renderer.scale = 3
  guard let image = renderer.nsImage, let tiff = image.tiffRepresentation,
        let rep = NSBitmapImageRep(data: tiff), let png = rep.representation(using: .png, properties: [:]) else {
    print("failed", name); return
  }
  try! png.write(to: URL(fileURLWithPath: "\(outDir)/\(name).png"))
}

@MainActor func home<V: View>(_ content: V, _ palette: Palette, _ size: CGSize) -> some View {
  content.padding(16).frame(width: size.width, height: size.height)
    .background(palette.background)
    .clipShape(RoundedRectangle(cornerRadius: 22, style: .continuous))
}

let small = CGSize(width: 158, height: 158)
let medium = CGSize(width: 338, height: 158)
let rect = CGSize(width: 160, height: 72)

let states: [(String, WidgetDisplay)] = [
  ("1-next-today", display(read, at(2026, 11, 2, 7, 0))),
  ("2-in-class", display(read, at(2026, 11, 2, 10, 40))),
  ("3-last-class", display(read, at(2026, 11, 2, 14, 30))),
  ("4-tomorrow", display(read, at(2026, 11, 2, 18, 0))),
  ("5-weekend", display(read, at(2026, 11, 7, 12, 0))),
  ("6-signed-out", display(.none, at(2026, 11, 2, 7, 0))),
  ("7-term-over", display(read, at(2027, 1, 5, 12, 0))),
]

@MainActor func sheet(_ palette: Palette, _ scheme: ColorScheme) -> some View {
  VStack(alignment: .leading, spacing: 18) {
    ForEach(Array(states.enumerated()), id: \.offset) { _, state in
      HStack(alignment: .center, spacing: 18) {
        home(SmallClassView(display: state.1, palette: palette), palette, small)
        home(MediumClassView(display: state.1, palette: palette), palette, medium)
        VStack(alignment: .leading, spacing: 10) {
          LockRectangleView(display: state.1).frame(width: rect.width, height: rect.height)
            .padding(6).background(Color.white.opacity(0.14)).clipShape(RoundedRectangle(cornerRadius: 10))
          LockInlineView(display: state.1).font(.system(size: 13, weight: .medium))
        }
        .foregroundStyle(.white).frame(width: 190, alignment: .leading)
      }
    }
  }
  .padding(24)
  .background(scheme == .dark ? Color(white: 0.08) : Color(white: 0.45))
  .environment(\.colorScheme, scheme)
}

MainActor.assumeIsolated {
  save("sheet-light", sheet(.light, .light), size: CGSize(width: 800, height: 7 * 176 + 48))
  save("sheet-dark", sheet(.dark, .dark), size: CGSize(width: 800, height: 7 * 176 + 48))
}
print("rendered")
