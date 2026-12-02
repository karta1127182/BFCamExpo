Pod::Spec.new do |s|
  s.name           = 'BFCamPoseDetector'
  s.version        = '1.0.0'
  s.summary        = 'A sample project summary'
  s.description    = 'A sample project description'
  s.author         = ''
  s.homepage       = 'https://docs.expo.dev/modules/'
  s.platforms      = {
    :ios => '16.4',
    :tvos => '16.4'
  }
  s.source         = { git: '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.dependency 'GoogleMLKit/ObjectDetection', '8.0.0'
  s.dependency 'GoogleMLKit/PoseDetection', '8.0.0'
  s.dependency 'GoogleMLKit/FaceDetection', '8.0.0'
  s.dependency 'GoogleMLKit/ImageLabeling', '8.0.0'

  # Swift/Objective-C compatibility
  s.pod_target_xcconfig = {
    'DEFINES_MODULE' => 'YES',
    'SWIFT_ACTIVE_COMPILATION_CONDITIONS' => ENV['BFCAM_CLOSED_TESTING'] == 'true' ? '$(inherited) BFCAM_CLOSED_TESTING' : '$(inherited)',
  }

  s.source_files = "**/*.{h,m,mm,swift,hpp,cpp}"
end
