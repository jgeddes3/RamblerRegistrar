import SwiftUI
import WidgetKit

// The Next Class widget: what the app's snapshot says, at each moment the
// answer changes.
//
// Tapping it opens the app on the day map for the class shown (WidgetLink).
//
// In a Smart Stack it comes to the front by itself before each class: every
// entry tells iOS how much it matters at that moment (NextClass.relevance).
//
// It never talks to the network or to the app. Each time WidgetKit asks, it
// reads the snapshot once and lays out a week of entries (_shared/NextClass
// works out which class is current and next at each one). The app asks for
// a fresh timeline whenever it rewrites the snapshot.

struct NextClassEntry: TimelineEntry {
  let date: Date
  let display: WidgetDisplay
  /// 0...1, from _shared/NextClass.relevance: how much this entry deserves the
  /// top of a Smart Stack.
  var score: Float = 0

  /// What iOS reads. It holds until the next entry, which carries its own.
  var relevance: TimelineEntryRelevance? { TimelineEntryRelevance(score: score) }
}

struct NextClassProvider: TimelineProvider {
  /// What the widget gallery and the loading state show: an example, never
  /// the user's own schedule.
  static let sample = NextClassEntry(
    date: Date(),
    display: .classInfo(ClassDisplay(
      eyebrow: "NEXT CLASS", code: "COMP 271", title: "Data Structures",
      headlineTime: "10:25 AM", when: "10:25 AM", range: "10:25 to 11:15 AM",
      place: "Cuneo Hall 109", leaveLine: "Leave by 10:15 AM", footnote: nil,
      walkLine: nil, walkWarning: false, walkSymbol: "figure.walk", nextShort: nil, colorHex: nil,
      rows: [ClassRow(time: "2:00 PM", code: "PHIL 130", place: "Cuneo Hall", colorHex: nil)],
      inline: "COMP 271 at 10:25 AM", weekday: 2)))

  private static func entry(_ read: SnapshotRead, at date: Date, calendar: Calendar) -> NextClassEntry {
    let content = NextClass.content(for: read, at: date, calendar: calendar)
    return NextClassEntry(
      date: date,
      display: Display.make(content, at: date, calendar: calendar),
      score: NextClass.relevance(for: content, at: date, calendar: calendar))
  }

  func placeholder(in context: Context) -> NextClassEntry { Self.sample }

  func getSnapshot(in context: Context, completion: @escaping (NextClassEntry) -> Void) {
    if context.isPreview {
      completion(Self.sample)
    } else {
      completion(Self.entry(SnapshotStore.read(), at: Date(), calendar: .current))
    }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<NextClassEntry>) -> Void) {
    let read = SnapshotStore.read()
    let calendar = Calendar.current
    let dates = NextClass.timelineDates(for: read, from: Date(), calendar: calendar)
    let entries = dates.map { Self.entry(read, at: $0, calendar: calendar) }
    // With classes to count down to, ask again once this week of entries is
    // used up. With none (signed out, summer, term over) nothing changes
    // until the app writes a new snapshot, and it reloads the widget then.
    if dates.count > 1, let last = dates.last {
      completion(Timeline(entries: entries, policy: .after(last)))
    } else {
      completion(Timeline(entries: entries, policy: .never))
    }
  }
}

struct NextClassEntryView: View {
  @Environment(\.widgetFamily) private var family
  @Environment(\.colorScheme) private var colorScheme
  let entry: NextClassEntry

  var body: some View {
    let palette = Palette.of(colorScheme)
    Group {
      switch family {
      case .systemMedium:
        MediumClassView(display: entry.display, palette: palette)
      case .accessoryRectangular:
        LockRectangleView(display: entry.display)
      case .accessoryInline:
        LockInlineView(display: entry.display)
      default:
        SmallClassView(display: entry.display, palette: palette)
      }
    }
    .containerBackground(for: .widget) { palette.background }
    // A tap opens the map of the day this class is on. With no class to
    // point at (signed out, summer) there is no address: the app just opens.
    .widgetURL(WidgetLink.url(for: entry.display))
  }
}

struct NextClassWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: WidgetConstants.nextClassKind, provider: NextClassProvider()) { entry in
      NextClassEntryView(entry: entry)
    }
    .configurationDisplayName("Next Class")
    .description("Your next class, where it is, and when to leave.")
    .supportedFamilies([.systemSmall, .systemMedium, .accessoryRectangular, .accessoryInline])
  }
}
