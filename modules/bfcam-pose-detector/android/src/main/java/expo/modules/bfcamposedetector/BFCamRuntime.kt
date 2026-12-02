package expo.modules.bfcamposedetector

import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.media.ExifInterface
import android.net.Uri
import java.io.File
import java.util.UUID

object BFCamRuntime {
  private fun path(uri: String) = if (uri.startsWith("file:")) Uri.parse(uri).path!! else uri
  fun copyMetadata(source: String, destination: String, location: Boolean): Boolean {
    val from = ExifInterface(path(source)); val to = ExifInterface(path(destination))
    val safe = listOf("DateTime", "DateTimeOriginal", "DateTimeDigitized", "Make", "Model", "FNumber", "ExposureTime", "ISOSpeedRatings", "FocalLength", "WhiteBalance", "Flash")
    val gps = listOf("GPSLatitude", "GPSLatitudeRef", "GPSLongitude", "GPSLongitudeRef", "GPSAltitude", "GPSAltitudeRef", "GPSTimeStamp", "GPSDateStamp")
    (safe + gps).forEach { tag -> to.setAttribute(tag, if (tag in safe || location) from.getAttribute(tag) else null) }
    to.setAttribute(ExifInterface.TAG_ORIENTATION, "1"); to.saveAttributes(); return true
  }
  fun prepareImage(context: Context, uri: String): Map<String, Any> {
    // Own a local original so limited-access content URIs never enter Skia or a draft.
    val original = File(context.filesDir, "bfcam-source-${UUID.randomUUID()}.jpg")
    val preview = File(context.cacheDir, "bfcam-preview-${UUID.randomUUID()}.jpg")
    try {
      val input = if (uri.startsWith("content:")) context.contentResolver.openInputStream(Uri.parse(uri)) else File(path(uri)).inputStream()
      input?.use { stream -> original.outputStream().use { stream.copyTo(it) } } ?: error("無法讀取照片")
      // Normalize orientation/HEIC once; source-space coordinates and Skia use these exact pixels.
      val sourceExif = ExifInterface(original.path)
      val sourceBounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(original.path, sourceBounds)
      if (sourceExif.getAttributeInt(ExifInterface.TAG_ORIENTATION, 1) != 1 || sourceBounds.outMimeType != "image/jpeg") {
      val raw = BitmapFactory.decodeFile(original.path) ?: error("無法解碼照片")
      val transform = android.graphics.Matrix()
      when (sourceExif.getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)) {
        2 -> transform.setScale(-1f, 1f)
        3 -> transform.setRotate(180f)
        4 -> transform.setScale(1f, -1f)
        5 -> { transform.setRotate(90f); transform.postScale(-1f, 1f) }
        6 -> transform.setRotate(90f)
        7 -> { transform.setRotate(270f); transform.postScale(-1f, 1f) }
        8 -> transform.setRotate(270f)
      }
      val normalizedFile = File(context.cacheDir, "bfcam-normalize-${UUID.randomUUID()}.jpg")
      try {
        val oriented = Bitmap.createBitmap(raw, 0, 0, raw.width, raw.height, transform, true)
        try { normalizedFile.outputStream().use { check(oriented.compress(Bitmap.CompressFormat.JPEG, 100, it)) } }
        finally { if (oriented !== raw) oriented.recycle() }
        copyMetadata(original.path, normalizedFile.path, true)
        normalizedFile.copyTo(original, overwrite = true)
      } finally { raw.recycle(); normalizedFile.delete() }
      }
      val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
      BitmapFactory.decodeFile(original.path, bounds)
      require(bounds.outWidth > 0 && bounds.outHeight > 0) { "無法解碼照片" }
      val exif = ExifInterface(original.path)
      val orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, 1)
      val swapped = orientation in 5..8
      val width = if (swapped) bounds.outHeight else bounds.outWidth
      val height = if (swapped) bounds.outWidth else bounds.outHeight
      var sample = 1
      while (maxOf(width, height) / (sample * 2) >= 2048) sample *= 2
      val bitmap = BitmapFactory.decodeFile(original.path, BitmapFactory.Options().apply { inSampleSize = sample }) ?: error("無法建立預覽")
      try {
        val matrix = android.graphics.Matrix()
        when (orientation) {
          2 -> matrix.setScale(-1f, 1f)
          3 -> matrix.setRotate(180f)
          4 -> matrix.setScale(1f, -1f)
          5 -> { matrix.setRotate(90f); matrix.postScale(-1f, 1f) }
          6 -> matrix.setRotate(90f)
          7 -> { matrix.setRotate(270f); matrix.postScale(-1f, 1f) }
          8 -> matrix.setRotate(270f)
        }
        val oriented = Bitmap.createBitmap(bitmap, 0, 0, bitmap.width, bitmap.height, matrix, true)
        try {
          val scale = minOf(1.0, 2048.0 / maxOf(oriented.width, oriented.height))
          val resized = Bitmap.createScaledBitmap(oriented, maxOf(1, (oriented.width * scale).toInt()), maxOf(1, (oriented.height * scale).toInt()), true)
          try { preview.outputStream().use { check(resized.compress(Bitmap.CompressFormat.JPEG, 90, it)) } }
          finally { if (resized !== oriented) resized.recycle() }
        } finally { if (oriented !== bitmap) oriented.recycle() }
      } finally { bitmap.recycle() }
      return mapOf("path" to original.path, "previewPath" to preview.path, "width" to width, "height" to height)
    } catch (error: Exception) { original.delete(); preview.delete(); throw error }
  }
  @Volatile private var angle: Double? = null
  private var manager: SensorManager? = null
  private val listener = object : SensorEventListener {
    override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
    override fun onSensorChanged(event: SensorEvent) {
      // The app locks its camera UI to portrait.
      angle = Math.toDegrees(kotlin.math.atan2(-event.values[0].toDouble(), event.values[1].toDouble()))
    }
  }
  fun levelAngle(context: Context): Double? {
    if (manager == null) {
      manager = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
      manager?.getDefaultSensor(Sensor.TYPE_ACCELEROMETER)?.let { manager?.registerListener(listener, it, SensorManager.SENSOR_DELAY_UI) }
    }
    return angle
  }
  fun stopLevel() { manager?.unregisterListener(listener); manager = null; angle = null }
}
