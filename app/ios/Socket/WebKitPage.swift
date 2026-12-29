import Combine
import UIKit
import WebKit

/// One web page in one WKWebView. It has no message handlers: pages cannot talk to the shell.
@MainActor
final class WebKitPage: NSObject, Page {
    var onEvent: ((PageEvent) -> Void)?
    var view: UIView { webView }
    var isTouched: Bool { webView.scrollView.isTracking }

    private let webView: WKWebView
    private weak var engine: WebKitEngine?
    private var observers: Set<AnyCancellable> = []

    /// Address the interface asked for, until that load commits. The interface already has it in
    /// its history, so whatever the load ends on replaces it.
    private var requested: String?
    private var isProvisional = false
    private var failedURL: URL?
    private var lastURL = ""
    private var lastItem: WKBackForwardListItem?

    private var blockedCount = 0
    private var appliedBreakers: Breakers?
    private var appliedGeneration = -1

    private var isPulling = false
    private var lastScroll = 0.0

    private var dialogCount = 0
    private var dialogsAreMuted = false

    init(engine: WebKitEngine, configuration: WKWebViewConfiguration) {
        self.engine = engine
        webView = WKWebView(frame: .zero, configuration: configuration)
        super.init()
        webView.navigationDelegate = self
        webView.uiDelegate = self
        webView.scrollView.delegate = self
        webView.scrollView.alwaysBounceVertical = true
        webView.allowsBackForwardNavigationGestures = true
        observe()
    }

    // MARK: Page

    func load(_ url: URL) {
        expect(url)
        webView.load(URLRequest(url: url))
    }

    func restore(_ state: Any, url: URL) {
        expect(url)
        webView.interactionState = state
        if webView.backForwardList.currentItem == nil { webView.load(URLRequest(url: url)) }
    }

    func savedState() -> Any? {
        webView.interactionState
    }

    func goBack() {
        requested = nil
        webView.goBack()
    }

    func goForward() {
        requested = nil
        webView.goForward()
    }

    func reload() {
        if let failedURL {
            load(failedURL)
        } else {
            webView.reload()
        }
    }

    func stop() {
        webView.stopLoading()
    }

    func snapshot(_ done: @escaping (UIImage?) -> Void) {
        guard webView.bounds.width > 0, webView.bounds.height > 0 else {
            done(nil)
            return
        }
        let finish = Once<UIImage?>(done)
        webView.takeSnapshot(with: WKSnapshotConfiguration()) { image, _ in finish.fire(image) }
        finish.fire(nil, after: 1)
    }

