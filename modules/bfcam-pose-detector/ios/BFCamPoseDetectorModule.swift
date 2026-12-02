import MLKitObjectDetection
import MLKitObjectDetectionCommon
import ExpoModulesCore
import MLKitFaceDetection
import MLKitImageLabeling
import MLKitImageLabelingCommon
import MLKitPoseDetection
import MLKitPoseDetectionCommon
import MLKitVision
import UIKit
import CoreMotion

public class BFCamPoseDetectorModule: Module {
  private let motion = CMMotionManager()
  private let modelLock = NSLock()
  private var objectClient: ObjectDetector?
  private var poseClient: PoseDetector?
  private var faceClient: FaceDetector?
  private var labelClient: ImageLabeler?
  private func objectModel() -> ObjectDetector {
    modelLock.lock(); defer {modelLock.unlock()}
    if let cached=objectClient {return cached}
      let options = ObjectDetectorOptions(); options.detectorMode = .singleImage; options.shouldEnableMultipleObjects = true; options.shouldEnableClassification = true
      let detector = ObjectDetector.objectDetector(options: options)
    objectClient=detector;return detector
  }
  private func poseModel() -> PoseDetector {
    modelLock.lock(); defer {modelLock.unlock()}
    if let cached=poseClient {return cached}
      let options = PoseDetectorOptions()
      options.detectorMode = .singleImage

      let detector = PoseDetector.poseDetector(options: options)
    poseClient=detector;return detector
  }
  private func faceModel() -> FaceDetector {
    modelLock.lock(); defer {modelLock.unlock()}
    if let cached=faceClient {return cached}
      let options = FaceDetectorOptions()
      options.performanceMode = .accurate
      options.landmarkMode = .all
      options.contourMode = .all
      options.minFaceSize = 0.08
      let detector = FaceDetector.faceDetector(options: options)
    faceClient=detector;return detector
  }
  private func labelModel() -> ImageLabeler {
    modelLock.lock(); defer {modelLock.unlock()}
    if let cached=labelClient {return cached}
      let options = ImageLabelerOptions()
      options.confidenceThreshold = 0.55
      let labeler = ImageLabeler.imageLabeler(options: options)
    labelClient=labeler;return labeler
  }

  private func readGravity() -> CMAcceleration? {
    guard motion.isDeviceMotionAvailable else { return nil }
    if !motion.isDeviceMotionActive {
      motion.deviceMotionUpdateInterval = 0.2
      motion.startDeviceMotionUpdates()
    }
    return motion.deviceMotion?.gravity
  }

