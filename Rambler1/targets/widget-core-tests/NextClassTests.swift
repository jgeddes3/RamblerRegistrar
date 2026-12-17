import XCTest
@testable import RamblerWidgetCore

// Monday Nov 2 2026 is an ordinary class day in the fixture's term.
final class NextClassTests: XCTestCase {
  // MARK: which class

  func testBeforeTheFirstClassOfTheDayItIsNextWithItsLeaveByTime() throws {
    let s = try XCTUnwrap(schedule(try fixture(), at(2026, 11, 2, 7, 0)))
    XCTAssertNil(s.current)
    XCTAssertEqual(s.next?.block.code, "COMP 271")
    XCTAssertEqual(s.next?.start, at(2026, 11, 2, 10, 25))
    XCTAssertEqual(s.next?.end, at(2026, 11, 2, 11, 15))
    XCTAssertEqual(s.next?.leaveBy, at(2026, 11, 2, 10, 15))
    XCTAssertEqual(s.later.map(\.block.code), ["PHIL 130"])
    XCTAssertEqual(s.termLabel, "Fall 2026")
  }

  func testDuringAClassItIsCurrentAndTheFollowingOneIsNext() throws {
    let s = try XCTUnwrap(schedule(try fixture(), at(2026, 11, 2, 10, 40)))
    XCTAssertEqual(s.current?.block.code, "COMP 271")
    XCTAssertEqual(s.next?.block.code, "PHIL 130")
    // Leave-by is about getting from home to the day's FIRST class only.
    XCTAssertNil(s.next?.leaveBy)
    XCTAssertTrue(s.later.isEmpty)
  }

  func testAClassStartsOnTheMinuteAndEndsOnTheMinute() throws {
    let snapshot = try fixture()
    XCTAssertNil(schedule(snapshot, at(2026, 11, 2, 10, 24))?.current)
    XCTAssertEqual(schedule(snapshot, at(2026, 11, 2, 10, 25))?.current?.block.code, "COMP 271")
    XCTAssertEqual(schedule(snapshot, at(2026, 11, 2, 11, 14))?.current?.block.code, "COMP 271")
    XCTAssertNil(schedule(snapshot, at(2026, 11, 2, 11, 15))?.current)
  }

  func testAfterTheLastClassTodayNextIsTomorrowsFirst() throws {
    let s = try XCTUnwrap(schedule(try fixture(), at(2026, 11, 2, 16, 0)))
    XCTAssertNil(s.current)
    XCTAssertEqual(s.next?.block.code, "MATH 162")
    XCTAssertEqual(s.next?.start, at(2026, 11, 3, 9, 0))
    XCTAssertEqual(s.next?.leaveBy, at(2026, 11, 3, 8, 48))
    XCTAssertTrue(s.later.isEmpty)
  }

  func testOverTheWeekendNextIsMonday() throws {
    let s = try XCTUnwrap(schedule(try fixture(), at(2026, 11, 7, 12, 0))) // Saturday
    XCTAssertEqual(s.next?.block.code, "COMP 271")
    XCTAssertEqual(s.next?.start, at(2026, 11, 9, 10, 25))
    XCTAssertEqual(s.later.map(\.block.code), ["PHIL 130"])
  }

  // MARK: the term's edges

  func testBeforeTheTermStartsNextIsItsFirstClass() throws {
    // Aug 1: the term starts Fri Aug 21, and Friday has COMP 271.
    let s = try XCTUnwrap(schedule(try fixture(), at(2026, 8, 1, 9, 0)))
    XCTAssertEqual(s.next?.start, at(2026, 8, 21, 10, 25))
  }

  func testTheLastWeekStillCountsAndThenTheTermIsOver() throws {
    let snapshot = try fixture()
    // Fri Dec 18 is the last class day before the term's end, Sun Dec 20.
    XCTAssertEqual(schedule(snapshot, at(2026, 12, 18, 9, 0))?.next?.start, at(2026, 12, 18, 10, 25))
    XCTAssertEqual(NextClass.content(for: snapshot, at: at(2026, 12, 18, 12, 0), calendar: chicago),
                   .termOver(termLabel: "Fall 2026"))
    XCTAssertEqual(NextClass.content(for: snapshot, at: at(2027, 1, 5, 12, 0), calendar: chicago),
                   .termOver(termLabel: "Fall 2026"))
  }

