import AVFoundation
import Foundation
import ExpoModulesCore

extension CameraView {
  func bfcamCapabilities() -> [String: Any] {
    guard let device = session.inputs.compactMap({ $0 as? AVCaptureDeviceInput }).first?.device else { return [:] }
    let devices = AVCaptureDevice.DiscoverySession(deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTelephotoCamera], mediaType: .video, position: device.position).devices
    let main = devices.first { $0.deviceType == .builtInWideAngleCamera }
    let ultra = devices.first { $0.deviceType == .builtInUltraWideCamera }
    // FOV derives from the active formats, so the label follows hardware rather than a fixed 0.5x.
    let radians = Double.pi / 360
    let factor = main.map { tan(Double($0.activeFormat.videoFieldOfView) * radians) / tan(Double(device.activeFormat.videoFieldOfView) * radians) } ?? 1
    var result: [String: Any] = ["minimumExposure": Double(device.minExposureTargetBias), "maximumExposure": Double(device.maxExposureTargetBias), "minimum": Double(device.minAvailableVideoZoomFactor), "maximum": Double(device.maxAvailableVideoZoomFactor), "displayFactor": factor, "hasFlash": device.hasFlash, "focusSupported": device.isFocusPointOfInterestSupported && device.isFocusModeSupported(.autoFocus)]
    result["mainLens"] = main?.localizedName
    result["ultraWideLens"] = ultra?.localizedName
    return result
  }

  func bfcamFocus(x: Double, y: Double, promise: Promise, locked: Bool = false) {
    guard x.isFinite, y.isFinite else { promise.resolve(false); return }
    let point = previewLayer.captureDevicePointConverted(fromLayerPoint: CGPoint(x: CGFloat(max(0, min(1, x))) * bounds.width, y: CGFloat(max(0, min(1, y))) * bounds.height))
    sessionQueue.async { [weak self] in
      guard let self, let device = self.session.inputs.compactMap({ $0 as? AVCaptureDeviceInput }).first?.device,
        device.isFocusPointOfInterestSupported, device.isFocusModeSupported(.autoFocus) else { promise.resolve(false); return }
      do {
        try device.lockForConfiguration()
        defer { device.unlockForConfiguration() }
        device.focusPointOfInterest = point
        device.focusMode = locked ? .autoFocus : (device.isFocusModeSupported(.continuousAutoFocus) ? .continuousAutoFocus : .autoFocus)
        if device.isExposurePointOfInterestSupported && device.isExposureModeSupported(.continuousAutoExposure) {
          device.exposurePointOfInterest = point
          device.exposureMode = locked && device.isExposureModeSupported(.autoExpose) ? .autoExpose : .continuousAutoExposure
        }
        device.isSubjectAreaChangeMonitoringEnabled = !locked
        promise.resolve(true)
      } catch { promise.reject("BFCAM_FOCUS_FAILED", "無法對焦，請再點一次。", error) }
    }
  }

  func bfcamZoom(_ ratio: Double, promise: Promise) {
    sessionQueue.async { [weak self] in
      guard let self, ratio.isFinite, let device = self.session.inputs.compactMap({ $0 as? AVCaptureDeviceInput }).first?.device else { promise.resolve(false); return }
      do {
        try device.lockForConfiguration()
        defer { device.unlockForConfiguration() }
        device.videoZoomFactor = max(device.minAvailableVideoZoomFactor, min(device.maxAvailableVideoZoomFactor, CGFloat(ratio)))
        promise.resolve(true)
      } catch { promise.reject("BFCAM_ZOOM_FAILED", "無法調整倍率。", error) }
    }
  }
  func bfcamExposure(_ ev: Double, promise: Promise) {
    sessionQueue.async { [weak self] in
      guard let self, ev.isFinite, let device = self.session.inputs.compactMap({ $0 as? AVCaptureDeviceInput }).first?.device else { promise.resolve(false); return }
      do {
        try device.lockForConfiguration(); defer { device.unlockForConfiguration() }
        device.setExposureTargetBias(max(device.minExposureTargetBias, min(device.maxExposureTargetBias, Float(ev)))) { _ in promise.resolve(true) }
      } catch { promise.reject("BFCAM_EXPOSURE_FAILED", "無法調整曝光", error) }
    }
  }

}
