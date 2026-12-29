import Combine
import UIKit
import WebKit

/// The interface fills the screen; each tab's page lies above it in the rectangle the interface gives.
@MainActor
final class ShellController: UIViewController {
    private final class Tab {
        let id: String
        let isPrivate: Bool
        var page: Page?
        var url = ""
        var savedState: Any?
        var needsReload = false
        var navigation = 0
        var lastCrash = Date.distantPast

        init(id: String, isPrivate: Bool) {
            self.id = id
            self.isPrivate = isPrivate
        }
    }

    private struct Slot {
        let id: String
        let frame: CGRect
        let radius: CGFloat

        init?(_ json: Any) {
            guard let json = json as? [String: Any], let id = json["id"] as? String, let rect = json["rect"] as? [String: Any],
                  let x = rect["x"] as? Double, let y = rect["y"] as? Double,
                  let width = rect["width"] as? Double, let height = rect["height"] as? Double,
                  width > 0, height > 0 else { return nil }
            self.id = id
            frame = CGRect(x: x, y: y, width: width, height: height)
            radius = CGFloat(json["radius"] as? Double ?? 0)
        }
    }

    private let bridge = HostBridge()
    private let focusPolicy = FocusPolicy()
    private let stateFile = StateFile()
    private lazy var engine: Engine = makeEngine(presenter: self)
    private lazy var interface = makeInterface()

    private var tabs: [String: Tab] = [:]
    private var slots: [Slot] = []
    private var layoutIsRetrying = false
    private var observers: Set<AnyCancellable> = []
    private var pageStyle = UIUserInterfaceStyle.unspecified
    private var barStyle = UIStatusBarStyle.default

    // MARK: Screen

    override var preferredStatusBarStyle: UIStatusBarStyle { barStyle }

    // The interface is made for portrait. Full-screen video has its own window and may still turn.
    override var supportedInterfaceOrientations: UIInterfaceOrientationMask { .portrait }

    override func viewDidLoad() {
        super.viewDidLoad()
        view.backgroundColor = .systemBackground
        _ = engine // starts compiling the block lists
        interface.frame = view.bounds
        interface.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        interface.alpha = 0 // no white flash before the first paint
        view.addSubview(interface)

        interface.publisher(for: \.themeColor).sink { [weak self] _ in self?.followTheme() }.store(in: &observers)
        interface.publisher(for: \.underPageBackgroundColor).sink { [weak self] _ in self?.followTheme() }.store(in: &observers)
        loadInterface()
    }

    private func makeInterface() -> WKWebView {
        let configuration = WKWebViewConfiguration()
        bridge.shell = self
        bridge.install(in: configuration.userContentController)
        let interface = InterfaceView(frame: .zero, configuration: configuration)
        bridge.attach(to: interface)
        interface.navigationDelegate = self
        interface.allowsLinkPreview = false
        interface.scrollView.contentInsetAdjustmentBehavior = .never
        interface.scrollView.bounces = false
        // The interface takes a snapshot before it opens the address field, by which time WebKit no
        // longer counts the focus as the user's and would keep the keyboard down.
        if interface.responds(to: NSSelectorFromString("_setInputDelegate:")) {
            interface.setValue(focusPolicy, forKey: "inputDelegate")
        }
        return interface
    }

    private func loadInterface() {
        guard let file = Bundle.main.url(forResource: "mobile", withExtension: "html") else {
            fatalError("mobile.html is missing from the app")
        }
        interface.loadFileURL(file, allowingReadAccessTo: file)
        Task { @MainActor [weak self] in
            try? await Task.sleep(for: .seconds(2))
            self?.revealInterface()
        }
    }

    private func revealInterface() {
        guard interface.alpha == 0 else { return }
        UIView.animate(withDuration: 0.15) { self.interface.alpha = 1 }
    }

    /// Status bar, page colour scheme and the area behind everything follow the interface's colour.
    private func followTheme() {
        let background: UIColor = interface.themeColor ?? interface.underPageBackgroundColor
        let color = background.resolvedColor(with: traitCollection)
        var red: CGFloat = 0, green: CGFloat = 0, blue: CGFloat = 0, alpha: CGFloat = 0
        guard color.getRed(&red, green: &green, blue: &blue, alpha: &alpha), alpha > 0.5 else { return }
        let isDark = 0.299 * red + 0.587 * green + 0.114 * blue < 0.5
        view.backgroundColor = color
        barStyle = isDark ? .lightContent : .darkContent
        pageStyle = isDark ? .dark : .light
        for tab in tabs.values { tab.page?.view.overrideUserInterfaceStyle = pageStyle }
        setNeedsStatusBarAppearanceUpdate()
    }

    // MARK: Host calls

