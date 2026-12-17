import XCTest
@testable import RamblerWidgetCore

// The fixture: Fall 2027 registration, this student's own time Wed Apr 14
// 2027 at 10:00 AM Chicago, five classes with the riskiest first.
private func registrationJSON() throws -> String {
  let url = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent().deletingLastPathComponent().deletingLastPathComponent()
    .appendingPathComponent("__tests__/fixtures/registration-snapshot-v1.json")
  return try String(contentsOf: url, encoding: .utf8)
}

private func registration() throws -> RegistrationSnapshot {
  guard case .ok(let snapshot) = RegistrationRead.decode(try registrationJSON()) else {
    XCTFail("the registration fixture did not decode")
    throw CocoaError(.coderReadCorrupt)
  }
  return snapshot
}

private func shown(_ read: RegistrationRead, _ now: Date) -> RegistrationWidgetDisplay {
  RegistrationWords.make(RegistrationCountdown.content(for: read, at: now, calendar: chicago), at: now, calendar: chicago)
}

private func info(_ read: RegistrationRead, _ now: Date) -> RegistrationDisplay? {
  if case .info(let d) = shown(read, now) { return d }
  return nil
}

final class RegistrationTests: XCTestCase {
  // MARK: the document

  func testDecodesTheDocumentTheAppWrites() throws {
    let snapshot = try registration()
    XCTAssertEqual(snapshot.term, .init(code: "1276", label: "Fall 2027"))
    XCTAssertEqual(snapshot.opensDate, at(2027, 4, 14, 10, 0))
    XCTAssertFalse(snapshot.isEstimate)
    XCTAssertEqual(snapshot.classes.map(\.classNumber), ["4821", "4822", "2718", "3301", "3120"])
    XCTAssertEqual(snapshot.classes[0], .init(
      code: "COMP 271", title: "Data Structures", section: "002", classNumber: "4821", risk: "full"))
    XCTAssertNil(snapshot.classes[4].risk)
  }

  func testNothingStoredDamagedAndNewerDocuments() throws {
    XCTAssertEqual(RegistrationRead.decode(nil), RegistrationRead.none)
    XCTAssertEqual(RegistrationRead.decode(""), RegistrationRead.none)
    XCTAssertEqual(RegistrationRead.decode("not json"), .unreadable)
    XCTAssertEqual(RegistrationRead.decode("{}"), .unreadable)
    let newer = try registrationJSON().replacingOccurrences(of: "\"v\": 1", with: "\"v\": 2")
    XCTAssertEqual(RegistrationRead.decode(newer), .unreadable)
    // A time that is there but can't be read is damage, not "no time yet".
    let badTime = try registrationJSON().replacingOccurrences(of: "2027-04-14T15:00:00.000Z", with: "next week")
    XCTAssertEqual(RegistrationRead.decode(badTime), .unreadable)
  }

  func testATimeWithoutFractionalSecondsStillReads() throws {
    let plain = try registrationJSON().replacingOccurrences(of: "2027-04-14T15:00:00.000Z", with: "2027-04-14T15:00:00Z")
    guard case .ok(let snapshot) = RegistrationRead.decode(plain) else { return XCTFail("did not decode") }
    XCTAssertEqual(snapshot.opensDate, at(2027, 4, 14, 10, 0))
  }

  // MARK: which state

  func testBeforeOpenThenOpenForAWeekThenOver() throws {
    let read = RegistrationRead.ok(try registration())
    func content(_ now: Date) -> RegistrationContent {
      RegistrationCountdown.content(for: read, at: now, calendar: chicago)
    }
    if case .upcoming = content(at(2027, 4, 14, 9, 59)) {} else { XCTFail("should be upcoming a minute before") }
    if case .open = content(at(2027, 4, 14, 10, 0)) {} else { XCTFail("should be open on the minute") }
    if case .open = content(at(2027, 4, 21, 9, 59)) {} else { XCTFail("should still be open a week later") }
    XCTAssertEqual(content(at(2027, 4, 21, 10, 0)), .over(termLabel: "Fall 2027"))
  }

  func testEveryOtherStateIsNamed() {
    let now = at(2027, 3, 1, 9, 0)
    XCTAssertEqual(RegistrationCountdown.content(for: .none, at: now, calendar: chicago), .signedOut)
    XCTAssertEqual(RegistrationCountdown.content(for: .unreadable, at: now, calendar: chicago), .needsApp)
    let noTime = RegistrationSnapshot(
      v: 1, generatedAt: nil, term: .init(code: "1276", label: "Fall 2027"), opensAt: nil, source: nil, classes: [])
    XCTAssertEqual(RegistrationCountdown.content(for: .ok(noTime), at: now, calendar: chicago), .noTime)
  }

