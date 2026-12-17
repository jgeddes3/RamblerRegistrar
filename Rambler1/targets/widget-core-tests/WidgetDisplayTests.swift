import XCTest
@testable import RamblerWidgetCore

final class WidgetDisplayTests: XCTestCase {
  func testTheNextClassTodayWithItsLeaveByAndTheRestOfTheDay() throws {
    let d = try XCTUnwrap(display(try fixture(), at(2026, 11, 2, 7, 0)))
    XCTAssertEqual(d.eyebrow, "NEXT CLASS")
    XCTAssertEqual(d.code, "COMP 271")
    XCTAssertEqual(d.title, "Data Structures")
    XCTAssertEqual(d.headlineTime, "10:25 AM")
    XCTAssertEqual(d.when, "10:25 AM")
    XCTAssertEqual(d.range, "10:25 to 11:15 AM")
    XCTAssertEqual(d.place, "Cuneo Hall-Room 109")
    XCTAssertEqual(d.leaveLine, "Leave by 10:15 AM")
    XCTAssertNil(d.footnote)
    XCTAssertEqual(d.colorHex, "#6B4E8E")
    XCTAssertEqual(d.rows, [ClassRow(time: "2:00 PM", code: "PHIL 130", place: "Cuneo Hall", colorHex: "#6B4E8E")])
    XCTAssertEqual(d.inline, "COMP 271 at 10:25 AM")
  }

  func testAClassInProgressLeadsAndWhatIsNextIsTheFootnote() throws {
    let d = try XCTUnwrap(display(try fixture(), at(2026, 11, 2, 10, 40)))
    XCTAssertEqual(d.eyebrow, "NOW")
    XCTAssertEqual(d.code, "COMP 271")
    XCTAssertEqual(d.headlineTime, "Until 11:15 AM")
    XCTAssertEqual(d.when, "Until 11:15 AM")
    XCTAssertNil(d.leaveLine)
    XCTAssertEqual(d.footnote, "Next: PHIL 130 at 2:00 PM")
    XCTAssertEqual(d.rows.map(\.code), ["PHIL 130"])
    XCTAssertEqual(d.inline, "COMP 271 until 11:15 AM")
  }

  func testTheLastClassOfTheDayPointsAtTomorrow() throws {
    let d = try XCTUnwrap(display(try fixture(), at(2026, 11, 2, 14, 30)))
    XCTAssertEqual(d.eyebrow, "NOW")
    XCTAssertEqual(d.code, "PHIL 130")
    XCTAssertEqual(d.range, "2:00 to 3:15 PM")
    XCTAssertEqual(d.footnote, "Next: MATH 162 tomorrow at 9:00 AM")
    XCTAssertTrue(d.rows.isEmpty) // tomorrow's classes are not "later today"
  }

  func testTomorrowAndLaterDaysAreNamed() throws {
    let snapshot = try fixture()
    let evening = try XCTUnwrap(display(snapshot, at(2026, 11, 2, 18, 0)))
    XCTAssertEqual(evening.eyebrow, "TOMORROW")
    XCTAssertEqual(evening.when, "Tomorrow, 9:00 AM")
    XCTAssertEqual(evening.leaveLine, "Leave by 8:48 AM")
    XCTAssertEqual(evening.inline, "MATH 162 tomorrow at 9:00 AM")

    let saturday = try XCTUnwrap(display(snapshot, at(2026, 11, 7, 12, 0)))
    XCTAssertEqual(saturday.eyebrow, "MONDAY")
    XCTAssertEqual(saturday.when, "Monday, 10:25 AM")
    XCTAssertEqual(saturday.inline, "COMP 271 Monday at 10:25 AM")

    // Weeks before the term starts, a weekday name would mislead: say the date.
    let august = try XCTUnwrap(display(snapshot, at(2026, 8, 1, 9, 0)))
    XCTAssertEqual(august.eyebrow, "AUG 21")
  }

  func testTimesAcrossNoonAndAtTheEdgesOfTheDay() {
    XCTAssertEqual(Display.range(at(2026, 11, 2, 11, 30), at(2026, 11, 2, 12, 45), calendar: chicago), "11:30 AM to 12:45 PM")
    XCTAssertEqual(Display.time(at(2026, 11, 2, 0, 5), calendar: chicago), "12:05 AM")
    XCTAssertEqual(Display.time(at(2026, 11, 2, 12, 0), calendar: chicago), "12:00 PM")
    XCTAssertEqual(Display.time(at(2026, 11, 2, 23, 59), calendar: chicago), "11:59 PM")
  }

