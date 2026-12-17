import XCTest
@testable import RamblerWidgetCore

// What Siri says back, from the fixture:
//   Mon/Wed/Fri  10:25-11:15  COMP 271  Cuneo Hall-Room 109   leave by 10:15 (5 min walk)
//   Tue/Thu       9:00-10:15  MATH 162  Dumbach Hall 227      leave by  8:48 (7 min walk)
//   Mon           2:00- 3:15  PHIL 130  Cuneo Hall            (same building as COMP 271)
final class SpokenAnswersTests: XCTestCase {
  private func next(_ now: Date) throws -> String {
    SpokenAnswers.nextClass(.ok(try fixture()), at: now, calendar: chicago)
  }

  private func leave(_ now: Date) throws -> String {
    SpokenAnswers.leaveTime(.ok(try fixture()), at: now, calendar: chicago)
  }

  // MARK: "What's my next class?"

  func testNextClassTodayWithItsRoom() throws {
    XCTAssertEqual(try next(at(2026, 11, 2, 7, 0)),
                   "Your next class is COMP 271 at 10:25 AM in Cuneo Hall-Room 109.")
  }

  func testInClassItSaysUntilWhenAndWhatFollows() throws {
    XCTAssertEqual(try next(at(2026, 11, 2, 10, 40)),
                   "You are in COMP 271 until 11:15 AM. Next is PHIL 130 at 2:00 PM in Cuneo Hall.")
    XCTAssertEqual(try next(at(2026, 11, 2, 14, 30)),
                   "You are in PHIL 130 until 3:15 PM. After that, your next class is MATH 162 tomorrow at 9:00 AM.")
  }

  func testAfterTheLastClassAndOverTheWeekend() throws {
    XCTAssertEqual(try next(at(2026, 11, 2, 18, 0)),
                   "No more classes today. Your next class is MATH 162 tomorrow at 9:00 AM in Dumbach Hall 227.")
    XCTAssertEqual(try next(at(2026, 11, 7, 12, 0)),
                   "No more classes today. Your next class is COMP 271 Monday at 10:25 AM in Cuneo Hall-Room 109.")
  }

  func testTheLastClassOfTheTerm() throws {
    // Fri Dec 18 is the last class day before the term's end.
    XCTAssertEqual(try next(at(2026, 12, 18, 10, 40)),
                   "You are in COMP 271 until 11:15 AM. That is your last class this term.")
    XCTAssertEqual(try next(at(2026, 12, 18, 12, 0)), "Fall 2026 has ended. You have no more classes.")
  }

  // MARK: "When do I leave?"

  func testLeaveTimeForTheFirstClassOfTheDay() throws {
    XCTAssertEqual(try leave(at(2026, 11, 2, 7, 0)), "Leave by 10:15 AM for COMP 271. It is about a 5 minute walk.")
    XCTAssertEqual(try leave(at(2026, 11, 2, 18, 0)),
                   "Tomorrow, leave by 8:48 AM for MATH 162. It is about a 7 minute walk.")
    XCTAssertEqual(try leave(at(2026, 11, 7, 12, 0)),
                   "Monday, leave by 10:15 AM for COMP 271. It is about a 5 minute walk.")
  }

  func testPastTheLeaveTimeItSaysSoPlainly() throws {
    XCTAssertEqual(try leave(at(2026, 11, 2, 10, 20)), "You should have left at 10:15 AM. COMP 271 starts at 10:25 AM.")
  }

  func testBetweenClassesItIsAboutTheWalkFromTheLastOne() throws {
    // PHIL 130 follows COMP 271 in the same building.
    XCTAssertEqual(try leave(at(2026, 11, 2, 12, 0)), "PHIL 130 is in the same building. It starts at 2:00 PM.")

    let fall = ScheduleSnapshot.Term(code: "1266", label: "Fall 2026", start: nil, end: nil)
    func day(_ walk: ScheduleSnapshot.Walk) -> SnapshotRead {
      .ok(ScheduleSnapshot(v: 1, generatedAt: nil, term: fall, blocks: [
        .init(weekday: 2, startMin: 540, endMin: 590, code: "A 1", title: "", place: "", color: nil),
        .init(weekday: 2, startMin: 620, endMin: 670, code: "B 2", title: "", place: "", color: nil, walk: walk),
      ], leaveBy: [:]))
    }
    let now = at(2026, 11, 2, 9, 55)
    XCTAssertEqual(
      SpokenAnswers.leaveTime(day(.init(min: 8, gapMin: 30, mode: "walk", status: "ok")), at: now, calendar: chicago),
      "B 2 is an 8 minute walk from your last class, and you have 30 minutes.")
    XCTAssertEqual(
      SpokenAnswers.leaveTime(day(.init(min: 12, gapMin: 10, mode: "walk", status: "tight")), at: now, calendar: chicago),
      "It will be tight. B 2 is a 12 minute walk, and you have 10 minutes.")
    XCTAssertEqual(
      SpokenAnswers.leaveTime(day(.init(min: 60, gapMin: 30, mode: "shuttle", status: "impossible")), at: now, calendar: chicago),
      "B 2 is on the other campus. The shuttle takes about 60 minutes, and you have 30 minutes.")
  }

