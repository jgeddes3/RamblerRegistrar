import Foundation

// RegistrationCountdown — from the registration snapshot and a moment, what
// the registration widget shows, and when that changes.
//
// Far out it counts days. In the last day it hands the view the opening time
// so the view can run a live clock down to it. Once the window opens it says
// so and keeps the class list up for the week, which is when it is needed.

struct RegistrationInfo: Equatable {
  let termLabel: String
  let opensAt: Date
  let isEstimate: Bool
  let classes: [RegistrationSnapshot.Class]
}

enum RegistrationContent: Equatable {
  /// No snapshot: nobody signed in, or the app hasn't run since install.
  case signedOut
  /// A snapshot this widget can't read.
  case needsApp
  /// The app has no time to show: no class year, and none entered.
  case noTime
  /// The window has not opened yet.
  case upcoming(RegistrationInfo)
  /// It has opened, within the last `openDays` days.
  case open(RegistrationInfo)
  /// Registration week is behind us; the app will write the next one.
  case over(termLabel: String)
}

enum RegistrationCountdown {
  /// How long "Open now" stays up after the window opens.
  static let openDays = 7
  /// The last stretch, shown as a running clock instead of a day count.
  static let liveClockHours = 24
  /// Day-count entries laid out before WidgetKit is asked again.
  static let timelineDays = 30

  static func content(for read: RegistrationRead, at now: Date, calendar: Calendar) -> RegistrationContent {
    switch read {
    case .none: return .signedOut
    case .unreadable: return .needsApp
    case .ok(let snapshot):
      guard let opensAt = snapshot.opensDate else { return .noTime }
      let info = RegistrationInfo(
        termLabel: snapshot.term.label, opensAt: opensAt,
        isEstimate: snapshot.isEstimate, classes: snapshot.classes)
      if now < opensAt { return .upcoming(info) }
      if let end = calendar.date(byAdding: .day, value: openDays, to: opensAt), now < end { return .open(info) }
      return .over(termLabel: snapshot.term.label)
    }
  }

  /// The moments the widget's face changes, starting with `now`: each
  /// midnight (the day count), the start of the live clock, the opening,
  /// and the end of the open week.
  static func timelineDates(for read: RegistrationRead, from now: Date, calendar: Calendar) -> [Date] {
    guard case .ok(let snapshot) = read, let opensAt = snapshot.opensDate else { return [now] }
    var moments = Set<Date>()
    let today = calendar.startOfDay(for: now)
    for offset in 1...timelineDays {
      guard let midnight = calendar.date(byAdding: .day, value: offset, to: today) else { continue }
      if midnight >= opensAt { break }
      moments.insert(midnight)
    }
    if let live = calendar.date(byAdding: .hour, value: -liveClockHours, to: opensAt) { moments.insert(live) }
    moments.insert(opensAt)
    if let end = calendar.date(byAdding: .day, value: openDays, to: opensAt) { moments.insert(end) }
    return [now] + moments.filter { $0 > now }.sorted()
  }
}

// MARK: - the words

/// One class in the list.
struct RegistrationRow: Equatable {
  /// What to type into LOCUS, "" when no section is picked yet.
  let classNumber: String
  /// "COMP 271 · 002", or just "COMP 271".
  let label: String
  /// "full", "tight", or nil: only the ones worth a mark.
  let risk: String?
}

struct RegistrationDisplay: Equatable {
  /// "REGISTRATION" or "REGISTRATION OPEN".
  let eyebrow: String
  /// "Fall 2027".
  let term: String
  /// "In 12 days", "Tomorrow", "Today", "Open now".
  let headline: String
  /// In the last day before opening: the time to run a live clock down to.
  let liveClockTarget: Date?
  /// "Wed, Apr 14 at 10:00 AM"; "Since Wed, Apr 14 at 10:00 AM" once open.
  let when: String
  /// "Wed 10:00 AM", for the Lock Screen.
  let whenShort: String
  /// The time is the app's estimate, not one the student entered from LOCUS.
  let isEstimate: Bool
  /// "5 classes, 2 may be full", "5 classes to register", "No classes planned yet".
  let summary: String
  /// The summary reports classes that may be full: draw it as a warning.
  let summaryWarns: Bool
  /// Under an estimated time, where to find the real one.
  let estimateNote: String?
  let rows: [RegistrationRow]
  /// One short line for the Lock Screen: "Registration in 12 days".
  let inline: String
}

enum RegistrationWidgetDisplay: Equatable {
  case message(title: String, detail: String)
  case info(RegistrationDisplay)
}

