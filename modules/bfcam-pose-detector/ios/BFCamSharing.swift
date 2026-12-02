import ExpoModulesCore
import UIKit

enum BFCamSharing {
  static func share(_ uri: String, promise: Promise) {
    guard let url = URL(string: uri), url.isFileURL,
          FileManager.default.fileExists(atPath: url.path) else {
      promise.reject("SHARE_FILE_INVALID", "無法讀取分享照片。")
      return
    }
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }
    guard let window = scenes.filter({ $0.activationState == .foregroundActive })
      .flatMap({ $0.windows }).first(where: { $0.isKeyWindow }),
      var presenter = window.rootViewController else {
      promise.reject("SHARE_UNAVAILABLE", "目前無法開啟分享畫面。")
      return
    }
    while let presented = presenter.presentedViewController { presenter = presented }
    let controller = UIActivityViewController(activityItems: [url], applicationActivities: nil)
    controller.completionWithItemsHandler = { _, completed, _, error in
      if let error { promise.reject("SHARE_FAILED", error.localizedDescription) }
      else { promise.resolve(completed) }
    }
    if let popover = controller.popoverPresentationController {
      popover.sourceView = presenter.view
      popover.sourceRect = CGRect(x: presenter.view.bounds.midX, y: presenter.view.bounds.midY, width: 1, height: 1)
      popover.permittedArrowDirections = []
    }
    presenter.present(controller, animated: true)
  }
}