  // MARK: nothing to count down to

  func testEveryOtherStateIsNamed() throws {
    let now = at(2026, 11, 2, 7, 0)
    XCTAssertEqual(NextClass.content(for: .none, at: now, calendar: chicago), .signedOut)
    XCTAssertEqual(NextClass.content(for: .unreadable, at: now, calendar: chicago), .needsApp)

    let fall = ScheduleSnapshot.Term(code: "1266", label: "Fall 2026", start: "2026-08-21", end: "2026-12-20")
    let empty = ScheduleSnapshot(v: 1, generatedAt: nil, term: fall, blocks: [], leaveBy: [:])
    XCTAssertEqual(NextClass.content(for: empty, at: now, calendar: chicago), .noClasses(termLabel: "Fall 2026"))

    let summer = ScheduleSnapshot(v: 1, generatedAt: nil, term: nil, blocks: [], leaveBy: [:])
    XCTAssertEqual(NextClass.content(for: summer, at: now, calendar: chicago), .noTerm)
  }

  // MARK: clocks

  func testClassTimesAreWallClockAcrossTheDaylightSavingChange() throws {
    // Clocks go back on Sun Nov 1 2026. Asked on Saturday, Monday's class is
    // still at 10:25 by the clock, not 9:25 or 11:25.
    let s = try XCTUnwrap(schedule(try fixture(), at(2026, 10, 31, 20, 0)))
    XCTAssertEqual(s.next?.start, at(2026, 11, 2, 10, 25))
    let parts = chicago.dateComponents([.hour, .minute], from: try XCTUnwrap(s.next?.start))
    XCTAssertEqual(parts.hour, 10)
    XCTAssertEqual(parts.minute, 25)
  }

  func testALeaveByThatIsNotBeforeTheClassIsIgnored() {
    let fall = ScheduleSnapshot.Term(code: "1266", label: "Fall 2026", start: nil, end: nil)
    let block = ScheduleSnapshot.Block(weekday: 2, startMin: 625, endMin: 675, code: "COMP 271", title: "", place: "", color: nil)
    let odd = ScheduleSnapshot(v: 1, generatedAt: nil, term: fall, blocks: [block],
                               leaveBy: ["2": .init(min: 700, travelMin: 5, mode: "walk")])
    XCTAssertNil(schedule(odd, at(2026, 11, 2, 7, 0))?.next?.leaveBy)
  }

  func testATermWithNoDatesNeverEnds() {
    let open = ScheduleSnapshot.Term(code: "1266", label: "Fall 2026", start: nil, end: nil)
    let block = ScheduleSnapshot.Block(weekday: 2, startMin: 625, endMin: 675, code: "COMP 271", title: "", place: "", color: nil)
    let snapshot = ScheduleSnapshot(v: 1, generatedAt: nil, term: open, blocks: [block], leaveBy: [:])
    XCTAssertEqual(schedule(snapshot, at(2030, 3, 5, 12, 0))?.next?.block.code, "COMP 271")
  }

  // MARK: the timeline

