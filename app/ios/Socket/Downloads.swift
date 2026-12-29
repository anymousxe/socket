import UIKit
import WebKit

/// Asks before saving, puts files in Files > Socket > Downloads, then offers the share sheet.
@MainActor
final class Downloads: NSObject, WKDownloadDelegate {
    weak var presenter: Presenter?
    private var running: [ObjectIdentifier: Item] = [:]

    private final class Item {
        let download: WKDownload
        weak var page: WebKitPage?
        var file: URL?

        init(download: WKDownload, page: WebKitPage) {
            self.download = download
            self.page = page
        }
    }

    func begin(_ download: WKDownload, from page: WebKitPage) {
        running[ObjectIdentifier(download)] = Item(download: download, page: page)
        download.delegate = self
    }

    @objc(download:decideDestinationUsingResponse:suggestedFilename:completionHandler:)
    func download(
        _ download: WKDownload,
        decideDestinationUsing response: URLResponse,
        suggestedFilename: String,
        completionHandler: @escaping @MainActor @Sendable (URL?) -> Void
    ) {
        guard let item = running[ObjectIdentifier(download)], let page = item.page else {
            completionHandler(nil)
            return
        }
        let refuse = { [weak self] in
            self?.running[ObjectIdentifier(download)] = nil
            completionHandler(nil)
        }
        let name = Self.safeName(suggestedFilename)
        var detail = response.url?.host() ?? ""
        if response.expectedContentLength > 0 {
            let size = ByteCountFormatter.string(fromByteCount: response.expectedContentLength, countStyle: .file)
            detail = detail.isEmpty ? size : "\(size) from \(detail)"
        }
        let alert = UIAlertController(title: "Download \(name)?", message: detail, preferredStyle: .alert)
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in refuse() })
        alert.addAction(UIAlertAction(title: "Download", style: .default) { _ in
            let file = Self.freeFile(named: name)
            item.file = file
            completionHandler(file)
        })
        if presenter?.present(alert, for: page) != true { refuse() }
    }

    func downloadDidFinish(_ download: WKDownload) {
        guard let item = running.removeValue(forKey: ObjectIdentifier(download)), let file = item.file else { return }
        UINotificationFeedbackGenerator().notificationOccurred(.success)
        _ = presenter?.present(UIActivityViewController(activityItems: [file], applicationActivities: nil), for: nil)
    }

    @objc(download:didFailWithError:resumeData:)
    func download(_ download: WKDownload, didFailWithError error: any Error, resumeData: Data?) {
        // Without a file the user said no, so there is nothing to report.
        guard let item = running.removeValue(forKey: ObjectIdentifier(download)), let file = item.file else { return }
        let alert = UIAlertController(
            title: "Could not download \(file.lastPathComponent)",
            message: error.localizedDescription,
            preferredStyle: .alert
        )
        alert.addAction(UIAlertAction(title: "OK", style: .default))
        _ = presenter?.present(alert, for: nil)
    }

    private static func safeName(_ suggested: String) -> String {
        let unsafe = CharacterSet(charactersIn: "/\\:").union(.controlCharacters).union(.newlines)
        let clean = suggested.components(separatedBy: unsafe).joined(separator: "-")
        let visible = String(clean.drop(while: { $0 == "." || $0 == " " }))
        let ending = (visible as NSString).pathExtension
        let stem = (visible as NSString).deletingPathExtension
        let shortStem = stem.isEmpty ? "download" : String(stem.prefix(80))
        return ending.isEmpty ? shortStem : "\(shortStem).\(ending.prefix(12))"
    }

    private static func freeFile(named name: String) -> URL {
        let folder = URL.documentsDirectory.appending(path: "Downloads", directoryHint: .isDirectory)
        try? FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        let stem = (name as NSString).deletingPathExtension
        let ending = (name as NSString).pathExtension
        var file = folder.appending(path: name)
        var number = 2
        while FileManager.default.fileExists(atPath: file.path(percentEncoded: false)) {
            file = folder.appending(path: ending.isEmpty ? "\(stem) \(number)" : "\(stem) \(number).\(ending)")
            number += 1
        }
        return file
    }
}
