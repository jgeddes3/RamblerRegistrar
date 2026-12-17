import Foundation

// WidgetDisplay — the words on the widget's face.
//
// Kept out of the SwiftUI views so they can be tested: the views only lay
// these strings out. Times are built by hand ("10:25 AM"), the same way the
// app does it (seat-age.js), so the two read alike and tests don't depend on
// the locale of the machine running them.

/// One line in the medium widget's list.
struct ClassRow: Equatable {
  let time: String
  let code: String
  let place: String
  let colorHex: String?
}

/// A class, as shown.
struct ClassDisplay: Equatable {
  /// "NOW", "NEXT CLASS", "TOMORROW", "WEDNESDAY", "AUG 24".
  let eyebrow: String
  let code: String
  let title: String
  /// "10:25 AM", or "Until 11:15 AM" for a class in progress.
  let headlineTime: String
  /// The time with its day when that isn't today, for the Lock Screen's one
  /// line: "10:25 AM", "Tomorrow, 9:00 AM", "Monday, 10:25 AM", "Until 11:15 AM".
  let when: String
  /// "10:25 to 11:15 AM".
  let range: String
  let place: String
  /// "Leave by 9:40 AM", when the app could time it.
  let leaveLine: String?
  /// "Next: PHIL 130 at 2:00 PM", under a class in progress.
  let footnote: String?
  /// Getting to the next class from the one before it: "8 min walk",
  /// "Same building", "Tight: 12 min walk", "Other campus".
  let walkLine: String?
  /// The gap is shorter than the trip: draw walkLine as a warning.
  let walkWarning: Bool
  /// The SF Symbol beside walkLine: walking, the shuttle, or a warning.
  let walkSymbol: String
  /// What is next, without the "Next:" label, for the small widget when a
  /// walk line sits under it and the full footnote won't fit: "PHIL 130 at
  /// 2:00 PM". Only for a next class today.
  let nextShort: String?
  let colorHex: String?
  /// The classes after this one on the same day.
  let rows: [ClassRow]
  /// One short line for the Lock Screen: "COMP 271 at 10:25 AM".
  let inline: String
  /// The weekday this class is on (1 = Sunday ... 7 = Saturday): a tap opens
  /// that day's map in the app (Core/WidgetLink).
  let weekday: Int
}

enum WidgetDisplay: Equatable {
  /// Nothing to count down to: say why.
  case message(title: String, detail: String)
  case classInfo(ClassDisplay)
}

enum Display {
  static let appName = "Rambler Registrar"
  private static let weekdays = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
  private static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

  // MARK: times

  private static func parts(_ date: Date, _ calendar: Calendar) -> (hour: Int, minute: Int) {
    let c = calendar.dateComponents([.hour, .minute], from: date)
    return (c.hour ?? 0, c.minute ?? 0)
  }

  private static func clock(_ hour: Int, _ minute: Int) -> String {
    let h12 = hour % 12 == 0 ? 12 : hour % 12
    let mm = minute < 10 ? "0\(minute)" : "\(minute)"
    return "\(h12):\(mm)"
  }

  private static func period(_ hour: Int) -> String { hour >= 12 ? "PM" : "AM" }

  /// "10:25 AM"
  static func time(_ date: Date, calendar: Calendar) -> String {
    let p = parts(date, calendar)
    return "\(clock(p.hour, p.minute)) \(period(p.hour))"
  }

  /// "10:25 to 11:15 AM", or "11:30 AM to 12:45 PM" across noon. ("to", not
  /// a dash: the app's copy rule is no em or en dashes in what users read.)
  static func range(_ start: Date, _ end: Date, calendar: Calendar) -> String {
    let s = parts(start, calendar)
    let e = parts(end, calendar)
    if period(s.hour) == period(e.hour) {
      return "\(clock(s.hour, s.minute)) to \(clock(e.hour, e.minute)) \(period(e.hour))"
    }
    return "\(time(start, calendar: calendar)) to \(time(end, calendar: calendar))"
  }

  // MARK: days

  /// How many calendar days from `now` to `date` (0 = today).
  static func daysAway(_ date: Date, from now: Date, calendar: Calendar) -> Int {
    let a = calendar.startOfDay(for: now)
    let b = calendar.startOfDay(for: date)
    return calendar.dateComponents([.day], from: a, to: b).day ?? 0
  }

  /// "Today", "Tomorrow", "Wednesday" (within a week), "Aug 24" (further).
  static func dayName(_ date: Date, from now: Date, calendar: Calendar) -> String {
    let away = daysAway(date, from: now, calendar: calendar)
    if away <= 0 { return "Today" }
    if away == 1 { return "Tomorrow" }
    if away < 7 { return weekdays[(calendar.component(.weekday, from: date) - 1 + 7) % 7] }
    let c = calendar.dateComponents([.month, .day], from: date)
    return "\(months[((c.month ?? 1) - 1 + 12) % 12]) \(c.day ?? 1)"
  }

  // MARK: content -> words

  static func make(_ content: WidgetContent, at now: Date, calendar: Calendar) -> WidgetDisplay {
    switch content {
    case .signedOut:
      return .message(title: appName, detail: "Open the app and sign in to see your next class.")
    case .needsApp:
      return .message(title: appName, detail: "Open the app to refresh your schedule.")
    case .noTerm:
      return .message(title: "No classes", detail: "No term is in session.")
    case .noClasses(let termLabel):
      return .message(title: "No classes yet", detail: "Add classes to your \(termLabel) schedule in the app.")
    case .termOver(let termLabel):
      return .message(title: "No more classes", detail: "\(termLabel) has ended.")
    case .schedule(let schedule):
      return .classInfo(classDisplay(schedule, at: now, calendar: calendar))
    }
  }

