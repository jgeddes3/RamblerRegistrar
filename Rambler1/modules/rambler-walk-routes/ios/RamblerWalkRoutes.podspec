# The native half of walk-times.js: walking time between two places, from
# Apple Maps. A local Expo module, found under ./modules at prebuild.
Pod::Spec.new do |s|
  s.name           = 'RamblerWalkRoutes'
  s.version        = '1.0.0'
  s.summary        = 'Walking times between two places, from Apple Maps.'
  s.description    = 'Asks MapKit for the walking time and distance between two coordinates, for Rambler Registrar.'
  s.license        = 'UNLICENSED'
  s.author         = 'Rambler Registrar'
  s.homepage       = 'https://github.com/jgeddes3/RamblerRegistrar'
  s.platforms      = { :ios => '15.1' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/jgeddes3/RamblerRegistrar.git' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'MapKit'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }

  s.source_files = "**/*.{h,m,swift}"
end