    func evaluate(_ source: String, _ done: @escaping (Result<Any, Error>) -> Void) {
        // Errors thrown while running come back as values, so a SyntaxError reported by WebKit can
        // only mean `source` is not one expression, and that none of it has run yet.
        let body = """
        try { return { value: await (
        \(source)
        ) }; } catch (error) { return { error: String((error && error.message) || error) }; }
        """
        webView.callAsyncJavaScript(body, arguments: [:], in: nil, in: WebKitEngine.world) { [weak self] result in
            switch result {
            case .success(let raw):
                let reply = raw as? [String: Any] ?? [:]
                if let message = reply["error"] as? String {
                    done(.failure(HostError(message)))
                } else {
                    done(.success(reply["value"] ?? NSNull()))
                }
            case .failure(let error):
                let details = (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? ""
                if let self, details.hasPrefix("SyntaxError") {
                    self.evaluateStatements(source, done)
                } else {
                    Self.finish(error, details, done)
                }
            }
        }
    }

    func whenPainted(_ done: @escaping () -> Void) {
        let finish = Once<Void> { _ in done() }
        let body = "await new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); return null;"
        webView.callAsyncJavaScript(body, arguments: [:], in: nil, in: WebKitEngine.world) { _ in finish.fire(()) }
        finish.fire((), after: 0.25)
    }

    func close() {
        onEvent = nil
        observers.removeAll()
        webView.stopLoading()
        webView.navigationDelegate = nil
        webView.uiDelegate = nil
        webView.scrollView.delegate = nil
        webView.removeFromSuperview()
    }

    // MARK: Breakers

    /// Applies changed breakers to the page that is showing.
    func refreshBreakers() {
        if let host = webView.url?.host() { applyBreakers(for: host) }
    }

    @discardableResult
    private func applyBreakers(for host: String) -> Breakers {
        guard let engine else { return Breakers() }
        let breakers = engine.blocking.breakers(for: host)
        guard breakers != appliedBreakers || engine.generation != appliedGeneration else { return breakers }
        appliedBreakers = breakers
        appliedGeneration = engine.generation
        let controller = webView.configuration.userContentController
        controller.removeAllContentRuleLists()
        for list in engine.ruleLists(for: breakers) { controller.add(list) }
        controller.removeAllUserScripts()
        for script in engine.scripts(for: breakers) { controller.addUserScript(script) }
        return breakers
    }

    /// WebKit can decide autoplay per site, but only through a private setter. Without it the
    /// configuration's default and the injected script still apply.
    private func setAutoplay(_ isAllowed: Bool, on preferences: WKWebpagePreferences) {
        guard preferences.responds(to: NSSelectorFromString("_setAutoplayPolicy:")) else { return }
        preferences.setValue(isAllowed ? 1 : 3, forKey: "autoplayPolicy") // _WKWebsiteAutoplayPolicy: allow, deny
    }

    // MARK: Tracking

    private func observe() {
        webView.publisher(for: \.url, options: [.new]).sink { [weak self] _ in
            self?.checkSameDocumentChange()
        }.store(in: &observers)
        webView.publisher(for: \.title, options: [.new]).sink { [weak self] _ in self?.reportTitle() }.store(in: &observers)
        webView.publisher(for: \.isLoading, options: [.new]).sink { [weak self] _ in self?.reportLoading() }.store(in: &observers)
        webView.publisher(for: \.estimatedProgress, options: [.new]).sink { [weak self] _ in self?.reportLoading() }.store(in: &observers)
        webView.publisher(for: \.canGoBack, options: [.new]).sink { [weak self] _ in self?.reportHistory() }.store(in: &observers)
        webView.publisher(for: \.canGoForward, options: [.new]).sink { [weak self] _ in self?.reportHistory() }.store(in: &observers)
    }

    private func reportTitle() {
        if let title = webView.title, !title.isEmpty { onEvent?(.title(title)) }
    }

    private func reportLoading() {
        onEvent?(.loading(webView.isLoading, progress: webView.estimatedProgress))
        if !webView.isLoading { checkSameDocumentChange() }
    }

    private func reportHistory() {
        onEvent?(.history(canBack: webView.canGoBack, canForward: webView.canGoForward))
    }

    private func expect(_ url: URL) {
        requested = url.absoluteString
        failedURL = nil
        isProvisional = true
    }

    /// Waits a turn first: a real navigation announces itself right after its address changes.
    private func checkSameDocumentChange() {
        DispatchQueue.main.async { [weak self] in self?.reportSameDocumentChange() }
    }

    /// history.pushState, history.replaceState and #fragments.
    private func reportSameDocumentChange() {
        // Loading the current address with another #fragment ends without a commit.
        if isProvisional, !webView.isLoading { isProvisional = false }
        guard !isProvisional, let url = webView.url, url.isWeb, url.absoluteString != lastURL else { return }
        reportURL(url.absoluteString)
        reportTitle()
    }

    private func reportURL(_ url: String) {
        let item = webView.backForwardList.currentItem
        if let asked = requested {
            requested = nil
            onEvent?(.url(asked, replace: false))
            if asked != url { onEvent?(.url(url, replace: true)) }
        } else {
            // replaceState, reloads and location.replace stay on the same history item.
            onEvent?(.url(url, replace: item != nil && item === lastItem))
        }
        lastURL = url
        lastItem = item
    }

    // MARK: Dialogs

    private func present(_ alert: UIAlertController) -> Bool {
        guard !dialogsAreMuted, let presenter = engine?.presenter else { return false }
        return presenter.present(alert, for: self)
    }

    /// `cancel` must answer the page; it also runs when the user mutes a page that keeps asking.
    private func dialog(_ message: String, from frame: WKFrameInfo, cancel: @escaping () -> Void) -> UIAlertController {
        let host = frame.securityOrigin.host
        let alert = UIAlertController(title: host.isEmpty ? "This page" : host, message: message, preferredStyle: .alert)
        dialogCount += 1
        if dialogCount > 2 {
            alert.addAction(UIAlertAction(title: "Stop these messages", style: .destructive) { [weak self] _ in
                self?.dialogsAreMuted = true
                cancel()
            })
        }
        return alert
    }

    /// A page can click its own links, so leaving for another app always takes the user's yes.
    private func askToOpen(_ url: URL, from frame: WKFrameInfo) {
        let alert = dialog("Open this link in another app?\n\(url.absoluteString.prefix(120))", from: frame) {}
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel))
        alert.addAction(UIAlertAction(title: "Open", style: .default) { _ in UIApplication.shared.open(url) })
        _ = present(alert) // hidden pages do not get to ask
    }

    private static func finish(_ error: Error, _ details: String, _ done: (Result<Any, Error>) -> Void) {
        // Something ran but returned a value that cannot leave the page, such as an element.
        if (error as NSError).code == WKError.Code.javaScriptResultTypeIsUnsupported.rawValue {
            done(.success(NSNull()))
        } else {
            done(.failure(HostError(details.isEmpty ? error.localizedDescription : details)))
        }
    }

    private func evaluateStatements(_ source: String, _ done: @escaping (Result<Any, Error>) -> Void) {
        webView.evaluateJavaScript(source, in: nil, in: WebKitEngine.world) { result in
            switch result {
            case .success(let value):
                done(.success(value))
            case .failure(let error):
                let details = (error as NSError).userInfo["WKJavaScriptExceptionMessage"] as? String ?? ""
                Self.finish(error, details, done)
            }
        }
    }
}

