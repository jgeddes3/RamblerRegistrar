import Foundation

// NextClass — from a snapshot and a moment, what the widget should show.
//
// Classes repeat weekly, so "what is next" is a calculation, not a lookup:
// lay the week's blocks onto real dates inside the term, then find the one
// in progress and the one after. The same calculation gives the moments the
// answer changes, which is the widget's timeline.

/// One class meeting on one real day.
struct ClassOccurrence: Equatable {
  let block: ScheduleSnapshot.Block
  let start: Date
  let end: Date
  /// When to leave home, only for the first class of its day and only when
  /// the app could time it.
  let leaveBy: Date?
  let leave: ScheduleSnapshot.LeaveBy?
}

/// The schedule as it stands at one moment.
struct ScheduleNow: Equatable {
  let termLabel: String
  /// A class in progress.
  let current: ClassOccurrence?
  /// The next class to start, today or on a later day.
  let next: ClassOccurrence?
  /// Classes after `next` on the same day as `next`.
  let later: [ClassOccurrence]
}

/// Everything the widget can be asked to show.
enum WidgetContent: Equatable {
  /// No snapshot: nobody signed in, or the app hasn't run since install.
  case signedOut
  /// A snapshot this widget can't read: open the app to rewrite it.
  case needsApp
  /// No term in session.
  case noTerm
  /// Signed in, term in session, nothing on the schedule.
  case noClasses(termLabel: String)
  /// The term's last class has ended.
  case termOver(termLabel: String)
  case schedule(ScheduleNow)
}

enum NextClass {
  /// A week is the longest gap between two meetings of a weekly schedule, so
  /// looking eight days past the start always finds the next one.
  static let lookAheadDays = 8
  /// How far ahead the timeline is laid out before WidgetKit asks again.
  static let timelineDays = 7
  static let maxTimelineEntries = 120

  // MARK: dates

  /// "YYYY-MM-DD" -> the start of that day in `calendar`.
  static func day(_ text: String?, calendar: Calendar) -> Date? {
    guard let text = text else { return nil }
    let parts = text.split(separator: "-").compactMap { Int($0) }
    guard parts.count == 3 else { return nil }
    var components = DateComponents()
    components.year = parts[0]
    components.month = parts[1]
    components.day = parts[2]
    guard let date = calendar.date(from: components) else { return nil }
    return calendar.startOfDay(for: date)
  }

  /// `minutes` after midnight on `day`, by the clock: on a daylight-saving
  /// day this is still the wall-clock time, not midnight plus N minutes.
  static func time(_ minutes: Int, on day: Date, calendar: Calendar) -> Date? {
    if minutes == 24 * 60 {
      return calendar.date(byAdding: .day, value: 1, to: calendar.startOfDay(for: day))
    }
    return calendar.date(bySettingHour: minutes / 60, minute: minutes % 60, second: 0, of: day)
  }

  // MARK: occurrences

  /// Every class meeting on days from `from`'s day up to `days` days later,
  /// inside the term, in start order.
  static func occurrences(
    in snapshot: ScheduleSnapshot, from: Date, days: Int, calendar: Calendar
  ) -> [ClassOccurrence] {
    guard let term = snapshot.term, !snapshot.blocks.isEmpty else { return [] }
    let termStart = day(term.start, calendar: calendar)
    let termEnd = day(term.end, calendar: calendar)
    var firstDay = calendar.startOfDay(for: from)
    if let termStart = termStart, termStart > firstDay { firstDay = termStart }

    var out: [ClassOccurrence] = []
    for offset in 0..<max(days, 0) {
      guard let date = calendar.date(byAdding: .day, value: offset, to: firstDay) else { continue }
      if let termEnd = termEnd, date > termEnd { break }
      let weekday = calendar.component(.weekday, from: date)
      let todays = snapshot.blocks
        .filter { $0.weekday == weekday }
        .sorted { ($0.startMin, $0.endMin) < ($1.startMin, $1.endMin) }
      for (index, block) in todays.enumerated() {
        guard let start = time(block.startMin, on: date, calendar: calendar),
              let end = time(block.endMin, on: date, calendar: calendar)
        else { continue }
        var leaveBy: Date?
        var leave: ScheduleSnapshot.LeaveBy?
        if index == 0, let info = snapshot.leaveBy[String(weekday)], info.min >= 0, info.min < block.startMin {
          leaveBy = time(info.min, on: date, calendar: calendar)
          leave = leaveBy == nil ? nil : info
        }
        out.append(ClassOccurrence(block: block, start: start, end: end, leaveBy: leaveBy, leave: leave))
      }
    }
    return out.sorted { ($0.start, $0.end) < ($1.start, $1.end) }
  }

  // MARK: content

  static func content(for read: SnapshotRead, at now: Date, calendar: Calendar) -> WidgetContent {
    switch read {
    case .none: return .signedOut
    case .unreadable: return .needsApp
    case .ok(let snapshot): return content(for: snapshot, at: now, calendar: calendar)
    }
  }

  static func content(for snapshot: ScheduleSnapshot, at now: Date, calendar: Calendar) -> WidgetContent {
    guard let term = snapshot.term else { return .noTerm }
    if snapshot.blocks.isEmpty { return .noClasses(termLabel: term.label) }

    let all = occurrences(in: snapshot, from: now, days: lookAheadDays, calendar: calendar)
    let current = all.first { $0.start <= now && now < $0.end }
    let next = all.first { $0.start > now }
    if current == nil && next == nil { return .termOver(termLabel: term.label) }

    var later: [ClassOccurrence] = []
    if let next = next {
      later = all.filter { $0.start > next.start && calendar.isDate($0.start, inSameDayAs: next.start) }
    }
    return .schedule(ScheduleNow(termLabel: term.label, current: current, next: next, later: later))
  }

  // MARK: timeline

  /// The moments the widget's face changes, starting with `now`: every class
  /// start and end, and every midnight ("Tomorrow" becomes "Today"), for the
  /// next `timelineDays` days. With no classes to count down to there is
  /// nothing to change, so the answer is just `now`.
  static func timelineDates(for read: SnapshotRead, from now: Date, calendar: Calendar) -> [Date] {
    guard case .ok(let snapshot) = read, snapshot.term != nil, !snapshot.blocks.isEmpty else { return [now] }
    guard let horizon = calendar.date(byAdding: .day, value: timelineDays, to: now) else { return [now] }

    var moments = Set<Date>()
    // From today, not from the term's first day: a class under way started
    // before `now`, and its end is a moment that matters.
    for occurrence in occurrences(in: snapshot, from: now, days: timelineDays + 1, calendar: calendar) {
      moments.insert(occurrence.start)
      moments.insert(occurrence.end)
    }
    let today = calendar.startOfDay(for: now)
    for offset in 1...timelineDays {
      if let midnight = calendar.date(byAdding: .day, value: offset, to: today) { moments.insert(midnight) }
    }
    let upcoming = moments.filter { $0 > now && $0 <= horizon }.sorted()
    return Array(([now] + upcoming).prefix(maxTimelineEntries))
  }
}
