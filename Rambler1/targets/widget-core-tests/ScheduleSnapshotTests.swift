import XCTest
@testable import RamblerWidgetCore

final class ScheduleSnapshotTests: XCTestCase {
  func testDecodesTheDocumentTheAppWrites() throws {
    let snapshot = try fixture()
    XCTAssertEqual(snapshot.v, 1)
    XCTAssertEqual(snapshot.term, .init(code: "1266", label: "Fall 2026", start: "2026-08-21", end: "2026-12-20"))
    XCTAssertEqual(snapshot.blocks.count, 6)
    XCTAssertEqual(snapshot.blocks[0], .init(
      weekday: 2, startMin: 625, endMin: 675, code: "COMP 271", title: "Data Structures",
      place: "Cuneo Hall-Room 109", color: "#6B4E8E"))
    XCTAssertEqual(snapshot.leaveBy["2"], .init(min: 615, travelMin: 5, mode: "walk"))
    XCTAssertEqual(snapshot.leaveBy.keys.sorted(), ["2", "3", "4", "5", "6"])
  }

  func testNothingStoredIsNotAnError() {
    XCTAssertEqual(SnapshotRead.decode(nil), SnapshotRead.none)
    XCTAssertEqual(SnapshotRead.decode(""), SnapshotRead.none)
  }

  func testDamagedOrNewerDocumentsAreUnreadableNotACrash() throws {
    XCTAssertEqual(SnapshotRead.decode("not json"), .unreadable)
    XCTAssertEqual(SnapshotRead.decode("{}"), .unreadable)
    XCTAssertEqual(SnapshotRead.decode("[1,2,3]"), .unreadable)
    // The same document from a future app with a format this widget doesn't know.
    let newer = try fixtureJSON().replacingOccurrences(of: "\"v\": 1", with: "\"v\": 2")
    XCTAssertEqual(SnapshotRead.decode(newer), .unreadable)
  }

  func testSummerSnapshotDecodes() {
    let json = #"{"v":1,"generatedAt":"2026-07-01T12:00:00.000Z","term":null,"blocks":[],"leaveBy":{}}"#
    guard case .ok(let snapshot) = SnapshotRead.decode(json) else { return XCTFail("did not decode") }
    XCTAssertNil(snapshot.term)
    XCTAssertTrue(snapshot.blocks.isEmpty)
  }

  func testABlockThatCannotBePlacedIsDroppedNotTheWholeSchedule() {
    let json = #"""
    {"v":1,"generatedAt":null,"term":{"code":"1266","label":"Fall 2026","start":null,"end":null},
     "blocks":[
       {"weekday":2,"startMin":625,"endMin":675,"code":"COMP 271","title":"","place":"","color":null},
       {"weekday":9,"startMin":625,"endMin":675,"code":"BAD DAY","title":"","place":"","color":null},
       {"weekday":3,"startMin":700,"endMin":650,"code":"BACKWARDS","title":"","place":"","color":null},
       {"weekday":4,"startMin":-5,"endMin":60,"code":"NEGATIVE","title":"","place":"","color":null}],
     "leaveBy":{}}
    """#
    guard case .ok(let snapshot) = SnapshotRead.decode(json) else { return XCTFail("did not decode") }
    XCTAssertEqual(snapshot.blocks.map(\.code), ["COMP 271"])
  }
}
