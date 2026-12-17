import XCTest
@testable import RamblerWidgetCore

// The note an App Intent leaves for the app: "<seconds since 1970>|<url>".
final class PendingLinkTests: XCTestCase {
  private let url = URL(string: "ramblerregistrar://day-map?weekday=2")!
  private let written = Date(timeIntervalSince1970: 1_800_000_000)

  func testANoteReadsBackWhileItIsFresh() {
    let stored = PendingLink.encode(url, at: written)
    XCTAssertEqual(stored, "1800000000|ramblerregistrar://day-map?weekday=2")
    XCTAssertEqual(PendingLink.decode(stored, now: written.addingTimeInterval(3), maxAge: 120),
                   "ramblerregistrar://day-map?weekday=2")
    XCTAssertNotNil(PendingLink.decode(stored, now: written.addingTimeInterval(120), maxAge: 120))
  }

  func testAnOldNoteIsIgnored() {
    let stored = PendingLink.encode(url, at: written)
    XCTAssertNil(PendingLink.decode(stored, now: written.addingTimeInterval(121), maxAge: 120))
    XCTAssertNil(PendingLink.decode(stored, now: written.addingTimeInterval(86_400), maxAge: 120))
  }

  func testANoteFromTheFutureOrAMalformedOneIsIgnored() {
    let stored = PendingLink.encode(url, at: written)
    XCTAssertNil(PendingLink.decode(stored, now: written.addingTimeInterval(-60), maxAge: 120))
    for bad in [nil, "", "no bar here", "abc|ramblerregistrar://day-map", "1800000000|"] as [String?] {
      XCTAssertNil(PendingLink.decode(bad, now: written, maxAge: 120))
    }
  }

  func testTheAddressMayItselfContainABar() {
    XCTAssertEqual(PendingLink.decode("1800000000|a|b", now: written, maxAge: 120), "a|b")
  }
}
