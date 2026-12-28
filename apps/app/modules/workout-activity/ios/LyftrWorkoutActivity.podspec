Pod::Spec.new do |s|
  s.name           = 'LyftrWorkoutActivity'
  s.version        = '1.0.0'
  s.summary        = 'Starts, updates and ends the Live Activity of the running workout.'
  s.description    = 'Local Expo module of the Lyftr app. See docs/guides/live-activity.md.'
  s.license        = 'AGPL-3.0-or-later'
  s.author         = 'Lyftr'
  s.homepage       = 'https://github.com/Cawlumm/lyftr'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'

  s.source_files = '**/*.{h,m,swift}'
  # The silence a vibration-only alert plays. A notification sound is looked for in the app's bundle.
  s.resources = ['lyftr-rest-silent.wav']
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_COMPILATION_MODE' => 'wholemodule'
  }
end
