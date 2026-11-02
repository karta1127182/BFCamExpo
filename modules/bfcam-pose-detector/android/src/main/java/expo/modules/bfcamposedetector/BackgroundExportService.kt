package expo.modules.bfcamposedetector

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.os.Build
import android.os.IBinder

class BackgroundExportService : Service() {
  companion object {
    const val CHANNEL_ID = "bfcam_export"
    const val NOTIFICATION_ID = 4107
    const val EXTRA_TITLE = "title"
  }

  override fun onCreate() {
    super.onCreate()
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      val manager = getSystemService(NotificationManager::class.java)
      manager.createNotificationChannel(NotificationChannel(CHANNEL_ID, "照片輸出", NotificationManager.IMPORTANCE_LOW).apply {
        description = "讓照片在 App 切到背景時繼續輸出"
        setShowBadge(false)
      })
    }
  }

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    val title = intent?.getStringExtra(EXTRA_TITLE)?.takeIf { it.isNotBlank() } ?: "正在輸出照片"
    val notification = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      Notification.Builder(this, CHANNEL_ID)
    } else {
      @Suppress("DEPRECATION") Notification.Builder(this)
    }.setContentTitle(title)
      .setContentText("可切回 BFCam 查看進度或取消")
      .setSmallIcon(applicationInfo.icon)
      .setOngoing(true)
      .setCategory(Notification.CATEGORY_PROGRESS)
      .build()
    startForeground(NOTIFICATION_ID, notification)
    return START_NOT_STICKY
  }

  override fun onBind(intent: Intent?): IBinder? = null
}