    func handle(_ method: String, _ arguments: HostArguments, _ reply: @escaping HostBridge.Reply) {
        do {
            switch method {
            case "createTab":
                let isPrivate = arguments.object(1)["private"] as? Bool ?? false
                findOrMakeTab(try arguments.string(0), isPrivate: isPrivate)
            case "destroyTab":
                destroy(try arguments.string(0))
            case "navigate":
                let tab = findOrMakeTab(try arguments.string(0), isPrivate: false)
                let url = try arguments.webURL(1)
                tab.navigation += 1
                let generation = tab.navigation
                engine.whenReady { [weak self] in
                    if tab.navigation == generation { self?.open(url, in: tab) }
                    reply(NSNull(), nil)
                }
                return
            case "back":
                try page(arguments)?.goBack()
            case "forward":
                try page(arguments)?.goForward()
            case "reload":
                try page(arguments)?.reload()
            case "stop":
                try page(arguments)?.stop()
            case "sleep":
                sleep(try arguments.string(0))
            case "show":
                show((arguments[0] as? [Any] ?? []).compactMap { Slot($0) }) { reply(NSNull(), nil) }
                return
            case "snapshot":
                snapshot(try arguments.string(0), reply)
                return
            case "evaluate":
                evaluate(try arguments.string(1), in: try arguments.string(0), reply)
                return
            case "setBlocking":
                engine.setBlocking(Blocking(json: arguments.object(0))) { reply(NSNull(), nil) }
                return
            case "load":
                revealInterface()
                Task {
                    if let json = await stateFile.load() { reply(json, nil) } else { reply(NSNull(), nil) }
                }
                return
            case "save":
                let json = try arguments.string(0)
                Task {
                    do {
                        try await stateFile.save(json)
                        reply(NSNull(), nil)
                    } catch {
                        reply(nil, error.localizedDescription)
                    }
                }
                return
            case "copy":
                UIPasteboard.general.string = try arguments.string(0)
            case "share":
                share(try arguments.webURL(0))
            case "paste":
                reply(UIPasteboard.general.string ?? "", nil)
                return
            case "aiKeys":
                let saved = KeyStore.providers.filter { KeyStore.load($0) != nil }
                reply(Dictionary(uniqueKeysWithValues: saved.map { ($0, true) }), nil)
                return
            case "setAiKey":
                let provider = try aiProvider(arguments)
                let key = try arguments.string(1).trimmingCharacters(in: .whitespacesAndNewlines)
                guard !key.isEmpty, key.count <= 512, key.unicodeScalars.allSatisfy({ $0.value > 32 && $0.value < 127 }) else {
                    throw HostError("That does not look like a key")
                }
                let base = provider == "custom" ? try AskClient.cleanBase(try arguments.string(2)) : nil
                try KeyStore.save(KeyStore.Entry(key: key, base: base), for: provider)
            case "clearAiKey":
                try KeyStore.remove(try aiProvider(arguments))
            case "ai":
                let provider = try aiProvider(arguments)
                guard let entry = KeyStore.load(provider) else { throw HostError("Add a key first") }
                let request = try AskClient.request(provider: provider, entry: entry, options: arguments.object(1))
                Task {
                    do {
                        reply(try await AskClient.shared.send(request), nil)
                    } catch {
                        reply(nil, error.localizedDescription)
                    }
                }
                return
            case "unlock":
                let reason = try arguments.string(0)
                Task {
                    do {
                        reply(try await Owner.unlock(reason.isEmpty ? "Unlock Socket" : reason), nil)
                    } catch {
                        reply(nil, error.localizedDescription)
                    }
                }
                return
            case "clearSiteData":
                engine.clearSiteData { restart in reply(["restart": restart], nil) }
                return
            case "haptic":
                haptic(try arguments.string(0))
            case "log":
                let text = try arguments.string(0)
                journal.error("Interface: \(text, privacy: .public)")
            default:
                throw HostError("Unknown call \(method)")
            }
            reply(NSNull(), nil)
        } catch {
            reply(nil, error.localizedDescription)
        }
    }

    private func aiProvider(_ arguments: HostArguments) throws -> String {
        let provider = try arguments.string(0)
        guard KeyStore.providers.contains(provider) else { throw HostError("Unknown provider") }
        return provider
    }

    @discardableResult
    private func findOrMakeTab(_ id: String, isPrivate: Bool) -> Tab {
        if let tab = tabs[id] { return tab }
        let tab = Tab(id: id, isPrivate: isPrivate)
        tabs[id] = tab
        return tab
    }

    private func page(_ arguments: HostArguments) throws -> Page? {
        tabs[try arguments.string(0)]?.page
    }