  func testTheTimelineChangesAtEveryStartEndHeadsUpAndMidnight() throws {
    let now = at(2026, 11, 2, 7, 0)
    let dates = NextClass.timelineDates(for: .ok(try fixture()), from: now, calendar: chicago)
    XCTAssertEqual(dates.first, now)
    XCTAssertEqual(dates, dates.sorted())
    XCTAssertEqual(Set(dates).count, dates.count)
    // Monday in full, then into Tuesday.
    XCTAssertEqual(Array(dates.prefix(12)), [
      now,
      at(2026, 11, 2, 9, 45),                            // half an hour before leaving home (10:15)
      at(2026, 11, 2, 9, 55),                            // half an hour before COMP 271
      at(2026, 11, 2, 10, 25), at(2026, 11, 2, 11, 15),  // COMP 271
      at(2026, 11, 2, 13, 30),                           // half an hour before PHIL 130
      at(2026, 11, 2, 14, 0), at(2026, 11, 2, 15, 15),   // PHIL 130
      at(2026, 11, 3, 0, 0),                             // "Tomorrow" becomes "Today"
      at(2026, 11, 3, 8, 18),                            // half an hour before leaving home (8:48)
      at(2026, 11, 3, 8, 30),                            // half an hour before MATH 162
      at(2026, 11, 3, 9, 0),
    ])
    // A week of it: 6 classes x (heads-up, start, end), a leave-by heads-up
    // on each of 5 class days, 7 midnights, and now.
    XCTAssertEqual(dates.count, 1 + 18 + 5 + 7)
    XCTAssertLessThanOrEqual(try XCTUnwrap(dates.last), at(2026, 11, 9, 7, 0))
  }

  func testAClassUnderWayStillEndsOnTheTimeline() throws {
    let dates = NextClass.timelineDates(for: .ok(try fixture()), from: at(2026, 11, 2, 10, 40), calendar: chicago)
    XCTAssertEqual(dates[1], at(2026, 11, 2, 11, 15))
  }

  func testEveryTimelineMomentShowsWhatIsTrueThen() throws {
    // Walk the week: at each moment the face must match the schedule.
    let snapshot = try fixture()
    for date in NextClass.timelineDates(for: .ok(snapshot), from: at(2026, 11, 2, 7, 0), calendar: chicago) {
      guard let s = schedule(snapshot, date) else { return XCTFail("no schedule at \(date)") }
      if let current = s.current {
        XCTAssertTrue(current.start <= date && date < current.end)
      }
      if let next = s.next {
        XCTAssertGreaterThan(next.start, date)
      }
    }
  }

  func testNothingToCountDownToIsASingleEntry() {
    let now = at(2026, 11, 2, 7, 0)
    XCTAssertEqual(NextClass.timelineDates(for: .none, from: now, calendar: chicago), [now])
    XCTAssertEqual(NextClass.timelineDates(for: .unreadable, from: now, calendar: chicago), [now])
    let summer = ScheduleSnapshot(v: 1, generatedAt: nil, term: nil, blocks: [], leaveBy: [:])
    XCTAssertEqual(NextClass.timelineDates(for: .ok(summer), from: now, calendar: chicago), [now])
  }

  func testAPackedScheduleStaysUnderTheEntryCap() {
    let fall = ScheduleSnapshot.Term(code: "1266", label: "Fall 2026", start: nil, end: nil)
    var blocks: [ScheduleSnapshot.Block] = []
    for weekday in 1...7 {
      for slot in 0..<12 {
        blocks.append(.init(weekday: weekday, startMin: 480 + slot * 60, endMin: 530 + slot * 60,
                            code: "C\(slot)", title: "", place: "", color: nil))
      }
    }
    let packed = ScheduleSnapshot(v: 1, generatedAt: nil, term: fall, blocks: blocks, leaveBy: [:])
    let dates = NextClass.timelineDates(for: .ok(packed), from: at(2026, 11, 2, 7, 0), calendar: chicago)
    XCTAssertEqual(dates.count, NextClass.maxTimelineEntries)
  }

  // MARK: relevance (when a Smart Stack should bring the widget forward)

  private func relevance(_ snapshot: ScheduleSnapshot, _ now: Date) -> Float {
    NextClass.relevance(
      for: NextClass.content(for: snapshot, at: now, calendar: chicago), at: now, calendar: chicago)
  }