  func testEveryMessageSaysWhatToDoOrWhy() {
    let now = at(2026, 11, 2, 7, 0)
    func message(_ content: WidgetContent) -> (String, String)? {
      if case .message(let title, let detail) = Display.make(content, at: now, calendar: chicago) { return (title, detail) }
      return nil
    }
    XCTAssertEqual(message(.signedOut)?.1, "Open the app and sign in to see your next class.")
    XCTAssertEqual(message(.needsApp)?.1, "Open the app to refresh your schedule.")
    XCTAssertEqual(message(.noTerm)?.1, "No term is in session.")
    XCTAssertEqual(message(.noClasses(termLabel: "Fall 2026"))?.1, "Add classes to your Fall 2026 schedule in the app.")
    XCTAssertEqual(message(.termOver(termLabel: "Fall 2026"))?.1, "Fall 2026 has ended.")
  }

  func testTheTextDoesNotDependOnTheMachinesTimeZone() throws {
    // The widget runs on the phone's calendar. Reading the same schedule in
    // another zone must still say 10:25, because the snapshot is wall-clock.
    var tokyo = Calendar(identifier: .gregorian)
    tokyo.timeZone = TimeZone(identifier: "Asia/Tokyo")!
    var c = DateComponents()
    c.year = 2026; c.month = 11; c.day = 2; c.hour = 7
    let now = try XCTUnwrap(tokyo.date(from: c))
    let content = NextClass.content(for: try fixture(), at: now, calendar: tokyo)
    guard case .classInfo(let d) = Display.make(content, at: now, calendar: tokyo) else { return XCTFail("no class") }
    XCTAssertEqual(d.headlineTime, "10:25 AM")
  }

  // MARK: the tap

  func testATapOpensTheMapOfTheDayTheClassIsOn() throws {
    let snapshot = try fixture()
    // Monday morning: today's map (weekday 2).
    let monday = try XCTUnwrap(display(snapshot, at(2026, 11, 2, 7, 0)))
    XCTAssertEqual(monday.weekday, 2)
    XCTAssertEqual(WidgetLink.url(for: .classInfo(monday))?.absoluteString, "ramblerregistrar://day-map?weekday=2")
    // Monday evening the widget shows Tuesday's class: Tuesday's map.
    let evening = try XCTUnwrap(display(snapshot, at(2026, 11, 2, 18, 0)))
    XCTAssertEqual(WidgetLink.url(for: .classInfo(evening))?.absoluteString, "ramblerregistrar://day-map?weekday=3")
    // In class: the day you are in.
    let inClass = try XCTUnwrap(display(snapshot, at(2026, 11, 2, 10, 40)))
    XCTAssertEqual(inClass.weekday, 2)
  }

  func testWithNoClassToPointAtATapJustOpensTheApp() {
    XCTAssertNil(WidgetLink.url(for: .message(title: "No classes", detail: "No term is in session.")))
  }

  func testAnOddWeekdayFallsBackToTodaysMap() {
    XCTAssertEqual(WidgetLink.dayMap(weekday: nil)?.absoluteString, "ramblerregistrar://day-map")
    XCTAssertEqual(WidgetLink.dayMap(weekday: 0)?.absoluteString, "ramblerregistrar://day-map")
    XCTAssertEqual(WidgetLink.dayMap(weekday: 9)?.absoluteString, "ramblerregistrar://day-map")
  }

  // MARK: the walk to the next class

  private func day(_ blocks: [ScheduleSnapshot.Block]) -> ScheduleSnapshot {
    let fall = ScheduleSnapshot.Term(code: "1266", label: "Fall 2026", start: "2026-08-21", end: "2026-12-20")
    return ScheduleSnapshot(v: 1, generatedAt: nil, term: fall, blocks: blocks, leaveBy: [:])
  }

  private func monday(_ code: String, _ start: Int, _ end: Int, walk: ScheduleSnapshot.Walk? = nil) -> ScheduleSnapshot.Block {
    .init(weekday: 2, startMin: start, endMin: end, code: code, title: "", place: "Somewhere 1", color: nil, walk: walk)
  }

  func testTheFixturesWalkDecodesAndReadsAsTheSameBuilding() throws {
    let snapshot = try fixture()
    XCTAssertEqual(snapshot.blocks[1].walk, .init(min: 0, gapMin: 165, mode: "walk", status: "ok"))
    XCTAssertNil(snapshot.blocks[0].walk)
    // Between COMP 271 and PHIL 130, both in Cuneo Hall.
    let between = try XCTUnwrap(display(snapshot, at(2026, 11, 2, 12, 0)))
    XCTAssertEqual(between.code, "PHIL 130")
    XCTAssertEqual(between.walkLine, "Same building")
    XCTAssertFalse(between.walkWarning)
    XCTAssertNil(between.leaveLine)
  }

  func testBetweenClassesItSaysHowFarFromTheLastOne() throws {
    let walk = ScheduleSnapshot.Walk(min: 8, gapMin: 30, mode: "walk", status: "ok")
    let snapshot = day([monday("A 1", 540, 590), monday("B 2", 620, 670, walk: walk)])
    let d = try XCTUnwrap(display(snapshot, at(2026, 11, 2, 10, 0)))
    XCTAssertEqual(d.code, "B 2")
    XCTAssertEqual(d.walkLine, "8 min walk")
    XCTAssertFalse(d.walkWarning)
  }