  // MARK: the words

  func testWeeksOutItCountsDaysAndSaysHowManyClassesMayBeFull() throws {
    let d = try XCTUnwrap(info(.ok(try registration()), at(2027, 4, 2, 9, 0)))
    XCTAssertEqual(d.eyebrow, "REGISTRATION")
    XCTAssertEqual(d.term, "Fall 2027")
    XCTAssertEqual(d.headline, "In 12 days")
    XCTAssertNil(d.liveClockTarget)
    XCTAssertEqual(d.when, "Wed, Apr 14 at 10:00 AM")
    XCTAssertEqual(d.whenShort, "Wed 10:00 AM")
    XCTAssertFalse(d.isEstimate)
    XCTAssertEqual(d.summary, "5 classes, 3 may be full")
    XCTAssertTrue(d.summaryWarns)
    XCTAssertNil(d.estimateNote) // the student's own time
    XCTAssertEqual(d.inline, "Registration in 12 days")
  }

  func testTheListGivesTheClassNumberAndMarksOnlyTheRiskyOnes() throws {
    let d = try XCTUnwrap(info(.ok(try registration()), at(2027, 4, 2, 9, 0)))
    XCTAssertEqual(d.rows, [
      RegistrationRow(classNumber: "4821", label: "COMP 271 · 002", risk: "full"),
      RegistrationRow(classNumber: "4822", label: "COMP 271 · 02L", risk: "full"),
      RegistrationRow(classNumber: "2718", label: "MATH 162 · 001", risk: "tight"),
      RegistrationRow(classNumber: "3301", label: "PHIL 130 · 004", risk: nil), // "open" needs no mark
      RegistrationRow(classNumber: "3120", label: "UCWR 110 · 012", risk: nil),
    ])
  }

  func testTheDayBeforeAndTheDayOf() throws {
    let read = RegistrationRead.ok(try registration())
    let tuesday = try XCTUnwrap(info(read, at(2027, 4, 13, 8, 0)))
    XCTAssertEqual(tuesday.headline, "Tomorrow")
    XCTAssertNil(tuesday.liveClockTarget) // 26 hours out: still a day count
    XCTAssertEqual(tuesday.inline, "Registration tomorrow, 10:00 AM")

    // Inside the last 24 hours the view runs a clock down to the opening.
    let evening = try XCTUnwrap(info(read, at(2027, 4, 13, 10, 0)))
    XCTAssertEqual(evening.liveClockTarget, at(2027, 4, 14, 10, 0))
    XCTAssertEqual(evening.headline, "Tomorrow")

    let morning = try XCTUnwrap(info(read, at(2027, 4, 14, 7, 30)))
    XCTAssertEqual(morning.headline, "Today")
    XCTAssertEqual(morning.liveClockTarget, at(2027, 4, 14, 10, 0))
    XCTAssertEqual(morning.inline, "Registration today, 10:00 AM")
  }

  func testOnceOpenItSaysSoAndKeepsTheList() throws {
    let d = try XCTUnwrap(info(.ok(try registration()), at(2027, 4, 14, 10, 5)))
    XCTAssertEqual(d.eyebrow, "REGISTRATION OPEN")
    XCTAssertEqual(d.headline, "Open now")
    XCTAssertNil(d.liveClockTarget)
    XCTAssertEqual(d.when, "Since Wed, Apr 14 at 10:00 AM")
    XCTAssertEqual(d.summary, "5 classes to register")
    XCTAssertFalse(d.summaryWarns) // the list says which; "may be full" is over once it is open
    XCTAssertEqual(d.rows.count, 5)
    XCTAssertEqual(d.inline, "Registration is open")
  }

  func testAnEstimateIsFlaggedAndCountsAreWordedForOneAndNone() throws {
    let term = RegistrationSnapshot.Term(code: "1276", label: "Fall 2027")
    let one = RegistrationSnapshot.Class(code: "COMP 271", title: "", section: "", classNumber: "", risk: nil)
    let estimate = RegistrationSnapshot(
      v: 1, generatedAt: nil, term: term, opensAt: "2027-04-14T15:00:00.000Z", source: "estimate", classes: [one])
    let d = try XCTUnwrap(info(.ok(estimate), at(2027, 4, 2, 9, 0)))
    XCTAssertTrue(d.isEstimate)
    XCTAssertEqual(d.estimateNote, "Estimate. Check LOCUS.")
    XCTAssertEqual(d.summary, "1 class")
    XCTAssertFalse(d.summaryWarns)
    // Only the course is planned: no class number, no section.
    XCTAssertEqual(d.rows, [RegistrationRow(classNumber: "", label: "COMP 271", risk: nil)])

    let none = RegistrationSnapshot(
      v: 1, generatedAt: nil, term: term, opensAt: "2027-04-14T15:00:00.000Z", source: "yours", classes: [])
    XCTAssertEqual(try XCTUnwrap(info(.ok(none), at(2027, 4, 2, 9, 0))).summary, "No classes planned yet")
  }

