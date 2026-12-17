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

// A day with transfers the fixture doesn't have: a walk that fits, one that
// doesn't, and a class on the other campus.
func transferDay() -> SnapshotRead {
  let fall = ScheduleSnapshot.Term(code: "1266", label: "Fall 2026", start: "2026-08-21", end: "2026-12-20")
  func block(_ code: String, _ place: String, _ start: Int, _ end: Int, _ walk: ScheduleSnapshot.Walk?) -> ScheduleSnapshot.Block {
    .init(weekday: 2, startMin: start, endMin: end, code: code, title: "", place: place, color: nil, walk: walk)
  }
  return .ok(ScheduleSnapshot(v: 1, generatedAt: nil, term: fall, blocks: [
    block("COMP 271", "Cuneo Hall 109", 540, 590, nil),
    block("MATH 162", "Dumbach Hall 227", 620, 670,
          .init(min: 8, gapMin: 30, mode: "walk", status: "ok")),
    block("THEO 100", "Mundelein Center 204", 680, 730,
          .init(min: 12, gapMin: 10, mode: "walk", status: "tight")),
    block("BLAW 201", "Corboy Law Center 301", 760, 810,
          .init(min: 60, gapMin: 30, mode: "shuttle", status: "impossible")),
  ], leaveBy: [:]))
}
let transfers = transferDay()

let states: [(String, WidgetDisplay)] = [
  ("w1-between-classes", display(transfers, at(2026, 11, 2, 10, 0))),
  ("w2-in-class-then-walk", display(transfers, at(2026, 11, 2, 9, 20))),
  ("w3-in-class-then-tight", display(transfers, at(2026, 11, 2, 10, 40))),
  ("w4-other-campus", display(transfers, at(2026, 11, 2, 12, 15))),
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

// ---- the registration widget ---------------------------------------------------
let registrationPath = CommandLine.arguments.count > 3 ? CommandLine.arguments[3] : ""
let registrationRead = RegistrationRead.decode(try? String(contentsOfFile: registrationPath, encoding: .utf8))
func estimated(_ read: RegistrationRead) -> RegistrationRead {
  guard case .ok(let s) = read else { return read }
  return .ok(RegistrationSnapshot(
    v: s.v, generatedAt: s.generatedAt, term: s.term, opensAt: s.opensAt, source: "estimate",
    classes: Array(s.classes.prefix(2))))
}
func opening(_ read: RegistrationRead, in seconds: TimeInterval) -> RegistrationRead {
  guard case .ok(let s) = read else { return read }
  let formatter = ISO8601DateFormatter()
  return .ok(RegistrationSnapshot(
    v: s.v, generatedAt: s.generatedAt, term: s.term,
    opensAt: formatter.string(from: Date().addingTimeInterval(seconds)), source: s.source, classes: s.classes))
}
func registrationDisplay(_ read: RegistrationRead, _ now: Date) -> RegistrationWidgetDisplay {
  RegistrationWords.make(RegistrationCountdown.content(for: read, at: now, calendar: chicago), at: now, calendar: chicago)
}
let registrationStates: [(String, RegistrationWidgetDisplay)] = [
  ("r1-weeks-out", registrationDisplay(registrationRead, at(2027, 4, 2, 9, 0))),
  ("r2-estimate", registrationDisplay(estimated(registrationRead), at(2027, 4, 9, 9, 0))),
  // The live clock is drawn by the system from the real time, so this one
  // opens 14 hours from whenever the preview is run.
  ("r3-last-day-clock", registrationDisplay(opening(registrationRead, in: 14 * 3600), Date())),
  ("r4-open", registrationDisplay(registrationRead, at(2027, 4, 14, 10, 5))),
  ("r5-over", registrationDisplay(registrationRead, at(2027, 5, 1, 9, 0))),
  ("r6-signed-out", registrationDisplay(.none, at(2027, 4, 2, 9, 0))),
]

@MainActor func registrationSheet(_ palette: Palette, _ scheme: ColorScheme) -> some View {
  VStack(alignment: .leading, spacing: 18) {
    ForEach(Array(registrationStates.enumerated()), id: \.offset) { _, state in
      HStack(alignment: .center, spacing: 18) {
        home(RegistrationSmallView(display: state.1, palette: palette), palette, small)
        home(RegistrationMediumView(display: state.1, palette: palette), palette, medium)
        VStack(alignment: .leading, spacing: 10) {
          RegistrationLockView(display: state.1).frame(width: rect.width, height: rect.height)
            .padding(6).background(Color.white.opacity(0.14)).clipShape(RoundedRectangle(cornerRadius: 10))
          RegistrationInlineView(display: state.1).font(.system(size: 13, weight: .medium))
        }
        .foregroundStyle(.white).frame(width: 190, alignment: .leading)
      }
    }
  }
  .padding(24)
  .background(scheme == .dark ? Color(white: 0.08) : Color(white: 0.45))
  .environment(\.colorScheme, scheme)
}

// ---- the registration countdown's Lock Screen banner (the Live Activity) -------
@MainActor func bannerSheet() -> some View {
  let rows = [
    RegistrationRow(classNumber: "4821", label: "COMP 271 · 002", risk: nil),
    RegistrationRow(classNumber: "4822", label: "COMP 271 · 02L", risk: nil),
    RegistrationRow(classNumber: "2718", label: "MATH 162 · 001", risk: nil),
    RegistrationRow(classNumber: "3301", label: "PHIL 130 · 004", risk: nil),
  ]
  let soon = Date().addingTimeInterval(1 * 3600 + 42 * 60)
  func banner(open: Bool, estimate: Bool, rows: [RegistrationRow]) -> some View {
    RegistrationBanner(
      termLabel: "Fall 2027", opensAt: soon, isEstimate: estimate, rows: rows, isOpen: open,
      palette: .light, opensAtText: "10:00 AM")
      .frame(width: 370)
      .background(Palette.light.background)
      .clipShape(RoundedRectangle(cornerRadius: 24, style: .continuous))
  }
  return VStack(alignment: .leading, spacing: 18) {
    banner(open: false, estimate: false, rows: rows)
    banner(open: false, estimate: true, rows: Array(rows.prefix(2)))
    banner(open: true, estimate: false, rows: rows)
    banner(open: false, estimate: false, rows: [])
  }
  .padding(24)
  .background(Color(white: 0.2))
}

MainActor.assumeIsolated {
  save("countdown-banner", bannerSheet(), size: CGSize(width: 418, height: 560))
  save("sheet-light", sheet(.light, .light), size: CGSize(width: 800, height: CGFloat(states.count) * 176 + 48))
  save("sheet-dark", sheet(.dark, .dark), size: CGSize(width: 800, height: CGFloat(states.count) * 176 + 48))
  let height = CGFloat(registrationStates.count) * 176 + 48
  save("registration-light", registrationSheet(.light, .light), size: CGSize(width: 800, height: height))
  save("registration-dark", registrationSheet(.dark, .dark), size: CGSize(width: 800, height: height))
}
print("rendered")