// MARK: - Navigation

extension WebKitPage: WKNavigationDelegate {
    @objc(webView:decidePolicyForNavigationAction:preferences:decisionHandler:)
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        preferences: WKWebpagePreferences,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy, WKWebpagePreferences) -> Void
    ) {
        guard let url = navigationAction.request.url else {
            decisionHandler(.cancel, preferences)
            return
        }
        let scheme = url.scheme?.lowercased() ?? ""
        let isTapped = navigationAction.navigationType == .linkActivated

        if navigationAction.shouldPerformDownload {
            decisionHandler(["http", "https", "blob", "data"].contains(scheme) ? .download : .cancel, preferences)
            return
        }
        if ["mailto", "tel", "sms"].contains(scheme) {
            askToOpen(url, from: navigationAction.sourceFrame)
            decisionHandler(.cancel, preferences)
            return
        }
        guard let target = navigationAction.targetFrame else {
            // A new window: createWebViewWith turns it into a tab.
            decisionHandler(url.isWeb ? .allow : .cancel, preferences)
            return
        }
        guard target.isMainFrame else {
            let isAllowed = url.isWeb || ["about", "blob", "data"].contains(scheme)
            decisionHandler(isAllowed ? .allow : .cancel, preferences)
            return
        }
        guard url.isWeb else {
            decisionHandler(scheme == "about" ? .allow : .cancel, preferences)
            return
        }

        if isTapped || navigationAction.navigationType == .formSubmitted { requested = nil }
        let breakers = applyBreakers(for: url.host() ?? "")
        preferences.allowsContentJavaScript = breakers.js
        setAutoplay(breakers.autoplay, on: preferences)
        // "Allow, but do not hand the link to another app" (private value, WebKit has had it since iOS 9).
        let stayHere = WKNavigationActionPolicy(rawValue: WKNavigationActionPolicy.allow.rawValue + 2) ?? .allow
        decisionHandler(stayHere, preferences)
    }

    @objc(webView:decidePolicyForNavigationResponse:decisionHandler:)
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationResponse: WKNavigationResponse,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationResponsePolicy) -> Void
    ) {
        let http = navigationResponse.response as? HTTPURLResponse
        let disposition = http?.value(forHTTPHeaderField: "Content-Disposition")?.lowercased() ?? ""
        let isAttachment = disposition.trimmingCharacters(in: .whitespaces).hasPrefix("attachment")
        decisionHandler(isAttachment || !navigationResponse.canShowMIMEType ? .download : .allow)
    }

    func webView(_ webView: WKWebView, navigationAction: WKNavigationAction, didBecome download: WKDownload) {
        engine?.downloads.begin(download, from: self)
    }

    func webView(_ webView: WKWebView, navigationResponse: WKNavigationResponse, didBecome download: WKDownload) {
        engine?.downloads.begin(download, from: self)
    }

    func webView(_ webView: WKWebView, didStartProvisionalNavigation navigation: WKNavigation!) {
        isProvisional = true
        failedURL = nil
    }

    func webView(_ webView: WKWebView, didCommit navigation: WKNavigation!) {
        isProvisional = false
        failedURL = nil
        blockedCount = 0
        dialogCount = 0
        dialogsAreMuted = false
        lastScroll = 0
        guard let url = webView.url, url.isWeb else {
            lastItem = webView.backForwardList.currentItem
            return
        }
        reportURL(url.absoluteString)
        reportTitle() // a page brought back from memory already has one
    }

    @objc(webView:didFailProvisionalNavigation:withError:)
    func webView(_ webView: WKWebView, didFailProvisionalNavigation navigation: WKNavigation!, withError error: any Error) {
        let error = error as NSError
        // Replaced by another load: that one is still on its way.
        if error.domain == NSURLErrorDomain, error.code == NSURLErrorCancelled {
            if !webView.isLoading {
                failedURL = requested.flatMap { URL(string: $0) } // so that reload tries it again
                endProvisional()
            }
            return
        }
        endProvisional()
        // "Frame load interrupted": the load became a download or was refused by a policy.
        if error.domain == "WebKitErrorDomain", error.code == 102 { return }
        let url = error.userInfo[NSURLErrorFailingURLErrorKey] as? URL ?? webView.url
        failedURL = url
        onEvent?(.failed(url: url?.absoluteString ?? "", message: error.localizedDescription))
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        endProvisional()
        onEvent?(.crashed)
    }

    private func endProvisional() {
        isProvisional = false
        requested = nil
    }

    /// Private WebKit callback, the only way to learn what a rule list blocked. If a future iOS
    /// drops it, blocking still works and the counter stays at zero.
    @objc(_webView:contentRuleListWithIdentifier:performedAction:forURL:)
    func ruleList(_ webView: WKWebView, identifier: String, performed action: NSObject, on url: URL) {
        guard identifier == WebKitEngine.adsIdentifier,
              action.responds(to: NSSelectorFromString("blockedLoad")),
              action.value(forKey: "blockedLoad") as? Bool == true else { return }
        blockedCount += 1
        onEvent?(.blocked(count: blockedCount, url: url.absoluteString))
    }
}

