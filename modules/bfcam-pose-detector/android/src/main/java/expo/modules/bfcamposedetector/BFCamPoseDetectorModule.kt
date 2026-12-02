package expo.modules.bfcamposedetector

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.face.FaceContour
import com.google.mlkit.vision.face.FaceDetection
import com.google.mlkit.vision.face.FaceDetectorOptions
import com.google.mlkit.vision.face.FaceLandmark
import com.google.mlkit.vision.pose.PoseLandmark
import com.google.mlkit.vision.pose.PoseDetection
import com.google.mlkit.vision.pose.defaults.PoseDetectorOptions
import com.google.mlkit.vision.label.ImageLabeling
import com.google.mlkit.vision.label.defaults.ImageLabelerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class BFCamPoseDetectorModule : Module() {
  private val poseClient = lazy { PoseDetection.getClient(
          PoseDetectorOptions.Builder()
            .setDetectorMode(PoseDetectorOptions.SINGLE_IMAGE_MODE)
            .build()
        ) }
  private val faceClient = lazy { FaceDetection.getClient(
          FaceDetectorOptions.Builder()
            .setPerformanceMode(FaceDetectorOptions.PERFORMANCE_MODE_ACCURATE)
            .setLandmarkMode(FaceDetectorOptions.LANDMARK_MODE_ALL)
            .setContourMode(FaceDetectorOptions.CONTOUR_MODE_ALL)
            .setMinFaceSize(0.08f)
            .build()
        ) }
  private val labelClient = lazy { ImageLabeling.getClient(
          ImageLabelerOptions.Builder()
            .setConfidenceThreshold(0.55f)
            .build()
        ) }
  private val objectClient = lazy { com.google.mlkit.vision.objects.ObjectDetection.getClient(com.google.mlkit.vision.objects.defaults.ObjectDetectorOptions.Builder().setDetectorMode(com.google.mlkit.vision.objects.defaults.ObjectDetectorOptions.SINGLE_IMAGE_MODE).enableMultipleObjects().enableClassification().build()) }

  override fun definition() = ModuleDefinition {
    Name("BFCamPoseDetector")
    Constants("closedTesting" to BuildConfig.CLOSED_TESTING)
    AsyncFunction("scheduleTrialReminder") { due: Double, expiry: Double, body: String, title: String, promise: Promise ->
      val context = appContext.reactContext ?: error("Context unavailable")
      BFCamTrialReminder.schedule(context, due, expiry, body, title, promise)
    }
    AsyncFunction("cancelTrialReminder") { promise: Promise ->
      val context = appContext.reactContext ?: error("Context unavailable")
      BFCamTrialReminder.cancel(context, promise)
    }
    AsyncFunction("detectObjects") { uri: String, promise: Promise ->
      try {
        val context = appContext.reactContext ?: error("Context unavailable")
        val image = InputImage.fromFilePath(context, Uri.parse(uri))
        val detector = objectClient.value
        detector.process(image).addOnSuccessListener { objects ->

            val rotated = image.rotationDegrees % 180 != 0
            val width = (if (rotated) image.height else image.width).toDouble()
            val height = (if (rotated) image.width else image.height).toDouble()
            promise.resolve(objects.map { item ->
              mapOf("x" to item.boundingBox.left / width, "y" to item.boundingBox.top / height, "width" to item.boundingBox.width() / width, "height" to item.boundingBox.height() / height, "labels" to item.labels.map { mapOf("text" to it.text, "confidence" to it.confidence.toDouble()) })
            })

        }.addOnFailureListener { error -> promise.reject("OBJECT_FAILED", "無法定位餐點", error) }
      } catch (error: Exception) {promise.reject("OBJECT_FAILED", "無法定位餐點", error)}
    }

    AsyncFunction("copyMetadata") { source: String, destination: String, location: Boolean ->
      BFCamRuntime.copyMetadata(source, destination, location)
    }
    AsyncFunction("beginExport") { title: String ->
      val context = appContext.reactContext ?: error("Context unavailable")
      val intent = android.content.Intent(context, BackgroundExportService::class.java).putExtra(BackgroundExportService.EXTRA_TITLE, title)
      if (android.os.Build.VERSION.SDK_INT >= 26) context.startForegroundService(intent) else context.startService(intent)
      true
    }
    AsyncFunction("endExport") {
      appContext.reactContext?.stopService(android.content.Intent(appContext.reactContext, BackgroundExportService::class.java)) ?: false
    }
    AsyncFunction("prepareImage") { uri: String ->
      BFCamRuntime.prepareImage(appContext.reactContext ?: error("Context unavailable"), uri)
    }
    AsyncFunction("stopLevel") { BFCamRuntime.stopLevel(); true }
    AsyncFunction("levelAngle") { BFCamRuntime.levelAngle(appContext.reactContext ?: error("Context unavailable")) }
    OnDestroy { if (poseClient.isInitialized()) poseClient.value.close(); if (faceClient.isInitialized()) faceClient.value.close(); if (labelClient.isInitialized()) labelClient.value.close(); if (objectClient.isInitialized()) objectClient.value.close(); BFCamRuntime.stopLevel(); appContext.reactContext?.let { it.stopService(android.content.Intent(it, BackgroundExportService::class.java)) } }


    AsyncFunction("detect") { uri: String, promise: Promise ->
      val context = appContext.reactContext

      if (context == null) {
        promise.reject(
          "POSE_CONTEXT_UNAVAILABLE",
          "Android context is unavailable.",
          null
        )
        return@AsyncFunction
      }

      try {
        val image = InputImage.fromFilePath(context, Uri.parse(uri))
        val detector = poseClient.value
        val landmarkNames = mapOf(
          PoseLandmark.NOSE to "nose",
          PoseLandmark.LEFT_SHOULDER to "leftShoulder",
          PoseLandmark.RIGHT_SHOULDER to "rightShoulder",
          PoseLandmark.LEFT_ELBOW to "leftElbow",
          PoseLandmark.RIGHT_ELBOW to "rightElbow",
          PoseLandmark.LEFT_WRIST to "leftWrist",
          PoseLandmark.RIGHT_WRIST to "rightWrist",
          PoseLandmark.LEFT_HIP to "leftHip",
          PoseLandmark.RIGHT_HIP to "rightHip",
          PoseLandmark.LEFT_KNEE to "leftKnee",
          PoseLandmark.RIGHT_KNEE to "rightKnee",
          PoseLandmark.LEFT_ANKLE to "leftAnkle",
          PoseLandmark.RIGHT_ANKLE to "rightAnkle"
        )

        detector.process(image)
          .addOnSuccessListener { pose ->

              val landmarks = landmarkNames.mapNotNull { (type, name) ->
                pose.getPoseLandmark(type)?.let { point ->
                  mapOf(
                    "name" to name,
                    "x" to point.position.x.toDouble(),
                    "y" to point.position.y.toDouble(),
                    "z" to point.position3D.z.toDouble(),
                    "confidence" to point.inFrameLikelihood.toDouble()
                  )
                }
              }

              promise.resolve(
                mapOf(
                  "width" to image.width,
                  "height" to image.height,
                  "landmarks" to landmarks
                )
              )

          }
          .addOnFailureListener { error ->
            promise.reject(
              "POSE_DETECTION_FAILED",
              error.message ?: "Pose detection failed.",
              error
            )
          }
      } catch (error: Exception) {
        promise.reject(
          "POSE_IMAGE_INVALID",
          error.message ?: "Unable to read image.",
          error
        )
      }
    }

    AsyncFunction("detectFaces") { uri: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("FACE_CONTEXT_UNAVAILABLE", "Android context is unavailable.", null)
        return@AsyncFunction
      }

      try {
        val image = InputImage.fromFilePath(context, Uri.parse(uri))
        val detector = faceClient.value
        val landmarks = mapOf(
          "LEFT_EYE" to FaceLandmark.LEFT_EYE,
          "RIGHT_EYE" to FaceLandmark.RIGHT_EYE,
          "NOSE_BASE" to FaceLandmark.NOSE_BASE,
          "MOUTH_LEFT" to FaceLandmark.MOUTH_LEFT,
          "MOUTH_RIGHT" to FaceLandmark.MOUTH_RIGHT,
          "MOUTH_BOTTOM" to FaceLandmark.MOUTH_BOTTOM
        )
        val contours = mapOf(
          "FACE" to FaceContour.FACE,
          "LEFT_EYE" to FaceContour.LEFT_EYE,
          "RIGHT_EYE" to FaceContour.RIGHT_EYE,
          "LEFT_EYEBROW_TOP" to FaceContour.LEFT_EYEBROW_TOP,
          "LEFT_EYEBROW_BOTTOM" to FaceContour.LEFT_EYEBROW_BOTTOM,
          "RIGHT_EYEBROW_TOP" to FaceContour.RIGHT_EYEBROW_TOP,
          "RIGHT_EYEBROW_BOTTOM" to FaceContour.RIGHT_EYEBROW_BOTTOM,
          "UPPER_LIP_TOP" to FaceContour.UPPER_LIP_TOP,
          "UPPER_LIP_BOTTOM" to FaceContour.UPPER_LIP_BOTTOM,
          "LOWER_LIP_TOP" to FaceContour.LOWER_LIP_TOP,
          "LOWER_LIP_BOTTOM" to FaceContour.LOWER_LIP_BOTTOM,
          "NOSE_BRIDGE" to FaceContour.NOSE_BRIDGE,
          "NOSE_BOTTOM" to FaceContour.NOSE_BOTTOM
        )

        detector.process(image)
          .addOnSuccessListener { faces ->

              promise.resolve(mapOf(
                "width" to image.width,
                "height" to image.height,
                "faces" to faces.map { face ->
                  val box = face.boundingBox
                  mapOf(
                    "bounds" to mapOf(
                      "x" to box.left.toDouble(),
                      "y" to box.top.toDouble(),
                      "width" to box.width().toDouble(),
                      "height" to box.height().toDouble()
                    ),
                    "landmarks" to landmarks.mapNotNull { (name, type) ->
                      face.getLandmark(type)?.position?.let { name to mapOf("x" to it.x.toDouble(), "y" to it.y.toDouble()) }
                    }.toMap(),
                    "contours" to contours.mapNotNull { (name, type) ->
                      face.getContour(type)?.points?.takeIf { it.isNotEmpty() }?.let { points ->
                        name to points.map { mapOf("x" to it.x.toDouble(), "y" to it.y.toDouble()) }
                      }
                    }.toMap()
                  )
                }
              ))

          }
          .addOnFailureListener { error ->
            promise.reject("FACE_DETECTION_FAILED", error.message ?: "Face detection failed.", error)
          }
      } catch (error: Exception) {
        promise.reject("FACE_IMAGE_INVALID", error.message ?: "Unable to read image.", error)
      }
    }

    AsyncFunction("detectLabels") { uri: String, promise: Promise ->
      val context = appContext.reactContext
      if (context == null) {
        promise.reject("LABEL_CONTEXT_UNAVAILABLE", "Android context is unavailable.", null)
        return@AsyncFunction
      }

      try {
        val image = InputImage.fromFilePath(context, Uri.parse(uri))
        val labeler = labelClient.value

        labeler.process(image)
          .addOnSuccessListener { labels ->

              promise.resolve(
                mapOf(
                  "width" to image.width,
                  "height" to image.height,
                  "labels" to labels
                    .sortedByDescending { it.confidence }
                    .take(8)
                    .map { label ->
                      mapOf(
                        "text" to label.text,
                        "confidence" to label.confidence.toDouble(),
                        "index" to label.index
                      )
                    }
                )
              )

          }
          .addOnFailureListener { error ->
            promise.reject("IMAGE_LABELING_FAILED", error.message ?: "Image labeling failed.", error)
          }
      } catch (error: Exception) {
        promise.reject("LABEL_IMAGE_INVALID", error.message ?: "Unable to read image.", error)
      }
    }
  }
}