    private func open(_ url: URL, in tab: Tab) {
        guard tabs[tab.id] === tab else { return } // closed while waiting
        tab.needsReload = false
        if let page = tab.page {
            page.load(url)
            return
        }
        let page = engine.makePage(isPrivate: tab.isPrivate)
        page.onEvent = { [weak self, weak tab] event in
            if let self, let tab { self.pageDid(event, in: tab) }
        }
        page.view.isHidden = true
        page.view.frame = view.bounds
        page.view.clipsToBounds = true
        page.view.layer.cornerCurve = .continuous
        page.view.overrideUserInterfaceStyle = pageStyle
        view.addSubview(page.view)
        tab.page = page
        layoutPages()

        if let state = tab.savedState, tab.url == url.absoluteString {
            page.restore(state, url: url)
        } else {
            page.load(url)
        }
        tab.savedState = nil
    }

    private func destroy(_ id: String) {
        guard let tab = tabs.removeValue(forKey: id) else { return }
        tab.page?.close()
        tab.page = nil
        if tab.isPrivate, !tabs.values.contains(where: { $0.isPrivate }) { engine.endPrivateSession() }
    }

    private func sleep(_ id: String) {
        guard let tab = tabs[id] else { return }
        tab.navigation += 1
        guard let page = tab.page else { return }
        tab.savedState = page.savedState()
        tab.needsReload = false
        page.close()
        tab.page = nil
    }

    private func show(_ next: [Slot], _ done: @escaping () -> Void) {
        slots = next
        let appeared = layoutPages()
        guard !appeared.isEmpty else {
            done()
            return
        }
        // The interface drops its snapshot when this answers, so wait until the pages have drawn.
        var left = appeared.count
        for page in appeared {
            page.whenPainted {
                left -= 1
                if left == 0 { done() }
            }
        }
    }

    /// Puts pages where the interface wants them and returns the ones that were hidden before.
    @discardableResult
    private func layoutPages() -> [Page] {
        var appeared: [Page] = []
        for slot in slots {
            guard let tab = tabs[slot.id], let page = tab.page else { continue }
            if page.view.frame != slot.frame { page.view.frame = slot.frame }
            page.view.layer.cornerRadius = slot.radius
            view.bringSubviewToFront(page.view)
            if page.view.isHidden {
                page.view.isHidden = false
                appeared.append(page)
            }
            if tab.needsReload {
                tab.needsReload = false
                page.reload()
            }
        }
        for tab in tabs.values {
            guard let page = tab.page, !page.view.isHidden, !slots.contains(where: { $0.id == tab.id }) else { continue }
            page.view.endEditing(true)
            if page.isTouched {
                // Pull to refresh covers the page mid-drag. Hiding it could end the drag, so it
                // waits behind the interface until the finger lifts.
                view.sendSubviewToBack(page.view)
                retryLayout()
            } else {
                page.view.isHidden = true
            }
        }
        return appeared
    }

    private func retryLayout() {
        guard !layoutIsRetrying else { return }
        layoutIsRetrying = true
        Task { @MainActor [weak self] in
            try? await Task.sleep(for: .milliseconds(100))
            self?.layoutIsRetrying = false
            self?.layoutPages()
        }
    }

    private func snapshot(_ id: String, _ reply: @escaping HostBridge.Reply) {
        guard let page = tabs[id]?.page else {
            reply(NSNull(), nil)
            return
        }
        page.snapshot { image in
            guard let image else {
                reply(NSNull(), nil)
                return
            }
            Task {
                // Encoding a full screen takes tens of milliseconds, so keep it off the main thread.
                let data = await Task.detached(priority: .userInitiated) { image.jpegData(compressionQuality: 0.75) }.value
                if let data {
                    reply("data:image/jpeg;base64," + data.base64EncodedString(), nil)
                } else {
                    reply(NSNull(), nil)
                }
            }
        }
    }

    private func evaluate(_ source: String, in id: String, _ reply: @escaping HostBridge.Reply) {
        guard let page = tabs[id]?.page else {
            reply(nil, "That tab has no page")
            return
        }
        page.evaluate(source) { result in
            switch result {
            case .success(let value):
                reply(value, nil)
            case .failure(let error):
                reply(nil, error.localizedDescription)
            }
        }
    }

    private func share(_ url: URL) {
        _ = present(UIActivityViewController(activityItems: [url], applicationActivities: nil), for: nil)
    }

    private func haptic(_ kind: String) {
        switch kind {
        case "medium": UIImpactFeedbackGenerator(style: .medium).impactOccurred()
        case "success": UINotificationFeedbackGenerator().notificationOccurred(.success)
        default: UIImpactFeedbackGenerator(style: .light).impactOccurred()
        }
    }

    // MARK: Page events