  func testInClassItIsAboutGettingToTheNextOneFromHere() throws {
    let walk = ScheduleSnapshot.Walk(min: 8, gapMin: 30, mode: "walk", status: "ok")
    let snapshot = day([monday("A 1", 540, 590), monday("B 2", 620, 670, walk: walk)])
    let d = try XCTUnwrap(display(snapshot, at(2026, 11, 2, 9, 20)))
    XCTAssertEqual(d.eyebrow, "NOW")
    XCTAssertEqual(d.footnote, "Next: B 2 at 10:20 AM")
    XCTAssertEqual(d.nextShort, "B 2 at 10:20 AM")
    XCTAssertEqual(d.walkLine, "8 min walk from here")
    XCTAssertEqual(d.walkSymbol, "figure.walk")
  }

  func testAGapShorterThanTheWalkIsAWarning() throws {
    let walk = ScheduleSnapshot.Walk(min: 12, gapMin: 10, mode: "walk", status: "tight")
    let snapshot = day([monday("A 1", 540, 590), monday("B 2", 600, 650, walk: walk)])
    let d = try XCTUnwrap(display(snapshot, at(2026, 11, 2, 9, 20)))
    XCTAssertEqual(d.walkLine, "Tight: 12 min walk")
    XCTAssertTrue(d.walkWarning)
    XCTAssertEqual(d.walkSymbol, "exclamationmark.triangle.fill")
  }

  func testAnotherCampusSaysSoAndWarnsWhenTheShuttleWillNotFit() {
    let short = ScheduleSnapshot.Walk(min: 60, gapMin: 15, mode: "shuttle", status: "impossible")
    XCTAssertEqual(Display.walkText(short, fromHere: true).line, "Next: other campus")
    XCTAssertEqual(Display.walkText(short, fromHere: false).line, "Other campus")
    XCTAssertTrue(Display.walkText(short, fromHere: true).warning)
    XCTAssertEqual(Display.walkText(short, fromHere: true).symbol, "exclamationmark.triangle.fill")
    // With time for the shuttle it is a heads-up, not a warning.
    let fine = ScheduleSnapshot.Walk(min: 60, gapMin: 90, mode: "shuttle", status: "ok")
    XCTAssertEqual(Display.walkText(fine, fromHere: false).line, "Other campus")
    XCTAssertFalse(Display.walkText(fine, fromHere: false).warning)
    XCTAssertEqual(Display.walkText(fine, fromHere: false).symbol, "bus")
  }

  func testTheLastClassOfTheDayHasNoShortNextLine() throws {
    // "PHIL 130 at 2:00 PM" would be wrong for a class that is tomorrow.
    XCTAssertNil(try XCTUnwrap(display(try fixture(), at(2026, 11, 2, 14, 30))).nextShort)
  }

  func testEveryWalkLineFitsTheSmallWidgetsOneLine() {
    // About twenty characters fit beside the icon; a longer line is cut off.
    let walks: [ScheduleSnapshot.Walk] = [
      .init(min: 0, gapMin: 10, mode: "walk", status: "ok"),
      .init(min: 25, gapMin: 40, mode: "walk", status: "ok"),
      .init(min: 25, gapMin: 10, mode: "walk", status: "tight"),
      .init(min: 60, gapMin: 15, mode: "shuttle", status: "impossible"),
      .init(min: 60, gapMin: 90, mode: "shuttle", status: "ok"),
    ]
    for walk in walks {
      for fromHere in [true, false] {
        XCTAssertLessThanOrEqual(Display.walkText(walk, fromHere: fromHere).line.count, 21)
      }
    }
  }

  func testTheFirstClassOfADayAndClassesOnOtherDaysHaveNoWalkLine() throws {
    let snapshot = try fixture()
    XCTAssertNil(try XCTUnwrap(display(snapshot, at(2026, 11, 2, 7, 0))).walkLine)   // first class: leave-by
    XCTAssertNil(try XCTUnwrap(display(snapshot, at(2026, 11, 2, 18, 0))).walkLine)  // tomorrow's first
    // In the day's last class, what is next is tomorrow: no walk from here.
    XCTAssertNil(try XCTUnwrap(display(snapshot, at(2026, 11, 2, 14, 30))).walkLine)
  }

  func testASnapshotFromBeforeWalksExistedStillReads() {
    let json = #"""
    {"v":1,"generatedAt":null,"term":{"code":"1266","label":"Fall 2026","start":null,"end":null},
     "blocks":[{"weekday":2,"startMin":625,"endMin":675,"code":"COMP 271","title":"","place":"","color":null}],
     "leaveBy":{}}
    """#
    guard case .ok(let snapshot) = SnapshotRead.decode(json) else { return XCTFail("did not decode") }
    XCTAssertNil(snapshot.blocks[0].walk)
  }
}
