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
    XCTAssertEqual(d.range, "10:25 – 11:15 AM")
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
    XCTAssertEqual(d.range, "2:00 – 3:15 PM")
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
    XCTAssertEqual(Display.range(at(2026, 11, 2, 11, 30), at(2026, 11, 2, 12, 45), calendar: chicago), "11:30 AM – 12:45 PM")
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
}
