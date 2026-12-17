import Foundation

// PendingLink — a note from an App Intent to the app: "when you come to the
// front, go here".
//
// An intent that opens the app runs before the app's screens (JavaScript)
// are ready on a cold start, so it can't navigate. It writes the address
// here, in the storage the app and its extension share; the app reads it
// and clears it when it becomes active (Rambler1/components/WidgetLinkGate.js,
// through the bridge module's takePendingLink).
//
// Stored as "<seconds since 1970>|<url>". The time lets the app ignore a
// note that was never picked up: an old one must not send someone to a
// page minutes or days later.
enum PendingLink {
  static func encode(_ url: URL, at date: Date) -> String {
    "\(Int(date.timeIntervalSince1970))|\(url.absoluteString)"
  }

  /// The address in a stored note, or nil when it is malformed or older
  /// than `maxAge` seconds.
  static func decode(_ stored: String?, now: Date, maxAge: TimeInterval) -> String? {
    guard let stored = stored, let bar = stored.firstIndex(of: "|"),
          let written = TimeInterval(stored[stored.startIndex..<bar])
    else { return nil }
    let age = now.timeIntervalSince1970 - written
    guard age >= -5, age <= maxAge else { return nil }
    let url = String(stored[stored.index(after: bar)...])
    return url.isEmpty ? nil : url
  }

  static func leave(_ url: URL?) {
    guard let url = url else { return }
    UserDefaults(suiteName: WidgetConstants.appGroup)?
      .set(encode(url, at: Date()), forKey: WidgetConstants.pendingLinkKey)
  }
}
