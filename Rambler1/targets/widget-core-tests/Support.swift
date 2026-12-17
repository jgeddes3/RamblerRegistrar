import Foundation
import XCTest
@testable import RamblerWidgetCore

// Campus time, whatever the machine running the tests is set to.
let chicago: Calendar = {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "America/Chicago")!
  return calendar
}()

func at(_ year: Int, _ month: Int, _ day: Int, _ hour: Int = 0, _ minute: Int = 0) -> Date {
  var c = DateComponents()
  c.year = year; c.month = month; c.day = day; c.hour = hour; c.minute = minute
  return chicago.date(from: c)!
}

/// The document the app's own tests check it still produces
/// (Rambler1/__tests__/widget-snapshot.test.js): the contract between the two.
///   Mon/Wed/Fri  10:25-11:15  COMP 271  Cuneo Hall-Room 109   leave by 10:15
///   Tue/Thu       9:00-10:15  MATH 162  Dumbach Hall 227      leave by  8:48
///   Mon           2:00- 3:15  PHIL 130  Cuneo Hall
///   Fall 2026, Aug 21 to Dec 20.
func fixtureJSON() throws -> String {
  let url = URL(fileURLWithPath: #filePath)
    .deletingLastPathComponent()  // widget-core-tests
    .deletingLastPathComponent()  // targets
    .deletingLastPathComponent()  // Rambler1
    .appendingPathComponent("__tests__/fixtures/widget-snapshot-v1.json")
  return try String(contentsOf: url, encoding: .utf8)
}

func fixture() throws -> ScheduleSnapshot {
  guard case .ok(let snapshot) = SnapshotRead.decode(try fixtureJSON()) else {
    XCTFail("the fixture did not decode")
    throw CocoaError(.coderReadCorrupt)
  }
  return snapshot
}

func schedule(_ snapshot: ScheduleSnapshot, _ now: Date) -> ScheduleNow? {
  if case .schedule(let s) = NextClass.content(for: snapshot, at: now, calendar: chicago) { return s }
  return nil
}

func display(_ snapshot: ScheduleSnapshot, _ now: Date) -> ClassDisplay? {
  let content = NextClass.content(for: snapshot, at: now, calendar: chicago)
  if case .classInfo(let d) = Display.make(content, at: now, calendar: chicago) { return d }
  return nil
}