// MARK: - Windows, dialogs, long press

extension WebKitPage: WKUIDelegate {
    func webView(
        _ webView: WKWebView,
        createWebViewWith configuration: WKWebViewConfiguration,
        for navigationAction: WKNavigationAction,
        windowFeatures: WKWindowFeatures
    ) -> WKWebView? {
        if let url = navigationAction.request.url, url.isWeb {
            onEvent?(.newTab(url: url.absoluteString, background: false))
        }
        return nil
    }

    @objc(webView:runJavaScriptAlertPanelWithMessage:initiatedByFrame:completionHandler:)
    func webView(
        _ webView: WKWebView,
        runJavaScriptAlertPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping @MainActor @Sendable () -> Void
    ) {
        let alert = dialog(message, from: frame) { completionHandler() }
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler() })
        if !present(alert) { completionHandler() }
    }

    @objc(webView:runJavaScriptConfirmPanelWithMessage:initiatedByFrame:completionHandler:)
    func webView(
        _ webView: WKWebView,
        runJavaScriptConfirmPanelWithMessage message: String,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping @MainActor @Sendable (Bool) -> Void
    ) {
        let alert = dialog(message, from: frame) { completionHandler(false) }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(false) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { _ in completionHandler(true) })
        if !present(alert) { completionHandler(false) }
    }

    @objc(webView:runJavaScriptTextInputPanelWithPrompt:defaultText:initiatedByFrame:completionHandler:)
    func webView(
        _ webView: WKWebView,
        runJavaScriptTextInputPanelWithPrompt prompt: String,
        defaultText: String?,
        initiatedByFrame frame: WKFrameInfo,
        completionHandler: @escaping @MainActor @Sendable (String?) -> Void
    ) {
        let alert = dialog(prompt, from: frame) { completionHandler(nil) }
        alert.addTextField { $0.text = defaultText }
        alert.addAction(UIAlertAction(title: "Cancel", style: .cancel) { _ in completionHandler(nil) })
        alert.addAction(UIAlertAction(title: "OK", style: .default) { [weak alert] _ in
            completionHandler(alert?.textFields?.first?.text ?? "")
        })
        if !present(alert) { completionHandler(nil) }
    }

    @objc(webView:contextMenuConfigurationForElement:completionHandler:)
    func webView(
        _ webView: WKWebView,
        contextMenuConfigurationForElement elementInfo: WKContextMenuElementInfo,
        completionHandler: @escaping @MainActor @Sendable (UIContextMenuConfiguration?) -> Void
    ) {
        guard let url = elementInfo.linkURL, url.isWeb else {
            completionHandler(nil)
            return
        }
        completionHandler(UIContextMenuConfiguration(identifier: nil, previewProvider: nil) { [weak self] _ in
            UIMenu(title: "", children: [
                UIAction(title: "Open in New Tab", image: UIImage(systemName: "plus.square")) { _ in
                    self?.onEvent?(.newTab(url: url.absoluteString, background: false))
                },
                UIAction(title: "Open in Background", image: UIImage(systemName: "square.on.square")) { _ in
                    self?.onEvent?(.newTab(url: url.absoluteString, background: true))
                },
                UIAction(title: "Copy Link", image: UIImage(systemName: "doc.on.doc")) { _ in
                    UIPasteboard.general.string = url.absoluteString
                },
                UIAction(title: "Share Link", image: UIImage(systemName: "square.and.arrow.up")) { _ in
                    self?.onEvent?(.share(url))
                },
            ])
        })
    }
}

// MARK: - Scrolling

extension WebKitPage: UIScrollViewDelegate {
    func scrollViewDidScroll(_ scrollView: UIScrollView) {
        let top = scrollView.contentOffset.y + scrollView.adjustedContentInset.top
        let isZoomedIn = scrollView.zoomScale > scrollView.minimumZoomScale + 0.01
        if scrollView.isTracking, !isZoomedIn {
            if top < 0 {
                isPulling = true
                onEvent?(.pulled(distance: Double(-top), state: "move"))
            } else if isPulling {
                isPulling = false
                onEvent?(.pulled(distance: 0, state: "cancel"))
            }
        }
        let y = Double(max(0, top) / max(scrollView.zoomScale, 0.01))
        if y != lastScroll {
            lastScroll = y
            onEvent?(.scrolled(y: y))
        }
    }

    func scrollViewDidEndDragging(_ scrollView: UIScrollView, willDecelerate decelerate: Bool) {
        guard isPulling else { return }
        isPulling = false
        let top = scrollView.contentOffset.y + scrollView.adjustedContentInset.top
        onEvent?(.pulled(distance: Double(max(0, -top)), state: "end"))
    }
}
