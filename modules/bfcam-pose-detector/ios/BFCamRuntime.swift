import ExpoModulesCore
import Foundation
import UIKit
import Photos
import AVFoundation
import ImageIO
import UniformTypeIdentifiers

enum BFCamRuntime {
  static var task: UIBackgroundTaskIdentifier = .invalid
  static func beginExport(_ title: String) -> Bool {
    endExport()
    task = UIApplication.shared.beginBackgroundTask(withName: title) { endExport() }
    return task != .invalid
  }
  static func endExport() {
    if task != .invalid { UIApplication.shared.endBackgroundTask(task); task = .invalid }
  }
  static func url(_ path: String) -> URL { path.hasPrefix("file:") ? URL(string: path)! : URL(fileURLWithPath: path) }
  static func prepareVideoForPhotos(_ uri: String, promise: Promise) {
    guard let source = URL(string: uri), source.isFileURL,
          let session = AVAssetExportSession(asset: AVURLAsset(url: source), presetName: AVAssetExportPresetPassthrough),
          session.supportedFileTypes.contains(.mp4) else {
      promise.resolve(nil)
      return
    }
    let output = source.deletingLastPathComponent().appendingPathComponent("bfcam-video-\(UUID().uuidString).mp4")
    session.outputURL = output
    session.outputFileType = .mp4
    session.exportAsynchronously {
      if session.status == .completed {
        promise.resolve(output.absoluteString)
      } else {
        try? FileManager.default.removeItem(at: output)
        promise.resolve(nil)
      }
    }
  }

  static func saveVideoToAlbum(_ uri: String, promise: Promise) {
    guard let file = URL(string: uri), file.isFileURL,
          FileManager.default.fileExists(atPath: file.path) else {
      promise.reject("VIDEO_MISSING", "找不到待儲存的影片")
      return
    }
    var existingAlbum: PHAssetCollection?
    PHAssetCollection.fetchAssetCollections(with: .album, subtype: .albumRegular, options: nil)
      .enumerateObjects { collection, _, stop in
        if collection.localizedTitle == "BFCam" {
          existingAlbum = collection
          stop.pointee = true
        }
      }
    let album = existingAlbum
    var addedVideo = false
    PHPhotoLibrary.shared().performChanges {
      let collection: PHAssetCollectionChangeRequest
      if let album {
        guard let update = PHAssetCollectionChangeRequest(for: album) else { return }
        collection = update
      } else {
        collection = PHAssetCollectionChangeRequest.creationRequestForAssetCollection(withTitle: "BFCam")
      }
      let video = PHAssetCreationRequest.forAsset()
      video.addResource(with: .video, fileURL: file, options: nil)
      guard let placeholder = video.placeholderForCreatedAsset else { return }
      collection.addAssets([placeholder] as NSArray)
      addedVideo = true
    } completionHandler: { success, error in
      if success && addedVideo {
        promise.resolve(true)
      } else {
        promise.reject(Exception(name: "VIDEO_SAVE_FAILED", description: "無法將影片儲存到 BFCam 相簿", code: "VIDEO_SAVE_FAILED").causedBy(error))
      }
    }
  }

  static func prepareImage(_ uri: String, promise: Promise) {
    let finish: (Data?) -> Void = { data in
      guard let data, let image = UIImage(data: data) else { promise.reject("IMPORT_FAILED", "無法讀取照片"); return }
      do {
        let directory = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        let source = directory.appendingPathComponent("bfcam-source-\(UUID().uuidString).jpg")
        let preview = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("bfcam-preview-\(UUID().uuidString).jpg")
        let format = UIGraphicsImageRendererFormat(); format.scale = 1; format.opaque = true
        let width = image.size.width * image.scale, height = image.size.height * image.scale
        let normalized = UIGraphicsImageRenderer(size: CGSize(width: width, height: height), format: format).image { _ in image.draw(in: CGRect(x: 0, y: 0, width: width, height: height)) }
        guard let jpeg = normalized.jpegData(compressionQuality: 1) else { throw NSError(domain: "BFCam", code: 1) }
        try jpeg.write(to: source)
        do {
          let scale = min(1, 2048 / max(width, height))
          let size = CGSize(width: max(1, (width * scale).rounded()), height: max(1, (height * scale).rounded()))
          let thumb = UIGraphicsImageRenderer(size: size, format: format).image { _ in normalized.draw(in: CGRect(origin: .zero, size: size)) }
          guard let encoded = thumb.jpegData(compressionQuality: 0.9) else { throw NSError(domain: "BFCam", code: 2) }
          try encoded.write(to: preview)
          // Retain source metadata in the private copy; the output defaults to stripping it.
          let temp = FileManager.default.temporaryDirectory.appendingPathComponent("bfcam-metadata-source-\(UUID().uuidString)")
          try data.write(to: temp)
          defer { try? FileManager.default.removeItem(at: temp) }
          _ = try copyMetadata(temp.path, source.path, location: true)
          promise.resolve(["path": source.path, "previewPath": preview.path, "width": width, "height": height])
        } catch { try? FileManager.default.removeItem(at: source); try? FileManager.default.removeItem(at: preview); throw error }
      } catch { promise.reject("IMPORT_FAILED", error.localizedDescription) }
    }
    if uri.hasPrefix("ph://") {
      let identifier = String(uri.dropFirst(5))
      guard let asset = PHAsset.fetchAssets(withLocalIdentifiers: [identifier], options: nil).firstObject else { promise.reject("IMPORT_FAILED", "照片已無法存取"); return }
      let options = PHImageRequestOptions(); options.isNetworkAccessAllowed = true; options.deliveryMode = .highQualityFormat
      PHImageManager.default().requestImageDataAndOrientation(for: asset, options: options) { data, _, _, _ in finish(data) }
    } else { finish(try? Data(contentsOf: url(uri))) }
  }
  static func copyMetadata(_ source: String, _ destination: String, location: Bool) throws -> Bool {
    let sourceURL = url(source), outputURL = url(destination)
    guard let input = CGImageSourceCreateWithURL(sourceURL as CFURL, nil), let encoded = CGImageSourceCreateWithURL(outputURL as CFURL, nil),
      let original = CGImageSourceCopyPropertiesAtIndex(input, 0, nil) as? [String: Any],
      var properties = CGImageSourceCopyPropertiesAtIndex(encoded, 0, nil) as? [String: Any] else { throw NSError(domain: "BFCamMetadata", code: 1) }
    for key in [kCGImagePropertyTIFFDictionary, kCGImagePropertyExifDictionary] { properties[key as String] = original[key as String] }
    properties[kCGImagePropertyGPSDictionary as String] = location ? original[kCGImagePropertyGPSDictionary as String] : nil
    properties[kCGImagePropertyOrientation as String] = 1
    let temporary = outputURL.deletingLastPathComponent().appendingPathComponent("bfcam-metadata-\(UUID().uuidString).jpg")
    defer { try? FileManager.default.removeItem(at: temporary) }
    guard let writer = CGImageDestinationCreateWithURL(temporary as CFURL, UTType.jpeg.identifier as CFString, 1, nil) else { throw NSError(domain: "BFCamMetadata", code: 2) }
    CGImageDestinationAddImageFromSource(writer, encoded, 0, properties as CFDictionary)
    guard CGImageDestinationFinalize(writer) else { throw NSError(domain: "BFCamMetadata", code: 3) }
    _ = try FileManager.default.replaceItemAt(outputURL, withItemAt: temporary)
    return true
  }
}
