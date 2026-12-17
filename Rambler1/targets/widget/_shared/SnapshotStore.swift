import Foundation

// Reads what the app left for the widget (modules/rambler-widget-bridge
// writes it). The widget never writes: the app owns the snapshot.
enum SnapshotStore {
  static func read() -> SnapshotRead {
    let defaults = UserDefaults(suiteName: WidgetConstants.appGroup)
    return SnapshotRead.decode(defaults?.string(forKey: WidgetConstants.snapshotKey))
  }
}