  func testEveryMessageSaysWhatToDo() throws {
    let now = at(2027, 3, 1, 9, 0)
    func detail(_ read: RegistrationRead, _ when: Date) -> String? {
      if case .message(_, let detail) = shown(read, when) { return detail }
      return nil
    }
    XCTAssertEqual(detail(.none, now), "Open the app and sign in to see when you register.")
    XCTAssertEqual(detail(.unreadable, now), "Open the app to refresh your registration time.")
    let noTime = RegistrationSnapshot(
      v: 1, generatedAt: nil, term: .init(code: "1276", label: "Fall 2027"), opensAt: nil, source: nil, classes: [])
    XCTAssertEqual(detail(.ok(noTime), now), "Add your class year or your registration time in Profile.")
    XCTAssertEqual(detail(.ok(try registration()), at(2027, 5, 1, 9, 0)),
                   "Fall 2027 registration week is over. Open the app for the next one.")
  }

  func testNoDashesInWhatTheWidgetSays() throws {
    // The app's copy rule: no em or en dashes in text people read.
    let read = RegistrationRead.ok(try registration())
    for now in [at(2027, 4, 2, 9, 0), at(2027, 4, 13, 20, 0), at(2027, 4, 14, 10, 5), at(2027, 5, 1, 9, 0)] {
      let text: String
      switch shown(read, now) {
      case .message(let title, let detail): text = title + detail
      case .info(let d): text = [d.eyebrow, d.term, d.headline, d.when, d.whenShort, d.summary, d.inline].joined()
      }
      XCTAssertFalse(text.contains("–") || text.contains("—"), text)
    }
  }

  // MARK: the timeline

  func testTheTimelineChangesAtMidnightsTheLiveClockTheOpeningAndTheEnd() throws {
    let now = at(2027, 4, 11, 15, 0) // Sunday afternoon, three days out
    let dates = RegistrationCountdown.timelineDates(for: .ok(try registration()), from: now, calendar: chicago)
    XCTAssertEqual(dates, [
      now,
      at(2027, 4, 12, 0, 0),   // "In 3 days" becomes "In 2 days"
      at(2027, 4, 13, 0, 0),   // "Tomorrow"
      at(2027, 4, 13, 10, 0),  // the live clock starts
      at(2027, 4, 14, 0, 0),   // "Today"
      at(2027, 4, 14, 10, 0),  // it opens
      at(2027, 4, 21, 10, 0),  // the open week ends
    ])
  }

  func testEveryTimelineMomentShowsWhatIsTrueThen() throws {
    let read = RegistrationRead.ok(try registration())
    let opens = at(2027, 4, 14, 10, 0)
    for date in RegistrationCountdown.timelineDates(for: read, from: at(2027, 4, 11, 15, 0), calendar: chicago) {
      switch RegistrationCountdown.content(for: read, at: date, calendar: chicago) {
      case .upcoming: XCTAssertLessThan(date, opens)
      case .open: XCTAssertGreaterThanOrEqual(date, opens)
      case .over: XCTAssertEqual(date, at(2027, 4, 21, 10, 0))
      default: XCTFail("unexpected state at \(date)")
      }
    }
  }

  func testMonthsOutTheTimelineStopsAfterAMonthOfDays() throws {
    let now = at(2026, 12, 17, 9, 0)
    let dates = RegistrationCountdown.timelineDates(for: .ok(try registration()), from: now, calendar: chicago)
    // now + 30 midnights, then the three fixed moments far ahead.
    XCTAssertEqual(dates.count, 1 + RegistrationCountdown.timelineDays + 3)
    XCTAssertEqual(dates[1], at(2026, 12, 18, 0, 0))
    XCTAssertEqual(dates, dates.sorted())
  }

  func testNothingToCountDownToIsASingleEntry() {
    let now = at(2027, 3, 1, 9, 0)
    XCTAssertEqual(RegistrationCountdown.timelineDates(for: .none, from: now, calendar: chicago), [now])
    let noTime = RegistrationSnapshot(
      v: 1, generatedAt: nil, term: .init(code: "1276", label: "Fall 2027"), opensAt: nil, source: nil, classes: [])
    XCTAssertEqual(RegistrationCountdown.timelineDates(for: .ok(noTime), from: now, calendar: chicago), [now])
  }
}
