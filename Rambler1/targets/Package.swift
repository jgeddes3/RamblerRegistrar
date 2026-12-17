// swift-tools-version:5.9
// Tests for the widget's Foundation-only logic (widget/Core), runnable on a
// Mac without building the app:
//
//   npm run test:swift        (from Rambler1/)
//   swift test                (from Rambler1/targets/)
//
// This package is only for those tests. The app build doesn't use it: the
// widget target compiles every file under targets/widget, Core included
// (@bacons/apple-targets links the folder into the Xcode project), and
// ignores this file and widget-core-tests/, which have no expo-target.config.
import PackageDescription

let package = Package(
  name: "RamblerWidgetCore",
  platforms: [.macOS(.v13)],
  targets: [
    .target(name: "RamblerWidgetCore", path: "widget/Core"),
    .testTarget(
      name: "RamblerWidgetCoreTests",
      dependencies: ["RamblerWidgetCore"],
      path: "widget-core-tests"
    ),
  ]
)
