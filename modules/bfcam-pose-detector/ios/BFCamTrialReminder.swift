import ExpoModulesCore
import UserNotifications

enum BFCamTrialReminder {
  static let identifier = "bfcam-pro-trial"
  static func schedule(_ due: Double, expiry: Double, body: String, title: String, promise: Promise) {
    let interval = due / 1000 - Date().timeIntervalSince1970
    guard due.isFinite, expiry.isFinite, interval > 0, expiry > due else { promise.resolve(false); return }
    let center = UNUserNotificationCenter.current()
    center.requestAuthorization(options: [.alert, .sound]) { granted, error in
      if let error { promise.reject("REMINDER_PERMISSION", error.localizedDescription); return }
      guard granted else { promise.resolve(false); return }
      let content = UNMutableNotificationContent()
      content.title = title; content.body = body; content.sound = .default
      let request = UNNotificationRequest(identifier: identifier, content: content,
        trigger: UNTimeIntervalNotificationTrigger(timeInterval: interval, repeats: false))
      center.add(request) { error in
        if let error { promise.reject("REMINDER_FAILED", error.localizedDescription) }
        else { promise.resolve(true) }
      }
    }
  }
  static func cancel() {
    let center = UNUserNotificationCenter.current()
    center.removePendingNotificationRequests(withIdentifiers: [identifier])
    center.removeDeliveredNotifications(withIdentifiers: [identifier])
  }
}
