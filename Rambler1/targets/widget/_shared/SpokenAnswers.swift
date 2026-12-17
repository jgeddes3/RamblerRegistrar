import Foundation

// SpokenAnswers — what Siri says back.
//
// "What's my next class?" and "When do I leave?" are answered from the same
// snapshot and the same calculation the widget uses (NextClass), as plain
// sentences. They are kept here, apart from the App Intents that speak them
// (AppIntents.swift), so they can be tested on a Mac like the rest of this
// folder.
//
// Written to be heard: whole sentences, no abbreviations, and no dashes.
enum SpokenAnswers {
  // MARK: when there is no schedule to answer from

  private static func noSchedule(_ content: WidgetContent) -> String? {
    switch content {
    case .signedOut:
      return "Open \(Display.appName) and sign in first."
    case .needsApp:
      return "Open \(Display.appName) to refresh your schedule."
    case .noTerm:
      return "No term is in session."
    case .noClasses(let termLabel):
      return "There are no classes on your \(termLabel) schedule."
    case .termOver(let termLabel):
      return "\(termLabel) has ended. You have no more classes."
    case .schedule:
      return nil
    }
  }

  private static func place(_ occurrence: ClassOccurrence) -> String {
    occurrence.block.place.isEmpty ? "" : " in \(occurrence.block.place)"
  }

  // MARK: "What's my next class?"

  static func nextClass(_ read: SnapshotRead, at now: Date, calendar: Calendar) -> String {
    let content = NextClass.content(for: read, at: now, calendar: calendar)
    if let message = noSchedule(content) { return message }
    guard case .schedule(let schedule) = content else { return "" }

    if let current = schedule.current {
      let until = "You are in \(current.block.code) until \(Display.time(current.end, calendar: calendar))."
      guard let next = schedule.next else { return "\(until) That is your last class this term." }
      let when = Display.whenPhrase(next, at: now, calendar: calendar)
      if calendar.isDate(next.start, inSameDayAs: now) {
        return "\(until) Next is \(next.block.code) \(when)\(place(next))."
      }
      return "\(until) After that, your next class is \(next.block.code) \(when)."
    }

    guard let next = schedule.next else { return "You have no more classes this term." }
    let when = Display.whenPhrase(next, at: now, calendar: calendar)
    if calendar.isDate(next.start, inSameDayAs: now) {
      return "Your next class is \(next.block.code) \(when)\(place(next))."
    }
    return "No more classes today. Your next class is \(next.block.code) \(when)\(place(next))."
  }

  // MARK: "When do I leave?"

  private static func minutes(_ n: Int) -> String { n == 1 ? "1 minute" : "\(n) minutes" }

  /// "a 5 minute walk", "an 8 minute walk": the article is heard, so it has
  /// to agree with how the number is said (eight, eleven, eighteen, eighty).
  private static func walk(_ n: Int) -> String {
    let an = n == 8 || n == 11 || n == 18 || (80...89).contains(n)
    return "\(an ? "an" : "a") \(n) minute walk"
  }

  static func leaveTime(_ read: SnapshotRead, at now: Date, calendar: Calendar) -> String {
    let content = NextClass.content(for: read, at: now, calendar: calendar)
    if let message = noSchedule(content) { return message }
    guard case .schedule(let schedule) = content, let next = schedule.next else {
      return "You have no more classes to leave for."
    }
    let code = next.block.code
    let starts = Display.time(next.start, calendar: calendar)
    let today = calendar.isDate(next.start, inSameDayAs: now)

    // The first class of a day: leaving home.
    if let leaveBy = next.leaveBy, let leave = next.leave {
      let at = Display.time(leaveBy, calendar: calendar)
      let how = leave.mode == "walk"
        ? "It is about \(walk(leave.travelMin))."
        : "It takes about \(minutes(leave.travelMin)) by Red Line."
      if !today {
        let day = Display.dayName(next.start, from: now, calendar: calendar)
        return "\(day), leave by \(at) for \(code). \(how)"
      }
      if leaveBy > now { return "Leave by \(at) for \(code). \(how)" }
      return "You should have left at \(at). \(code) starts at \(starts)."
    }

    // Between classes today: the walk from the last one.
    if today, let walk = next.block.walk {
      if walk.mode == "shuttle" {
        return "\(code) is on the other campus. The shuttle takes about \(minutes(walk.min)), "
          + "and you have \(minutes(walk.gapMin))."
      }
      if walk.status == "tight" {
        return "It will be tight. \(code) is \(self.walk(walk.min)), and you have \(minutes(walk.gapMin))."
      }
      if walk.min <= 0 { return "\(code) is in the same building. It starts at \(starts)." }
      return "\(code) is \(self.walk(walk.min)) from your last class, and you have \(minutes(walk.gapMin))."
    }

    // No home address saved, or the building can't be placed.
    let when = Display.whenPhrase(next, at: now, calendar: calendar)
    return "\(code) starts \(when). Add your home address in \(Display.appName) to get a time to leave."
  }
}