    private func pageDid(_ event: PageEvent, in tab: Tab) {
        let id = tab.id
        switch event {
        case .url(let url, let replace):
            tab.url = url
            bridge.emit("url", ["id": id, "url": url, "replace": replace])
        case .title(let title):
            bridge.emit("title", ["id": id, "title": title])
        case .loading(let isLoading, let progress):
            bridge.emit("loading", ["id": id, "loading": isLoading, "progress": progress], key: "loading \(isLoading) \(id)")
        case .history(let canBack, let canForward):
            bridge.emit("nav", ["id": id, "canBack": canBack, "canForward": canForward])
        case .blocked(let count, let url):
            bridge.emit("blocked", ["id": id, "count": count, "url": url])
        case .newTab(let url, let background):
            bridge.emit("newtab", ["url": url, "fromId": id, "background": background])
        case .share(let url):
            share(url)
        case .failed(let url, let message):
            bridge.emit("error", ["id": id, "url": url, "message": message])
        case .scrolled(let y):
            bridge.emit("scroll", ["id": id, "y": y], key: "scroll \(id)")
        case .pulled(let distance, let state):
            bridge.emit("pull", ["id": id, "distance": distance, "state": state], key: state == "move" ? "pull \(id)" : nil)
        case .crashed:
            recover(tab)
        }
    }

    /// iOS ends the process behind a page when memory runs out. Bring the page back when it is
    /// looked at, but give up on one that keeps failing.
    private func recover(_ tab: Tab) {
        bridge.emit("loading", ["id": tab.id, "loading": false, "progress": 1])
        guard let page = tab.page else { return }
        if page.view.isHidden {
            tab.needsReload = true
        } else if tab.lastCrash.timeIntervalSinceNow < -20 {
            tab.lastCrash = Date()
            page.reload()
        } else {
            bridge.emit("error", ["id": tab.id, "url": tab.url, "message": "This page keeps crashing."])
        }
    }
}

// MARK: - Dialogs

extension ShellController: Presenter {
    func present(_ controller: UIViewController, for page: Page?) -> Bool {
        if let page, page.view.isHidden { return false }
        guard presentedViewController == nil, view.window != nil else { return false }
        controller.popoverPresentationController?.sourceView = view
        present(controller, animated: true)
        return true
    }
}

// MARK: - The interface's own page

extension ShellController: WKNavigationDelegate {
    /// The interface page never leaves its file.
    @objc(webView:decidePolicyForNavigationAction:decisionHandler:)
    func webView(
        _ webView: WKWebView,
        decidePolicyFor navigationAction: WKNavigationAction,
        decisionHandler: @escaping @MainActor @Sendable (WKNavigationActionPolicy) -> Void
    ) {
        let url = navigationAction.request.url
        let isOwnFile = url?.isFileURL == true && url?.lastPathComponent == "mobile.html"
        // Only the bundled interface may navigate the main frame. The games run in
        // sandboxed srcdoc children. HostBridge accepts messages from the main frame only.
        let main = navigationAction.targetFrame?.isMainFrame
        let child = main == false && (url?.absoluteString == "about:srcdoc" || url?.absoluteString == "about:blank")
        decisionHandler((isOwnFile && main == true) || child ? .allow : .cancel)
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        revealInterface()
        #if targetEnvironment(simulator)
        runSmokeTest()
        #endif
    }

    func webViewWebContentProcessDidTerminate(_ webView: WKWebView) {
        bridge.dropEvents()
        // The new interface has not heard of the old tabs and may reuse their ids, so a private page
        // or its session must not be left behind for a normal tab to pick up (or the other way round).
        for id in Array(tabs.keys) { destroy(id) }
        slots = []
        layoutPages()
        loadInterface()
    }

    #if targetEnvironment(simulator)
    /// CI drives the real bridge with ios/smoke.js. Simulator builds only.
    private func runSmokeTest() {
        guard let path = ProcessInfo.processInfo.environment["SOCKET_SMOKE"],
              let source = try? String(contentsOfFile: path, encoding: .utf8) else { return }
        interface.callAsyncJavaScript(source, arguments: [:], in: nil, in: .page) { result in
            var report = ""
            switch result {
            case .success(let value): report = "\(value)"
            case .failure(let error): report = "FAILED \((error as NSError).userInfo)"
            }
            try? report.write(to: URL.documentsDirectory.appending(path: "smoke.txt"), atomically: true, encoding: .utf8)
        }
    }
    #endif
}

/// Without the previous/next/done bar above the keyboard.
private final class InterfaceView: WKWebView {
    override var inputAccessoryView: UIView? { nil }
}

/// Answers WebKit's private "may this focus open the keyboard?" with yes, for the interface only.
private final class FocusPolicy: NSObject {
    @objc(_webView:decidePolicyForFocusedElement:)
    func decidePolicy(_ webView: WKWebView, element: NSObject) -> Int {
        1 // _WKFocusStartsInputSessionPolicyAllow
    }
}
