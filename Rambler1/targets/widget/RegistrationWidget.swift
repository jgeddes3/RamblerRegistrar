import SwiftUI
import WidgetKit

// The Registration widget: a countdown to the student's registration window
// and the classes to sign up for, in the order to try them.
//
// Like the Next Class widget it only reads what the app left in shared
// storage (Rambler1/registration-plan.js builds it). Seat counts are not on
// it: the app reads those once a day, and a number that old would mislead
// on the one morning it matters.

struct RegistrationEntry: TimelineEntry {
  let date: Date
  let display: RegistrationWidgetDisplay
}

struct RegistrationProvider: TimelineProvider {
  /// What the widget gallery and the loading state show: an example, never
  /// the user's own time or classes.
  static let sample = RegistrationEntry(
    date: Date(),
    display: .info(RegistrationDisplay(
      eyebrow: "REGISTRATION", term: "Fall 2027", headline: "In 12 days", liveClockTarget: nil,
      when: "Wed, Apr 14 at 10:00 AM", whenShort: "Wed 10:00 AM", isEstimate: false,
      summary: "4 classes, 1 may be full", summaryWarns: true, estimateNote: nil,
      rows: [
        RegistrationRow(classNumber: "4821", label: "COMP 271 · 002", risk: "full"),
        RegistrationRow(classNumber: "2718", label: "MATH 162 · 001", risk: nil),
        RegistrationRow(classNumber: "3301", label: "PHIL 130 · 004", risk: nil),
        RegistrationRow(classNumber: "3120", label: "UCWR 110 · 012", risk: nil),
      ],
      inline: "Registration in 12 days")))

  private static func read() -> RegistrationRead {
    let defaults = UserDefaults(suiteName: WidgetConstants.appGroup)
    return RegistrationRead.decode(defaults?.string(forKey: WidgetConstants.registrationKey))
  }

  private static func entry(_ read: RegistrationRead, at date: Date, calendar: Calendar) -> RegistrationEntry {
    let content = RegistrationCountdown.content(for: read, at: date, calendar: calendar)
    return RegistrationEntry(date: date, display: RegistrationWords.make(content, at: date, calendar: calendar))
  }

  func placeholder(in context: Context) -> RegistrationEntry { Self.sample }

  func getSnapshot(in context: Context, completion: @escaping (RegistrationEntry) -> Void) {
    completion(context.isPreview ? Self.sample : Self.entry(Self.read(), at: Date(), calendar: .current))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<RegistrationEntry>) -> Void) {
    let read = Self.read()
    let calendar = Calendar.current
    let dates = RegistrationCountdown.timelineDates(for: read, from: Date(), calendar: calendar)
    let entries = dates.map { Self.entry(read, at: $0, calendar: calendar) }
    // With a time to count down to, ask again when these entries run out
    // (a month of day counts, or the end of the open week). With none,
    // nothing changes until the app writes a snapshot, and it reloads the
    // widget when it does.
    if dates.count > 1, let last = dates.last {
      completion(Timeline(entries: entries, policy: .after(last)))
    } else {
      completion(Timeline(entries: entries, policy: .never))
    }
  }
}

struct RegistrationEntryView: View {
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var colorScheme
  let entry: RegistrationEntry

  var body: some View {
    let palette = Palette.of(colorScheme)
    Group {
      switch family {
      case .systemMedium:
        RegistrationMediumView(display: entry.display, palette: palette)
      case .accessoryRectangular:
        RegistrationLockView(display: entry.display)
      case .accessoryInline:
        RegistrationInlineView(display: entry.display)
      default:
        RegistrationSmallView(display: entry.display, palette: palette)
      }
    }
    .containerBackground(for: .widget) { palette.background }
    // A tap opens the Schedule tab, where the classes are.
    .widgetURL(WidgetLink.registration)
  }
}

struct RegistrationWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: WidgetConstants.registrationKind, provider: RegistrationProvider()) { entry in
      RegistrationEntryView(entry: entry)
    }
    .configurationDisplayName("Registration")
    .description("A countdown to your registration time, and the classes to sign up for.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
  }
}
