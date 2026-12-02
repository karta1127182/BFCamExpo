import CoreImage
import CoreMedia
import CoreVideo
import QuartzCore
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
    var result: [String: Any] = ["previewFrames": true, "minimumExposure": Double(device.minExposureTargetBias), "maximumExposure": Double(device.maxExposureTargetBias), "minimum": Double(device.minAvailableVideoZoomFactor), "maximum": Double(device.maxAvailableVideoZoomFactor), "displayFactor": factor, "hasFlash": device.hasFlash, "focusSupported": device.isFocusPointOfInterestSupported && device.isFocusModeSupported(.autoFocus)]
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
      } catch { promise.reject(Exception(name: "BFCAM_FOCUS_FAILED", description: "無法對焦，請再點一次。", code: "BFCAM_FOCUS_FAILED").causedBy(error)) }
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
      } catch { promise.reject(Exception(name: "BFCAM_ZOOM_FAILED", description: "無法調整倍率。", code: "BFCAM_ZOOM_FAILED").causedBy(error)) }
    }
  }
  func bfcamExposure(_ ev: Double, promise: Promise) {
    sessionQueue.async { [weak self] in
      guard let self, ev.isFinite, let device = self.session.inputs.compactMap({ $0 as? AVCaptureDeviceInput }).first?.device else { promise.resolve(false); return }
      do {
        try device.lockForConfiguration(); defer { device.unlockForConfiguration() }
        device.setExposureTargetBias(max(device.minExposureTargetBias, min(device.maxExposureTargetBias, Float(ev)))) { _ in promise.resolve(true) }
      } catch { promise.reject(Exception(name: "BFCAM_EXPOSURE_FAILED", description: "無法調整曝光", code: "BFCAM_EXPOSURE_FAILED").causedBy(error)) }
    }
  }

  func bfcamPreview(_ promise: Promise) {
    let aspect = bounds.width / max(1, bounds.height)
    sessionQueue.async { [weak self] in
      guard let self, let session = self.session, session.isRunning else {promise.resolve(nil);return}
      if self.bfcamFrames == nil {
        let frames = BFCamPreviewFrames(aspect: aspect)
        session.beginConfiguration()
        guard session.canAddOutput(frames.output) else {session.commitConfiguration();promise.reject("BFCAM_PREVIEW_UNAVAILABLE","此鏡頭無法同時提供分析預覽");return}
        session.addOutput(frames.output)
        if let connection = frames.output.connection(with: .video) {
          if connection.isVideoOrientationSupported {connection.videoOrientation = .portrait}
          if connection.isVideoMirroringSupported {connection.automaticallyAdjustsVideoMirroring=false;connection.isVideoMirrored=self.presetCamera == .front}
        }
        session.commitConfiguration(); self.bfcamFrames=frames
      }
      self.bfcamFrames?.output.connection(with: .video)?.isEnabled=true
      do {promise.resolve(try self.bfcamFrames?.snapshot())}
      catch {promise.reject("BFCAM_PREVIEW_FAILED",error.localizedDescription)}
    }
  }
  func bfcamDisposePreview() {
    sessionQueue.async {
      self.bfcamFrames?.output.setSampleBufferDelegate(nil,queue:nil)
      self.bfcamFrames=nil
    }
  }
  func bfcamStopPreview() {
    sessionQueue.async { [weak self] in
      guard let self, let frames=self.bfcamFrames else {return}
      // Do not rebuild the capture graph while a still photo may be in flight.
      frames.output.connection(with: .video)?.isEnabled=false
      frames.clear()
    }
  }

}

// Retain only a downsampled JPEG, never a capture-pool pixel buffer.
final class BFCamPreviewFrames: NSObject, AVCaptureVideoDataOutputSampleBufferDelegate {
  let output=AVCaptureVideoDataOutput()
  let aspect: CGFloat
  private let context=CIContext(options:[.cacheIntermediates:false])
  private let lock=NSLock()
  private var encoded: Data?
  private var timestamp: CFTimeInterval=0
  private var lastFrame: CFTimeInterval=0
  init(aspect: CGFloat) {
    self.aspect=aspect;super.init()
    output.alwaysDiscardsLateVideoFrames=true
    output.videoSettings=[kCVPixelBufferPixelFormatTypeKey as String:kCVPixelFormatType_32BGRA]
    output.setSampleBufferDelegate(self,queue:DispatchQueue(label:"bfcam.preview.frames"))
  }
  func captureOutput(_ output: AVCaptureOutput,didOutput sampleBuffer: CMSampleBuffer,from connection: AVCaptureConnection) {
    let now=CACurrentMediaTime()
    guard now-lastFrame>=0.25,let buffer=CMSampleBufferGetImageBuffer(sampleBuffer) else {return}
    lastFrame=now
    let image=CIImage(cvPixelBuffer:buffer);let size=image.extent
    let width=min(size.width,size.height*aspect),height=min(size.height,size.width/max(0.01,aspect))
    let crop=CGRect(x:(size.width-width)/2,y:(size.height-height)/2,width:width,height:height)
    let scale=min(1,1024/max(width,height))
    let resized=image.cropped(to:crop).transformed(by:CGAffineTransform(translationX:-crop.minX,y:-crop.minY)).transformed(by:CGAffineTransform(scaleX:scale,y:scale))
    let data=context.jpegRepresentation(of:resized,colorSpace:CGColorSpaceCreateDeviceRGB(),options:[:])
    lock.lock();encoded=data;timestamp=now;lock.unlock()
  }
  func clear() {lock.lock();encoded=nil;timestamp=0;lock.unlock()}
  func snapshot() throws -> String? {
    lock.lock();let data=encoded;let age=CACurrentMediaTime()-timestamp;lock.unlock()
    guard let data,age<2 else {return nil}
    let file=FileManager.default.urls(for:.cachesDirectory,in:.userDomainMask)[0].appendingPathComponent("bfcam-preview-analysis-\(UUID().uuidString).jpg")
    try data.write(to:file);return file.absoluteString
  }
}
