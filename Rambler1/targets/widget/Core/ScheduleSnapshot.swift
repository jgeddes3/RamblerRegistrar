import Foundation

// ScheduleSnapshot — the document the app hands the widget.
//
// Built and tested on the app side (Rambler1/widget-snapshot.js); this is the
// Swift mirror of that shape. The contract between the two is the fixture
// Rambler1/__tests__/fixtures/widget-snapshot-v1.json, which both test
// suites read. Change the shape in both places, and the version with it.
//
// Everything in Core/ is Foundation only (no WidgetKit, no SwiftUI) so it can
// be tested on a Mac with `swift test` (see targets/Package.swift).
struct ScheduleSnapshot: Codable, Equatable {
  static let supportedVersion = 1

  struct Term: Codable, Equatable {
    let code: String
    let label: String
    /// First and last day of classes, "YYYY-MM-DD", campus-local. Rough: the
    /// app has no academic calendar (see term.js termDatesFor).
    let start: String?
    let end: String?
  }

  /// How to get to a class from the one before it that day (the day map's
  /// transfer check, worked out by the app).
  struct Walk: Codable, Equatable {
    /// Minutes needed: 0 = same building; for "shuttle", the other campus.
    let min: Int
    /// Minutes between the two classes.
    let gapMin: Int
    /// "walk" or "shuttle".
    let mode: String
    /// "ok", "tight" (the gap is shorter than the walk) or "impossible"
    /// (the other campus, with less than the shuttle needs).
    let status: String
  }

  struct Block: Codable, Equatable {
    /// 1 = Sunday ... 7 = Saturday, as Calendar counts weekdays.
    let weekday: Int
    /// Minutes after midnight.
    let startMin: Int
    let endMin: Int
    let code: String
    let title: String
    let place: String
    let color: String?
    /// Absent for the first class of a day, and in snapshots written before
    /// this existed: optional, so both still read.
    var walk: Walk? = nil

    var isUsable: Bool {
      (1...7).contains(weekday) && startMin >= 0 && endMin > startMin && endMin <= 24 * 60
    }
  }

  struct LeaveBy: Codable, Equatable {
    /// Minutes after midnight to leave home for the day's first class.
    let min: Int
    let travelMin: Int
    /// "walk" or "transit".
    let mode: String
  }

  let v: Int
  let generatedAt: String?
  /// nil = no term is in session (summer).
  let term: Term?
  let blocks: [Block]
  /// Keyed by weekday number as a string ("2" = Monday).
  let leaveBy: [String: LeaveBy]
}

/// What was found where the app leaves the snapshot.
enum SnapshotRead: Equatable {
  /// Nothing there: nobody is signed in, or the app hasn't run yet.
  case none
  /// Something there that this widget can't use: damaged, or written by a
  /// newer app in a newer format.
  case unreadable
  case ok(ScheduleSnapshot)

  static func decode(_ json: String?) -> SnapshotRead {
    guard let json = json, !json.isEmpty else { return .none }
    guard let data = json.data(using: .utf8),
          let snapshot = try? JSONDecoder().decode(ScheduleSnapshot.self, from: data),
          snapshot.v == ScheduleSnapshot.supportedVersion
    else { return .unreadable }
    // Drop any block that can't be placed on a day rather than refuse the
    // whole schedule over one bad row.
    let usable = snapshot.blocks.filter { $0.isUsable }
    if usable.count == snapshot.blocks.count { return .ok(snapshot) }
    return .ok(ScheduleSnapshot(
      v: snapshot.v, generatedAt: snapshot.generatedAt, term: snapshot.term,
      blocks: usable, leaveBy: snapshot.leaveBy))
  }
}