  func testItAsksForTheTopHalfAnHourBeforeLeavingHomeAndBeforeEachClass() throws {
    let snapshot = try fixture()
    // Monday: leave by 10:15 for COMP 271 at 10:25; PHIL 130 at 2:00.
    XCTAssertEqual(relevance(snapshot, at(2026, 11, 2, 7, 0)), 0.3)    // a class later today
    XCTAssertEqual(relevance(snapshot, at(2026, 11, 2, 9, 44)), 0.3)
    XCTAssertEqual(relevance(snapshot, at(2026, 11, 2, 9, 45)), 1.0)   // 30 min before leaving home
    XCTAssertEqual(relevance(snapshot, at(2026, 11, 2, 10, 20)), 1.0)  // should have left: still urgent
    XCTAssertEqual(relevance(snapshot, at(2026, 11, 2, 10, 40)), 0.4)  // in class, next one hours away
    XCTAssertEqual(relevance(snapshot, at(2026, 11, 2, 12, 0)), 0.3)   // between classes
    XCTAssertEqual(relevance(snapshot, at(2026, 11, 2, 13, 30)), 1.0)  // 30 min before PHIL 130
  }

  func testNothingMoreTodayOrNothingToShowAsksForNothing() throws {
    let snapshot = try fixture()
    XCTAssertEqual(relevance(snapshot, at(2026, 11, 2, 14, 30)), 0.4)  // in the last class of the day
    XCTAssertEqual(relevance(snapshot, at(2026, 11, 2, 18, 0)), 0)     // next is tomorrow
    XCTAssertEqual(relevance(snapshot, at(2026, 11, 7, 12, 0)), 0)     // weekend
    XCTAssertEqual(relevance(snapshot, at(2027, 1, 5, 12, 0)), 0)      // term over
    let now = at(2026, 11, 2, 9, 50)
    XCTAssertEqual(NextClass.relevance(for: .signedOut, at: now, calendar: chicago), 0)
    XCTAssertEqual(NextClass.relevance(for: .noTerm, at: now, calendar: chicago), 0)
  }

  func testATransferThatWillNotFitRaisesItWhileStillInClass() {
    let fall = ScheduleSnapshot.Term(code: "1266", label: "Fall 2026", start: nil, end: nil)
    func block(_ code: String, _ start: Int, _ end: Int, _ walk: ScheduleSnapshot.Walk?) -> ScheduleSnapshot.Block {
      .init(weekday: 2, startMin: start, endMin: end, code: code, title: "", place: "", color: nil, walk: walk)
    }
    let tight = ScheduleSnapshot.Walk(min: 12, gapMin: 10, mode: "walk", status: "tight")
    let fine = ScheduleSnapshot.Walk(min: 5, gapMin: 70, mode: "walk", status: "ok")
    // 9:00-9:50, then 11:00 (an hour's gap), in class at 9:10: nothing pressing.
    let easy = ScheduleSnapshot(v: 1, generatedAt: nil, term: fall,
                                blocks: [block("A 1", 540, 590, nil), block("B 2", 660, 710, fine)], leaveBy: [:])
    XCTAssertEqual(relevance(easy, at(2026, 11, 2, 9, 10)), 0.4)
    // The same class, but the next one is 10 minutes after it and 12 minutes away.
    let squeezed = ScheduleSnapshot(v: 1, generatedAt: nil, term: fall,
                                    blocks: [block("A 1", 540, 590, nil), block("B 2", 600, 650, tight)], leaveBy: [:])
    XCTAssertEqual(relevance(squeezed, at(2026, 11, 2, 9, 10)), 0.8)
    XCTAssertEqual(relevance(squeezed, at(2026, 11, 2, 9, 35)), 1.0)   // within half an hour of it
  }

  func testEveryEntryOnTheTimelineHasAScoreBetweenNoneAndFull() throws {
    let snapshot = try fixture()
    var sawFull = false
    for date in NextClass.timelineDates(for: .ok(snapshot), from: at(2026, 11, 2, 7, 0), calendar: chicago) {
      let score = relevance(snapshot, date)
      XCTAssertTrue((0...1).contains(score))
      if score == 1.0 { sawFull = true }
    }
    // The heads-up entries exist so that the score can rise before a class.
    XCTAssertTrue(sawFull)
  }
}
