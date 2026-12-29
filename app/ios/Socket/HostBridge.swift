import OSLog
import UIKit
import WebKit

let journal = Logger(subsystem: "app.socket.browser", category: "shell")

/// Carries calls and events between the interface page and the shell. Only the interface page's
/// configuration has this handler; web pages never see it.
@MainActor
final class HostBridge: NSObject, WKScriptMessageHandlerWithReply {
    typealias Reply = @MainActor @Sendable (Any?, String?) -> Void

    weak var shell: ShellController?
    private weak var interface: WKWebView?
    private var events: [(key: String?, message: [Any])] = []
    private var flushIsScheduled = false

    func install(in controller: WKUserContentController) {
        guard let url = Bundle.main.url(forResource: "host", withExtension: "js"),
              let source = try? String(contentsOf: url, encoding: .utf8) else {
            fatalError("host.js is missing from the app")
        }
        controller.addUserScript(WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: true))
        controller.addScriptMessageHandler(self, contentWorld: .page, name: "socket")
    }

    func attach(to interface: WKWebView) {
        self.interface = interface
    }

    @objc(userContentController:didReceiveScriptMessage:replyHandler:)
    func userContentController(
        _ userContentController: WKUserContentController,
        didReceive message: WKScriptMessage,
        replyHandler: @escaping @MainActor @Sendable (Any?, String?) -> Void
    ) {
        guard message.frameInfo.isMainFrame, message.webView === interface, let shell,
              let text = message.body as? String,
              let call = try? JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any],
              let method = call["method"] as? String else {
            replyHandler(nil, "Bad call")
            return
        }
        shell.handle(method, HostArguments(list: call["args"] as? [Any] ?? []), replyHandler)
    }

    /// Queues an event. A queued event with the same `key` is replaced when it is the latest one,
    /// so fast streams (scrolling, progress) send one update per frame.
    func emit(_ event: String, _ payload: [String: Any], key: String? = nil) {
        if let key, let last = events.last, last.key == key { events.removeLast() }
        events.append((key: key, message: [event, payload]))
        guard !flushIsScheduled else { return }
        flushIsScheduled = true
        Task { @MainActor [weak self] in
            if key != nil { try? await Task.sleep(for: .milliseconds(8)) }
            self?.flush()
        }
    }

    func dropEvents() {
        events.removeAll()
    }

    private func flush() {
        flushIsScheduled = false
        let batch = events.map { $0.message }
        events.removeAll()
        guard let interface, !batch.isEmpty, JSONSerialization.isValidJSONObject(batch),
              let data = try? JSONSerialization.data(withJSONObject: batch) else { return }
        let json = String(decoding: data, as: UTF8.self)
        interface.evaluateJavaScript("window.__socketEmit?.(\(json)); null", completionHandler: nil)
    }
}

/// Positional arguments of one host call.
struct HostArguments {
    let list: [Any]

    subscript(index: Int) -> Any? {
        list.indices.contains(index) ? list[index] : nil
    }

    func string(_ index: Int) throws -> String {
        guard let value = self[index] as? String else { throw HostError("Argument \(index + 1) must be text") }
        return value
    }

    func object(_ index: Int) -> [String: Any] {
        self[index] as? [String: Any] ?? [:]
    }

    func webURL(_ index: Int) throws -> URL {
        guard let url = URL(string: try string(index)), url.isWeb else {
            throw HostError("Only http and https addresses can be opened")
        }
        return url
    }
}

extension URL {
    var isWeb: Bool {
        let scheme = self.scheme?.lowercased()
        return scheme == "http" || scheme == "https"
    }
}