  public func definition() -> ModuleDefinition {
    Name("BFCamPoseDetector")
    #if BFCAM_CLOSED_TESTING
    Constants(["closedTesting": true])
    #else
    Constants(["closedTesting": false])
    #endif
    AsyncFunction("scheduleTrialReminder") { (due: Double, expiry: Double, body: String, title: String, promise: Promise) in
      BFCamTrialReminder.schedule(due, expiry: expiry, body: body, title: title, promise: promise)
    }
    AsyncFunction("cancelTrialReminder") { BFCamTrialReminder.cancel() }
    AsyncFunction("sharePhoto") { (uri: String, promise: Promise) in BFCamSharing.share(uri, promise: promise) }.runOnQueue(.main)
    AsyncFunction("detectObjects") { (uri: String, promise: Promise) in
      let path = uri.hasPrefix("file:") ? URL(string: uri)?.path ?? uri : uri
      guard let image = UIImage(contentsOfFile: path) else { promise.reject("OBJECT_FAILED", "無法讀取照片"); return }
      let detector = self.objectModel()
      let vision = VisionImage(image: image); vision.orientation = image.imageOrientation
      detector.process(vision) { objects, error in
        if let error { promise.reject("OBJECT_FAILED", error.localizedDescription); return }
        let width = image.size.width * image.scale, height = image.size.height * image.scale
        let boxes = (objects ?? []).map { item -> [String: Any] in
          ["x": item.frame.minX / width, "y": item.frame.minY / height, "width": item.frame.width / width, "height": item.frame.height / height, "labels": item.labels.map { ["text": $0.text, "confidence": $0.confidence] as [String: Any] }]
        }
        promise.resolve(boxes)
      }
    }

    AsyncFunction("prepareVideoForPhotos") { (uri: String, promise: Promise) in BFCamRuntime.prepareVideoForPhotos(uri, promise: promise) }
    AsyncFunction("saveVideoToAlbum") { (uri: String, promise: Promise) in BFCamRuntime.saveVideoToAlbum(uri, promise: promise) }
    AsyncFunction("prepareImage") { (uri: String, promise: Promise) in BFCamRuntime.prepareImage(uri, promise: promise) }
    AsyncFunction("copyMetadata") { (source: String, destination: String, location: Bool) in try BFCamRuntime.copyMetadata(source, destination, location: location) }
    AsyncFunction("beginExport") { (title: String) in BFCamRuntime.beginExport(title) }.runOnQueue(.main)
    AsyncFunction("endExport") { BFCamRuntime.endExport(); return true }.runOnQueue(.main)
    AsyncFunction("levelAngle") { () -> Double? in
      guard let gravity = self.readGravity(), hypot(gravity.x, gravity.y) > 0.15 else { return nil }
      // The app is portrait-only. Near-flat devices have no useful horizon.
      return atan2(gravity.x, -gravity.y) * 180.0 / .pi
    }.runOnQueue(.main)
    AsyncFunction("foodGravityZ") { () -> Double? in
      self.readGravity().map { -$0.z }
    }.runOnQueue(.main)
    AsyncFunction("stopLevel") { self.motion.stopDeviceMotionUpdates(); return true }.runOnQueue(.main)
    OnDestroy { self.modelLock.lock();self.poseClient=nil;self.faceClient=nil;self.labelClient=nil;self.objectClient=nil;self.modelLock.unlock(); DispatchQueue.main.async { self.motion.stopDeviceMotionUpdates(); BFCamRuntime.endExport() } }


    AsyncFunction("detect") { (uri: String, promise: Promise) in
      let path: String

      if let fileURL = URL(string: uri), fileURL.isFileURL {
        path = fileURL.path
      } else {
        path = uri
      }

      guard let image = UIImage(contentsOfFile: path) else {
        promise.reject("POSE_IMAGE_INVALID", "Unable to read image.")
        return
      }

      let detector = self.poseModel()
      let visionImage = VisionImage(image: image)
      visionImage.orientation = image.imageOrientation

      detector.process(visionImage) { poses, error in
        if let error {
          promise.reject(error)
          return
        }

        let definitions: [(String, PoseLandmarkType)] = [
          ("nose", .nose),
          ("leftShoulder", .leftShoulder),
          ("rightShoulder", .rightShoulder),
          ("leftElbow", .leftElbow),
          ("rightElbow", .rightElbow),
          ("leftWrist", .leftWrist),
          ("rightWrist", .rightWrist),
          ("leftHip", .leftHip),
          ("rightHip", .rightHip),
          ("leftKnee", .leftKnee),
          ("rightKnee", .rightKnee),
          ("leftAnkle", .leftAnkle),
          ("rightAnkle", .rightAnkle)
        ]
        let landmarks = definitions.compactMap { name, type -> [String: Any]? in
          guard let point = poses?.first?.landmark(ofType: type) else {
            return nil
          }

          return [
            "name": name,
            "x": point.position.x,
            "y": point.position.y,
            "z": point.position.z,
            "confidence": point.inFrameLikelihood
          ]
        }

        promise.resolve([
          "width": image.size.width * image.scale,
          "height": image.size.height * image.scale,
          "landmarks": landmarks
        ])
      }
    }

    AsyncFunction("detectFaces") { (uri: String, promise: Promise) in
      let path: String
      if let fileURL = URL(string: uri), fileURL.isFileURL {
        path = fileURL.path
      } else {
        path = uri
      }

      guard let image = UIImage(contentsOfFile: path) else {
        promise.reject("FACE_IMAGE_INVALID", "Unable to read image.")
        return
      }

      let detector = self.faceModel()
      let visionImage = VisionImage(image: image)
      visionImage.orientation = image.imageOrientation

      detector.process(visionImage) { faces, error in
        if let error {
          promise.reject(error)
          return
        }

        let landmarkTypes: [(String, FaceLandmarkType)] = [
          ("LEFT_EYE", .leftEye), ("RIGHT_EYE", .rightEye),
          ("NOSE_BASE", .noseBase), ("MOUTH_LEFT", .mouthLeft),
          ("MOUTH_RIGHT", .mouthRight), ("MOUTH_BOTTOM", .mouthBottom)
        ]
        let contourTypes: [(String, FaceContourType)] = [
          ("FACE", .face), ("LEFT_EYE", .leftEye), ("RIGHT_EYE", .rightEye),
          ("LEFT_EYEBROW_TOP", .leftEyebrowTop), ("LEFT_EYEBROW_BOTTOM", .leftEyebrowBottom),
          ("RIGHT_EYEBROW_TOP", .rightEyebrowTop), ("RIGHT_EYEBROW_BOTTOM", .rightEyebrowBottom),
          ("UPPER_LIP_TOP", .upperLipTop), ("UPPER_LIP_BOTTOM", .upperLipBottom),
          ("LOWER_LIP_TOP", .lowerLipTop), ("LOWER_LIP_BOTTOM", .lowerLipBottom),
          ("NOSE_BRIDGE", .noseBridge), ("NOSE_BOTTOM", .noseBottom)
        ]
        let outputFaces = (faces ?? []).map { face -> [String: Any] in
          let landmarks = Dictionary<String, [String: CGFloat]>(uniqueKeysWithValues: landmarkTypes.compactMap { name, type in
            guard let point = face.landmark(ofType: type)?.position else { return nil }
            return (name, ["x": point.x, "y": point.y])
          })
          let contours = Dictionary<String, [[String: CGFloat]]>(uniqueKeysWithValues: contourTypes.compactMap { name, type in
            guard let points = face.contour(ofType: type)?.points, !points.isEmpty else { return nil }
            return (name, points.map { ["x": $0.x, "y": $0.y] })
          })
          return [
            "bounds": ["x": face.frame.origin.x, "y": face.frame.origin.y,
                       "width": face.frame.size.width, "height": face.frame.size.height],
            "landmarks": landmarks,
            "contours": contours
          ]
        }
        promise.resolve([
          "width": image.size.width * image.scale,
          "height": image.size.height * image.scale,
          "faces": outputFaces
        ])
      }
    }

    AsyncFunction("detectLabels") { (uri: String, promise: Promise) in
      let path: String
      if let fileURL = URL(string: uri), fileURL.isFileURL {
        path = fileURL.path
      } else {
        path = uri
      }

      guard let image = UIImage(contentsOfFile: path) else {
        promise.reject("LABEL_IMAGE_INVALID", "Unable to read image.")
        return
      }

      let labeler = self.labelModel()
      let visionImage = VisionImage(image: image)
      visionImage.orientation = image.imageOrientation

      labeler.process(visionImage) { labels, error in
        if let error {
          promise.reject("IMAGE_LABELING_FAILED", error.localizedDescription)
          return
        }

        let outputLabels = (labels ?? [])
          .sorted { $0.confidence > $1.confidence }
          .prefix(8)
          .map { label in
            [
              "text": label.text,
              "confidence": label.confidence,
              "index": label.index
            ] as [String: Any]
          }

        promise.resolve([
          "width": image.size.width * image.scale,
          "height": image.size.height * image.scale,
          "labels": Array(outputLabels)
        ])
      }
    }
  }
}