enum RegistrationWords {
  private static let weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
  private static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

  private static func weekday(_ date: Date, _ calendar: Calendar) -> String {
    weekdays[(calendar.component(.weekday, from: date) - 1 + 7) % 7]
  }

  /// "Wed, Apr 14 at 10:00 AM", the way the app writes it in Profile.
  static func when(_ date: Date, calendar: Calendar) -> String {
    let c = calendar.dateComponents([.month, .day], from: date)
    let month = months[((c.month ?? 1) - 1 + 12) % 12]
    return "\(weekday(date, calendar)), \(month) \(c.day ?? 1) at \(Display.time(date, calendar: calendar))"
  }

  /// "Wed 10:00 AM"
  static func whenShort(_ date: Date, calendar: Calendar) -> String {
    "\(weekday(date, calendar)) \(Display.time(date, calendar: calendar))"
  }

  /// "Today", "Tomorrow", "In 12 days", by calendar day.
  static func daysUntil(_ date: Date, from now: Date, calendar: Calendar) -> String {
    let days = Display.daysAway(date, from: now, calendar: calendar)
    if days <= 0 { return "Today" }
    if days == 1 { return "Tomorrow" }
    return "In \(days) days"
  }

  static func row(_ c: RegistrationSnapshot.Class) -> RegistrationRow {
    let marked = (c.risk == "full" || c.risk == "tight") ? c.risk : nil
    return RegistrationRow(
      classNumber: c.classNumber,
      label: c.section.isEmpty ? c.code : "\(c.code) · \(c.section)",
      risk: marked)
  }

  private static func count(_ n: Int) -> String { n == 1 ? "1 class" : "\(n) classes" }

  /// Loyola calls its schedule tentative; the student's real time is in LOCUS.
  static let estimateNote = "Estimate. Check LOCUS."


  static func make(_ content: RegistrationContent, at now: Date, calendar: Calendar) -> RegistrationWidgetDisplay {
    switch content {
    case .signedOut:
      return .message(title: Display.appName, detail: "Open the app and sign in to see when you register.")
    case .needsApp:
      return .message(title: Display.appName, detail: "Open the app to refresh your registration time.")
    case .noTime:
      return .message(title: "Registration", detail: "Add your class year or your registration time in Profile.")
    case .over(let termLabel):
      return .message(
        title: "Registration",
        detail: "\(termLabel) registration week is over. Open the app for the next one.")

    case .upcoming(let info):
      let atRisk = info.classes.filter { $0.risk == "full" || $0.risk == "tight" }.count
      let summary: String
      if info.classes.isEmpty {
        summary = "No classes planned yet"
      } else if atRisk > 0 {
        summary = "\(count(info.classes.count)), \(atRisk) may be full"
      } else {
        summary = count(info.classes.count)
      }
      let headline = daysUntil(info.opensAt, from: now, calendar: calendar)
      let liveStart = calendar.date(byAdding: .hour, value: -RegistrationCountdown.liveClockHours, to: info.opensAt)
      let live = liveStart.map { now >= $0 } ?? false
      let short = whenShort(info.opensAt, calendar: calendar)
      let inline: String
      switch headline {
      case "Today": inline = "Registration today, \(Display.time(info.opensAt, calendar: calendar))"
      case "Tomorrow": inline = "Registration tomorrow, \(Display.time(info.opensAt, calendar: calendar))"
      default: inline = "Registration \(headline.lowercased())"
      }
      return .info(RegistrationDisplay(
        eyebrow: "REGISTRATION",
        term: info.termLabel,
        headline: headline,
        liveClockTarget: live ? info.opensAt : nil,
        when: when(info.opensAt, calendar: calendar),
        whenShort: short,
        isEstimate: info.isEstimate,
        summary: summary,
        summaryWarns: atRisk > 0,
        estimateNote: info.isEstimate ? estimateNote : nil,
        rows: info.classes.map(row),
        inline: inline))

    case .open(let info):
      return .info(RegistrationDisplay(
        eyebrow: "REGISTRATION OPEN",
        term: info.termLabel,
        headline: "Open now",
        liveClockTarget: nil,
        when: "Since \(when(info.opensAt, calendar: calendar))",
        whenShort: "Since \(whenShort(info.opensAt, calendar: calendar))",
        isEstimate: info.isEstimate,
        summary: info.classes.isEmpty ? "No classes planned yet" : "\(count(info.classes.count)) to register",
        summaryWarns: false,
        estimateNote: nil,
        rows: info.classes.map(row),
        inline: "Registration is open"))
    }
  }
}
