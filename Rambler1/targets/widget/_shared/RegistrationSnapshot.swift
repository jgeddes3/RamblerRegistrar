import Foundation

// RegistrationSnapshot — the document the app hands the registration widget:
// when the student's registration window opens, and the classes to sign up
// for in the order to try them.
//
// Built and tested on the app side (Rambler1/registration-plan.js). The
// contract is Rambler1/__tests__/fixtures/registration-snapshot-v1.json,
// which both test suites read.
struct RegistrationSnapshot: Codable, Equatable {
  static let supportedVersion = 1

  struct Term: Codable, Equatable {
    let code: String
    let label: String
  }

  struct Class: Codable, Equatable {
    let code: String
    let title: String
    /// Section number, "" when only the course is planned so far.
    let section: String
    /// What LOCUS asks for, "" when no section is picked yet.
    let classNumber: String
    /// "full" (likely full by your window), "tight", "open", or nil when
    /// there is nothing to go on.
    let risk: String?
  }

  let v: Int
  let generatedAt: String?
  let term: Term
  /// The instant the window opens, ISO 8601; nil when the app has nothing
  /// to work it out from (no class year, no time entered).
  let opensAt: String?
  /// "yours" (the student entered it from LOCUS) or "estimate".
  let source: String?
  let classes: [Class]

  var opensDate: Date? {
    guard let opensAt = opensAt else { return nil }
    let withFraction = ISO8601DateFormatter()
    withFraction.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    if let date = withFraction.date(from: opensAt) { return date }
    return ISO8601DateFormatter().date(from: opensAt)
  }

  var isEstimate: Bool { source != "yours" }
}

/// What was found where the app leaves the registration snapshot.
enum RegistrationRead: Equatable {
  case none
  case unreadable
  case ok(RegistrationSnapshot)

  static func decode(_ json: String?) -> RegistrationRead {
    guard let json = json, !json.isEmpty else { return .none }
    guard let data = json.data(using: .utf8),
          let snapshot = try? JSONDecoder().decode(RegistrationSnapshot.self, from: data),
          snapshot.v == RegistrationSnapshot.supportedVersion
    else { return .unreadable }
    // A time that is there but can't be read is a damaged document, not
    // "no time yet".
    if snapshot.opensAt != nil && snapshot.opensDate == nil { return .unreadable }
    return .ok(snapshot)
  }
}