  func testTheArticleAgreesWithHowTheNumberIsSaid() {
    let fall = ScheduleSnapshot.Term(code: "1266", label: "Fall 2026", start: nil, end: nil)
    func answer(_ travel: Int) -> String {
      let read = SnapshotRead.ok(ScheduleSnapshot(v: 1, generatedAt: nil, term: fall, blocks: [
        .init(weekday: 2, startMin: 625, endMin: 675, code: "COMP 271", title: "", place: "", color: nil),
      ], leaveBy: ["2": .init(min: 500, travelMin: travel, mode: "walk")]))
      return SpokenAnswers.leaveTime(read, at: at(2026, 11, 2, 7, 0), calendar: chicago)
    }
    XCTAssertTrue(answer(5).hasSuffix("It is about a 5 minute walk."))
    XCTAssertTrue(answer(8).hasSuffix("It is about an 8 minute walk."))
    XCTAssertTrue(answer(11).hasSuffix("It is about an 11 minute walk."))
    XCTAssertTrue(answer(18).hasSuffix("It is about an 18 minute walk."))
    XCTAssertTrue(answer(12).hasSuffix("It is about a 12 minute walk."))
  }

  func testTheRedLineIsNamedForAFarHome() {
    let fall = ScheduleSnapshot.Term(code: "1266", label: "Fall 2026", start: nil, end: nil)
    let read = SnapshotRead.ok(ScheduleSnapshot(v: 1, generatedAt: nil, term: fall, blocks: [
      .init(weekday: 2, startMin: 625, endMin: 675, code: "COMP 271", title: "", place: "", color: nil),
    ], leaveBy: ["2": .init(min: 578, travelMin: 42, mode: "transit")]))
    XCTAssertEqual(SpokenAnswers.leaveTime(read, at: at(2026, 11, 2, 7, 0), calendar: chicago),
                   "Leave by 9:38 AM for COMP 271. It takes about 42 minutes by Red Line.")
  }

  func testWithNoHomeAddressItSaysHowToGetALeaveTime() {
    let fall = ScheduleSnapshot.Term(code: "1266", label: "Fall 2026", start: nil, end: nil)
    let read = SnapshotRead.ok(ScheduleSnapshot(v: 1, generatedAt: nil, term: fall, blocks: [
      .init(weekday: 2, startMin: 625, endMin: 675, code: "COMP 271", title: "", place: "", color: nil),
    ], leaveBy: [:]))
    XCTAssertEqual(SpokenAnswers.leaveTime(read, at: at(2026, 11, 2, 7, 0), calendar: chicago),
                   "COMP 271 starts at 10:25 AM. Add your home address in Rambler Registrar to get a time to leave.")
  }

  func testNothingLeftToLeaveFor() throws {
    XCTAssertEqual(try leave(at(2026, 12, 18, 10, 40)), "You have no more classes to leave for.")
  }

  // MARK: no schedule to answer from

  func testBothQuestionsExplainWhenThereIsNothingToAnswerFrom() {
    let now = at(2026, 11, 2, 7, 0)
    let summer = SnapshotRead.ok(ScheduleSnapshot(v: 1, generatedAt: nil, term: nil, blocks: [], leaveBy: [:]))
    let empty = SnapshotRead.ok(ScheduleSnapshot(
      v: 1, generatedAt: nil, term: .init(code: "1266", label: "Fall 2026", start: nil, end: nil),
      blocks: [], leaveBy: [:]))
    let cases: [(SnapshotRead, String)] = [
      (.none, "Open Rambler Registrar and sign in first."),
      (.unreadable, "Open Rambler Registrar to refresh your schedule."),
      (summer, "No term is in session."),
      (empty, "There are no classes on your Fall 2026 schedule."),
    ]
    for (read, expected) in cases {
      XCTAssertEqual(SpokenAnswers.nextClass(read, at: now, calendar: chicago), expected)
      XCTAssertEqual(SpokenAnswers.leaveTime(read, at: now, calendar: chicago), expected)
    }
  }

  func testEveryAnswerIsASentenceWithoutDashes() throws {
    let snapshot = SnapshotRead.ok(try fixture())
    let moments = [
      at(2026, 11, 2, 7, 0), at(2026, 11, 2, 10, 20), at(2026, 11, 2, 10, 40), at(2026, 11, 2, 12, 0),
      at(2026, 11, 2, 14, 30), at(2026, 11, 2, 18, 0), at(2026, 11, 7, 12, 0), at(2026, 12, 18, 12, 0),
    ]
    for now in moments {
      for answer in [SpokenAnswers.nextClass(snapshot, at: now, calendar: chicago),
                     SpokenAnswers.leaveTime(snapshot, at: now, calendar: chicago)] {
        XCTAssertFalse(answer.isEmpty)
        XCTAssertTrue(answer.hasSuffix("."), answer)
        XCTAssertFalse(answer.contains("–") || answer.contains("—"), answer)
      }
    }
  }
}
