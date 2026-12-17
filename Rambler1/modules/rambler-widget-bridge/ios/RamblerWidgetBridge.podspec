# The native half of widget-bridge.js. A local Expo module: expo-modules-autolinking
# finds everything under ./modules and adds it to the app at prebuild.
Pod::Spec.new do |s|
  s.name           = 'RamblerWidgetBridge'
  s.version        = '1.0.0'
  s.summary        = 'Hands the schedule snapshot to the Rambler Registrar widget.'
  s.description    = 'Writes the schedule snapshot to the App Group the app shares with its widget, and asks WidgetKit to redraw.'
  s.license        = 'UNLICENSED'
  s.author         = 'Rambler Registrar'
  s.homepage       = 'https://github.com/jgeddes3/RamblerRegistrar'
  # Same floor as the app (Expo SDK 54). WidgetKit itself is iOS 14+.
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/jgeddes3/RamblerRegistrar.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'WidgetKit'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = "**/*.{h,m,swift}"
end
