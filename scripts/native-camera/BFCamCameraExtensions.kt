package expo.modules.camera

import android.annotation.SuppressLint
import android.hardware.camera2.CameraCharacteristics
import androidx.camera.camera2.interop.Camera2CameraInfo
import androidx.camera.core.CameraSelector
import androidx.camera.core.FocusMeteringAction
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.view.PreviewView
import androidx.core.content.ContextCompat
import expo.modules.kotlin.Promise
import java.util.concurrent.TimeUnit

@SuppressLint("UnsafeOptInUsageError")
fun ExpoCameraView.bfcamCapabilities(): Map<String, Any?> {
  val active = camera ?: error("相機尚未就緒。")
  val provider = ProcessCameraProvider.getInstance(context).get()
  val selector = if (lensFacing.mapToCharacteristic() == CameraSelector.LENS_FACING_BACK) CameraSelector.DEFAULT_BACK_CAMERA else CameraSelector.DEFAULT_FRONT_CAMERA
  val infos = selector.filter(provider.availableCameraInfos)
  val main = infos.firstOrNull() ?: active.cameraInfo
  fun focal(info: androidx.camera.core.CameraInfo): Double? {
    val camera2 = Camera2CameraInfo.from(info)
    val sensor = camera2.getCameraCharacteristic(CameraCharacteristics.SENSOR_INFO_PHYSICAL_SIZE) ?: return null
    val lens = camera2.getCameraCharacteristic(CameraCharacteristics.LENS_INFO_AVAILABLE_FOCAL_LENGTHS)?.minOrNull() ?: return null
    return if (sensor.width > 0 && lens > 0) lens.toDouble() / sensor.width else null
  }
  val baseFocal = focal(main)
  val ultra = if (lensFacing.mapToCharacteristic() == CameraSelector.LENS_FACING_BACK && baseFocal != null) {
    infos.filter { (focal(it) ?: Double.MAX_VALUE) < baseFocal * .9 }.minByOrNull { focal(it) ?: Double.MAX_VALUE }
  } else null
  val state = active.cameraInfo.zoomState.value ?: error("鏡頭倍率尚未就緒。")
  // Capability detection must not depend on the first preview frame having arrived.
  val point = androidx.camera.core.SurfaceOrientedMeteringPointFactory(1f, 1f).createPoint(.5f, .5f)
  val focus = active.cameraInfo.isFocusMeteringSupported(FocusMeteringAction.Builder(point, FocusMeteringAction.FLAG_AF).build())
  return mapOf(
    "previewFrames" to true,
    "minimum" to state.minZoomRatio.toDouble(),
    "maximum" to state.maxZoomRatio.toDouble(),
    "displayFactor" to (baseFocal?.let { base -> focal(active.cameraInfo)?.div(base) } ?: 1.0),
    "mainLens" to Camera2CameraInfo.from(main).cameraId,
    "ultraWideLens" to ultra?.let { Camera2CameraInfo.from(it).cameraId },
    "hasFlash" to active.cameraInfo.hasFlashUnit(),
    "focusSupported" to focus,
    "minimumExposure" to active.cameraInfo.exposureState.exposureCompensationRange.lower * active.cameraInfo.exposureState.exposureCompensationStep.toDouble(),
    "maximumExposure" to active.cameraInfo.exposureState.exposureCompensationRange.upper * active.cameraInfo.exposureState.exposureCompensationStep.toDouble()
  )
}

@SuppressLint("UnsafeOptInUsageError")
fun ExpoCameraView.bfcamFocus(x: Double, y: Double, promise: Promise, locked: Boolean = false) {
  val active = camera
  val preview = (0 until childCount).map { getChildAt(it) }.filterIsInstance<PreviewView>().firstOrNull()
  if (active == null || preview == null || !x.isFinite() || !y.isFinite() || preview.width == 0 || preview.height == 0) {
    promise.resolve(false)
    return
  }
  // PreviewView accounts for center crop, device rotation and front-camera mirroring.
  val point = preview.meteringPointFactory.createPoint((x.coerceIn(0.0, 1.0) * preview.width).toFloat(), (y.coerceIn(0.0, 1.0) * preview.height).toFloat())
  val builder = FocusMeteringAction.Builder(point, FocusMeteringAction.FLAG_AF or FocusMeteringAction.FLAG_AE)
  if (locked) builder.disableAutoCancel() else builder.setAutoCancelDuration(3, TimeUnit.SECONDS)
  val action = builder.build()
  if (!active.cameraInfo.isFocusMeteringSupported(action)) {
    promise.resolve(false)
    return
  }
  androidx.camera.camera2.interop.Camera2CameraControl.from(active.cameraControl).setCaptureRequestOptions(
    androidx.camera.camera2.interop.CaptureRequestOptions.Builder().setCaptureRequestOption(android.hardware.camera2.CaptureRequest.CONTROL_AE_LOCK, locked).build()
  )
  val future = active.cameraControl.startFocusAndMetering(action)
  future.addListener({
    try { promise.resolve(future.get().isFocusSuccessful) }
    catch (error: Exception) { promise.reject("BFCAM_FOCUS_FAILED", "對焦中斷，請再點一次。", error) }
  }, ContextCompat.getMainExecutor(context))
}

fun ExpoCameraView.bfcamExposure(ev: Double): Boolean {
  require(ev.isFinite())
  val active = camera ?: return false
  val state = active.cameraInfo.exposureState
  if (!state.isExposureCompensationSupported) return false
  val step = state.exposureCompensationStep.toDouble()
  if (step <= 0) return false
  active.cameraControl.setExposureCompensationIndex(kotlin.math.round(ev / step).toInt().coerceIn(state.exposureCompensationRange.lower, state.exposureCompensationRange.upper))
  return true
}

fun ExpoCameraView.bfcamPreview(): String? {
  val preview = (0 until childCount).map { getChildAt(it) }.filterIsInstance<PreviewView>().firstOrNull() ?: return null
  val bitmap = preview.bitmap ?: return null
  try {
    val scale = minOf(1.0, 1024.0 / maxOf(bitmap.width, bitmap.height))
    val resized = android.graphics.Bitmap.createScaledBitmap(bitmap, maxOf(1,(bitmap.width*scale).toInt()),maxOf(1,(bitmap.height*scale).toInt()),true)
    val file = java.io.File(context.cacheDir,"bfcam-preview-analysis-${java.util.UUID.randomUUID()}.jpg")
    try {
      file.outputStream().use { check(resized.compress(android.graphics.Bitmap.CompressFormat.JPEG,80,it)) }
      return android.net.Uri.fromFile(file).toString()
    } catch(error: Exception) {file.delete();throw error}
    finally {if(resized !== bitmap)resized.recycle()}
  } finally {bitmap.recycle()}
}
