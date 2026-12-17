// swift-tools-version:5.9
// Tests for the Foundation-only logic the app and the widget share
// (widget/_shared), runnable on a Mac without building the app:
//
//   npm run test:swift        (from Rambler1/)
//   swift test                (from Rambler1/targets/)
//
// This package is only for those tests. The app build doesn't use it: the
// widget target compiles every file under targets/widget, and the files in
// widget/_shared are compiled into the main app as well
// (@bacons/apple-targets links the folders into the Xcode project). It
// ignores this file and widget-core-tests/, which have no expo-target.config.
//
// AppIntents.swift is left out here: it needs the AppIntents and UIKit
// frameworks, and the words it speaks are tested through SpokenAnswers.
import PackageDescription

let package = Package(
  name: "RamblerWidgetCore",
  platforms: [.macOS(.v13)],
  targets: [
    .target(name: "RamblerWidgetCore", path: "widget/_shared", exclude: ["AppIntents.swift"]),
    .testTarget(
      name: "RamblerWidgetCoreTests",
      dependencies: ["RamblerWidgetCore"],
      path: "widget-core-tests"
    ),
  ]
)