  private static func row(_ o: ClassOccurrence, calendar: Calendar) -> ClassRow {
    ClassRow(time: time(o.start, calendar: calendar), code: o.block.code, place: o.block.place, colorHex: o.block.color)
  }

  /// "at 2:00 PM" today, "tomorrow at 9:00 AM", "Wednesday at 9:00 AM".
  private static func whenPhrase(_ o: ClassOccurrence, at now: Date, calendar: Calendar) -> String {
    let t = time(o.start, calendar: calendar)
    let away = daysAway(o.start, from: now, calendar: calendar)
    if away <= 0 { return "at \(t)" }
    if away == 1 { return "tomorrow at \(t)" }
    return "\(dayName(o.start, from: now, calendar: calendar)) at \(t)"
  }

  /// The words for a transfer, short enough for the small widget's one line
  /// (about twenty characters). The full picture is a tap away on the day
  /// map. `fromHere`: the reader is sitting in the class being left, so the
  /// line is about the class after it.
  static func walkText(
    _ walk: ScheduleSnapshot.Walk, fromHere: Bool
  ) -> (line: String, warning: Bool, symbol: String) {
    if walk.mode == "shuttle" {
      // The other campus is an hour away by shuttle: a warning when the gap
      // is shorter than that, a heads-up when it isn't.
      let warning = walk.status == "impossible"
      return (fromHere ? "Next: other campus" : "Other campus", warning,
              warning ? "exclamationmark.triangle.fill" : "bus")
    }
    if walk.status == "tight" {
      return ("Tight: \(walk.min) min walk", true, "exclamationmark.triangle.fill")
    }
    if walk.min <= 0 { return ("Same building", false, "figure.walk") }
    return (fromHere ? "\(walk.min) min walk from here" : "\(walk.min) min walk", false, "figure.walk")
  }

  private static func classDisplay(_ s: ScheduleNow, at now: Date, calendar: Calendar) -> ClassDisplay {
    // A class in progress leads; what comes next is its footnote.
    if let current = s.current {
      var footnote: String?
      var rows: [ClassRow] = []
      var walk: (line: String, warning: Bool, symbol: String)?
      var nextShort: String?
      if let next = s.next {
        footnote = "Next: \(next.block.code) \(whenPhrase(next, at: now, calendar: calendar))"
        if calendar.isDate(next.start, inSameDayAs: now) {
          rows = ([next] + s.later).map { row($0, calendar: calendar) }
          // The trip from this class to the next one.
          if let info = next.block.walk { walk = walkText(info, fromHere: true) }
          nextShort = "\(next.block.code) at \(time(next.start, calendar: calendar))"
        }
      }
      let until = "Until \(time(current.end, calendar: calendar))"
      return ClassDisplay(
        eyebrow: "NOW",
        code: current.block.code,
        title: current.block.title,
        headlineTime: until,
        when: until,
        range: range(current.start, current.end, calendar: calendar),
        place: current.block.place,
        leaveLine: nil,
        footnote: footnote,
        walkLine: walk?.line,
        walkWarning: walk?.warning ?? false,
        walkSymbol: walk?.symbol ?? "figure.walk",
        nextShort: nextShort,
        colorHex: current.block.color,
        rows: rows,
        inline: "\(current.block.code) until \(time(current.end, calendar: calendar))",
        weekday: current.block.weekday)
    }

    // content(for:) only makes a schedule with a current or a next class.
    guard let next = s.next else {
      return ClassDisplay(
        eyebrow: "", code: "", title: "", headlineTime: "", when: "", range: "", place: "",
        leaveLine: nil, footnote: nil, walkLine: nil, walkWarning: false,
        walkSymbol: "figure.walk", nextShort: nil,
        colorHex: nil, rows: [], inline: "", weekday: 0)
    }
    let away = daysAway(next.start, from: now, calendar: calendar)
    let eyebrow = away <= 0 ? "NEXT CLASS" : dayName(next.start, from: now, calendar: calendar).uppercased()
    var leaveLine: String?
    if let leaveBy = next.leaveBy {
      leaveLine = "Leave by \(time(leaveBy, calendar: calendar))"
    }
    // Between two classes today: the trip from the last one. (A class on a
    // later day is that day's first, which has leave-by instead.)
    var walk: (line: String, warning: Bool, symbol: String)?
    if away <= 0, let info = next.block.walk { walk = walkText(info, fromHere: false) }
    let startText = time(next.start, calendar: calendar)
    let when = away <= 0 ? startText : "\(dayName(next.start, from: now, calendar: calendar)), \(startText)"
    return ClassDisplay(
      eyebrow: eyebrow,
      code: next.block.code,
      title: next.block.title,
      headlineTime: startText,
      when: when,
      range: range(next.start, next.end, calendar: calendar),
      place: next.block.place,
      leaveLine: leaveLine,
      footnote: nil,
      walkLine: walk?.line,
      walkWarning: walk?.warning ?? false,
      walkSymbol: walk?.symbol ?? "figure.walk",
      nextShort: nil,
      colorHex: next.block.color,
      rows: s.later.map { row($0, calendar: calendar) },
      inline: "\(next.block.code) \(whenPhrase(next, at: now, calendar: calendar))",
      weekday: next.block.weekday)
  }
}
