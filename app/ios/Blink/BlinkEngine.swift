// Socket on Blink. This file is compiled with Socket's own shell into a library that is loaded by a
// prebuilt Blink app. Socket's window covers that app; its browser runs underneath, and only its
// Blink page views are borrowed into Socket's tabs. The calls used on it were read from the binary.
import ObjectiveC
import UIKit

// MARK: - Talking to the engine app

func note(_ text: String) {
    journal.notice("\(text, privacy: .public)")
    let file = URL.documentsDirectory.appending(path: "socket.log")
    let line = Data("\(Date().formatted(.iso8601)) \(text)\n".utf8)
    if let handle = try? FileHandle(forWritingTo: file) {
        _ = try? handle.seekToEnd()
        try? handle.write(contentsOf: line)
        try? handle.close()
    } else {
        try? line.write(to: file)
    }
}

/// Runs `body` after the engine's own method. Says so in the log when the method is not there.
private func after(_ className: String, _ selector: String, _ body: @escaping (AnyObject) -> Void) {
    hook(className, selector) { original, name in
        let block: @convention(block) (AnyObject) -> Void = { me in
            unsafeBitCast(original, to: (@convention(c) (AnyObject, Selector) -> Void).self)(me, name)
            body(me)
        }
        return block
    }
}

private func afterPointer(_ className: String, _ selector: String, _ body: @escaping (AnyObject) -> Void) {
    hook(className, selector) { original, name in
        let block: @convention(block) (AnyObject, UnsafeMutableRawPointer?) -> Void = { me, value in
            unsafeBitCast(original, to: (@convention(c) (AnyObject, Selector, UnsafeMutableRawPointer?) -> Void).self)(me, name, value)
            body(me)
        }
        return block
    }
}

private func afterBool(_ className: String, _ selector: String, _ body: @escaping (Bool) -> Void) {
    hook(className, selector) { original, name in
        let block: @convention(block) (AnyObject, Bool) -> Void = { me, value in
            unsafeBitCast(original, to: (@convention(c) (AnyObject, Selector, Bool) -> Void).self)(me, name, value)
            body(value)
        }
        return block
    }
}

private func hook(_ className: String, _ selector: String, _ make: (IMP, Selector) -> Any) {
    let name = NSSelectorFromString(selector)
    guard let type = NSClassFromString(className), let method = class_getInstanceMethod(type, name) else {
        note("missing \(className) \(selector)")
        return
    }
    let replacement = imp_implementationWithBlock(make(method_getImplementation(method), name))
    class_replaceMethod(type, name, replacement, method_getTypeEncoding(method))
}

private func send(_ target: AnyObject?, _ selector: String) {
    let name = NSSelectorFromString(selector)
    guard let target = target as? NSObject, target.responds(to: name) else {
        note("cannot send \(selector)")
        return
    }
    _ = target.perform(name)
}

/// What the engine app has told us so far.
@MainActor
private enum Chrome {
    /// The engine app always makes two browsers, a normal and a private one, and the private one is made
    /// last. Everything here has to come from the normal one: the other never has a tab.
    static let browsers = NSHashTable<UIViewController>.weakObjects() // BrowserViewController
    static let loaders = NSHashTable<NSObject>.weakObjects() // LocationBarMediator

    static var browser: UIViewController? { browsers.allObjects.first { flag("_isOffTheRecord", of: $0) == false } }
    static var loader: NSObject? { loaders.allObjects.first { flag("_isIncognito", of: $0) == false } }
    /// KeyCommandsProvider
    static var commands: NSObject? {
        guard let browser, let slot = class_getInstanceVariable(type(of: browser), "_keyCommandsProvider") else { return nil }
        return object_getIvar(browser, slot) as? NSObject
    }

    private static func flag(_ name: String, of object: NSObject) -> Bool? {
        guard let slot = class_getInstanceVariable(type(of: object), name) else { return nil }
        return Unmanaged.passUnretained(object).toOpaque().load(fromByteOffset: ivar_getOffset(slot), as: UInt8.self) != 0
    }
    static var window: UIWindow?
    static var onURL: ((String, String?) -> Void)?
    static var onHistory: ((Bool, Bool) -> Void)?
    static var onLoading: ((Bool, Double) -> Void)?
    static var canBack = false
    static var canForward = false
    static var isLoading = false
    static var progress = 1.0

    static var isReady: Bool { commands != nil && loader != nil }

    static var tabCount: Int {
        let name = NSSelectorFromString("tabsCount")
        guard let commands, commands.responds(to: name) else { return 0 }
        typealias Call = @convention(c) (AnyObject, Selector) -> UInt
        return Int(unsafeBitCast(commands.method(for: name), to: Call.self)(commands, name))
    }

    static func showTab(_ index: Int) {
        let name = NSSelectorFromString("showTabAtIndex:")
        guard let commands, commands.responds(to: name), index >= 0, index < tabCount else { return }
        typealias Call = @convention(c) (AnyObject, Selector, UInt) -> Void
        unsafeBitCast(commands.method(for: name), to: Call.self)(commands, name, UInt(index))
    }

    static func command(_ name: String) { send(commands, "keyCommand_\(name)") }

    /// Opens an empty tab. The keyboard command would also open the engine app's own search box, and
    /// is ignored while a new-tab animation runs. Under Socket's window that animation may never end.
    static func openTab() {
        let open = NSSelectorFromString("openNewTabFromOriginPoint:focusOmnibox:inheritOpener:")
        let animating = NSSelectorFromString("setInNewTabAnimation:")
        guard let browser, browser.responds(to: open), browser.responds(to: animating) else {
            note("no browser to open a tab in, using the keyboard command")
            return command("openNewRegularTab")
        }
        typealias Set = @convention(c) (AnyObject, Selector, Bool) -> Void
        typealias Open = @convention(c) (AnyObject, Selector, CGPoint, Bool, Bool) -> Void
        unsafeBitCast(browser.method(for: animating), to: Set.self)(browser, animating, false)
        unsafeBitCast(browser.method(for: open), to: Open.self)(browser, open, .zero, false, false)
    }

    static func load(_ text: String) {
        let name = NSSelectorFromString("loadQuery:")
        guard let loader, loader.responds(to: name) else {
            note("no location loader")
            return
        }
        _ = loader.perform(name, with: text as NSString)
    }

    /// The Blink view of the tab the engine app is showing. Native pages such as its start page have none.
    static func visiblePageView() -> UIView? {
        func find(_ view: UIView) -> UIView? {
            guard !view.isHidden, view.alpha > 0 else { return nil }
            if NSStringFromClass(type(of: view)) == "WebContentsUIView" { return view }
            for child in view.subviews.reversed() {
                if let found = find(child) { return found }
            }
            return nil
        }
        return window.flatMap(find)
    }
}

// MARK: - Engine

@MainActor
func makeEngine(presenter: Presenter) -> Engine {
    BlinkEngine(presenter: presenter)
}

/// Keeps one engine tab per Socket page. Engine tab 0 is left on its start page and never used, so
/// closing pages can never close the engine's last tab.
@MainActor
final class BlinkEngine: Engine {
    fileprivate var pages: [BlinkPage] = []
    private weak var active: BlinkPage?
    private var queue: [@MainActor () async -> Void] = []
    private var isBusy = false
    private var timer: Timer?
    private var strayTicks = 0
    /// This Blink build has its private mode switched off, so private tabs run on WebKit, which
    /// can keep them in a session that is thrown away.
    private let privateEngine: WebKitEngine

    init(presenter: Presenter) {
        privateEngine = WebKitEngine(presenter: presenter)
        Chrome.onURL = { [weak self] url, title in
            if !EngineCalls.isAvailable { self?.active?.report(url: url, title: title) }
        }
        Chrome.onHistory = { [weak self] back, forward in self?.active?.onEvent?(.history(canBack: back, canForward: forward)) }
        Chrome.onLoading = { [weak self] loading, progress in
            if !EngineCalls.isAvailable { self?.active?.onEvent?(.loading(loading, progress: progress)) }
        }
        timer = Timer.scheduledTimer(withTimeInterval: 0.1, repeats: true) { [weak self] _ in
            MainActor.assumeIsolated { self?.tick() }
        }
    }

    func makePage(isPrivate: Bool) -> Page {
        if isPrivate { return privateEngine.makePage(isPrivate: true) }
        let page = BlinkPage(engine: self)
        run { await self.insert(page) }
        return page
    }

    /// The engine reads its block rules when it starts, so a change applies from the next launch.
    /// It can only block a domain everywhere: there are no per-site exceptions.
    func setBlocking(_ blocking: Blocking, _ done: @escaping () -> Void) {
        UserDefaults.standard.set(blocking.defaults.ads, forKey: Startup.allowAds)
        privateEngine.setBlocking(blocking, done)
    }

    func whenReady(_ action: @escaping () -> Void) { privateEngine.whenReady(action) }

    func endPrivateSession() { privateEngine.endPrivateSession() }

    /// The engine holds its files open while it runs, so they go before it starts the next time.
    func clearSiteData(_ done: @escaping (Bool) -> Void) {
        UserDefaults.standard.set(true, forKey: Startup.clearData)
        done(true)
    }

    /// Queue whole operations. A queued close must not shift another operation's index
    /// before the underlying engine has actually closed that tab.
    fileprivate func run(_ action: @escaping @MainActor () async -> Void) {
        queue.append(action)
        guard !isBusy else { return }
        isBusy = true
        Task { @MainActor in
            while !self.queue.isEmpty { await self.queue.removeFirst()() }
            self.isBusy = false
            self.tick()
        }
    }

    private func waitUntil(_ ready: () -> Bool) async -> Bool {
        for _ in 0..<120 {
            if ready() { return true }
            try? await Task.sleep(for: .milliseconds(30))
        }
        return ready()
    }

    private func insert(_ page: BlinkPage) async {
        guard page.onEvent != nil else { return }
        let count = Chrome.tabCount
        let previous = EngineCalls.currentTab()
        active?.scripts.cancel()
        Chrome.openTab()
        let isOpen = await waitUntil {
            guard Chrome.tabCount > count else { return false }
            if !EngineCalls.isAvailable { return true }
            guard let current = EngineCalls.currentTab() else { return false }
            return current != previous && !self.pages.contains(where: { $0.tab == current })
        }
        // The tab is there but cannot be identified: carry on without the direct calls. Once other
        // pages rely on them, switching over would mix tabs up, so then it is a failure.
        if !isOpen, Chrome.tabCount == count + 1, pages.isEmpty { EngineCalls.giveUp("the new tab could not be identified") }
        guard isOpen || (!EngineCalls.isAvailable && Chrome.tabCount > count) else {
            note("no new tab: \(count) before, \(Chrome.tabCount) now, \(pages.count) pages, direct calls \(EngineCalls.isAvailable)")
            page.onEvent?(.failed(url: "", message: "Couldn’t open a browser tab."))
            return
        }
        page.tab = EngineCalls.currentTab()
        pages.append(page)
        active = page
        Chrome.window?.endEditing(true)
    }

    /// Indices are only hints. Site popups can shift them. Check the engine pointer
    /// after each selection and never send a command to a mismatched page.
    private func select(_ page: BlinkPage) async -> Bool {
        guard let index = pages.firstIndex(where: { $0 === page }) else { return false }
        if active !== page { active?.scripts.cancel() }
        if let expected = page.tab {
            if EngineCalls.currentTab() != expected {
                let count = Chrome.tabCount
                for i in [index + 1] + (1..<max(1, count)).filter({ $0 != index + 1 }) {
                    Chrome.showTab(i)
                    if await waitUntil({ EngineCalls.currentTab() == expected }) { break }
                }
                guard EngineCalls.currentTab() == expected else { return false }
            }
        } else if EngineCalls.isAvailable {
            // The selected, just-created start page is the sole permitted unbound target.
            guard active === page, Chrome.tabCount == pages.count + 1 else { return false }
            if let current = EngineCalls.currentTab() {
                guard !pages.contains(where: { $0.tab == current }) else { return false }
                page.tab = current
            }
        } else {
            guard index + 1 < Chrome.tabCount else { return false }
            Chrome.showTab(index + 1)
            try? await Task.sleep(for: .milliseconds(300))
        }
        active = page
        page.onEvent?(.history(canBack: Chrome.canBack, canForward: Chrome.canForward))
        return true
    }

    fileprivate func activate(_ page: BlinkPage, then action: (() -> Void)? = nil) {
        run {
            guard page.onEvent != nil else { return }
            guard await self.select(page) else {
                note("cannot switch: \(Chrome.tabCount) tabs, \(self.pages.count) pages")
                page.onEvent?(.failed(url: "", message: "Couldn’t switch browser tabs."))
                return
            }
            action?()
            if action != nil {
                try? await Task.sleep(for: .milliseconds(100))
                if let tab = page.tab, EngineCalls.currentTab() == tab { page.follow(tab) }
            }
        }
    }

    fileprivate func remove(_ page: BlinkPage) {
        run {
            guard let index = self.pages.firstIndex(where: { $0 === page }) else { return }
            let previous = self.active
            if await self.select(page), Chrome.tabCount > 1 {
                let count = Chrome.tabCount
                Chrome.command("closeTab")
                _ = await self.waitUntil { Chrome.tabCount < count }
            }
            self.pages.remove(at: index)
            self.active = nil
            page.tab = nil
            if let previous, previous !== page, previous.onEvent != nil {
                _ = await self.select(previous)
            }
        }
    }

    private func tick() {
        guard !isBusy, let active, active.onEvent != nil else { return }
        if let tab = EngineCalls.currentTab() {
            if active.tab == nil, !pages.contains(where: { $0.tab == tab }), Chrome.tabCount == pages.count + 1 { active.tab = tab }
            guard active.tab == tab else {
                sendAway(tab, openedBy: active)
                return
            }
            strayTicks = 0
            active.follow(tab)
        } else if EngineCalls.isAvailable { return }
        // Moves the engine's page view into the Socket page it belongs to.
        if let found = Chrome.visiblePageView(), !pages.contains(where: { $0 !== active && $0.owns(found) }) {
            active.take(found)
        }
    }

    /// A site opened a tab of its own. Socket opens the address in one of its tabs and closes this one,
    /// which also keeps the engine's tabs in the same order as `pages`.
    private func sendAway(_ tab: UnsafeRawPointer, openedBy page: BlinkPage) {
        guard Chrome.tabCount > pages.count + 1, !pages.contains(where: { $0.tab == tab }) else { return }
        let url = EngineCalls.url(of: tab)
        strayTicks += 1
        // The address can take a moment to arrive. Give up on one that stays blank.
        guard url?.isWeb == true || strayTicks > 30 else { return }
        strayTicks = 0
        run {
            guard EngineCalls.currentTab() == tab, Chrome.tabCount > self.pages.count + 1 else { return }
            let count = Chrome.tabCount
            Chrome.command("closeTab")
            guard await self.waitUntil({ Chrome.tabCount < count }), page.onEvent != nil,
                  await self.select(page) else { return }
            if let url, url.isWeb { page.onEvent?(.newTab(url: url.absoluteString, background: false)) }
        }
    }
}

// MARK: - Page

@MainActor
final class BlinkPage: NSObject, Page {
    var onEvent: ((PageEvent) -> Void)?
    var view: UIView { container }
    var isTouched: Bool { false }

    private let container = PageContainer()
    private weak var engine: BlinkEngine?
    private var url = ""
    private var title = ""
    private var loading = (isLoading: false, progress: 0.0)
    /// Set while a load Socket asked for has not arrived: the address that was showing before it.
    private var leaving: (from: String, since: Date)?

    /// The engine's own tab for this page.
    fileprivate var tab: UnsafeRawPointer?
    fileprivate let scripts = PageScripts()

    init(engine: BlinkEngine) {
        self.engine = engine
        super.init()
        container.backgroundColor = .systemBackground
        container.onShow = { [weak self] in
            if let self { self.engine?.activate(self) }
        }
    }

    private weak var borrowed: UIView?
    fileprivate func owns(_ view: UIView) -> Bool { borrowed === view }

    fileprivate func take(_ page: UIView) {
        borrowed = page
        guard page.superview !== container else { return }
        container.subviews.forEach { $0.removeFromSuperview() }
        page.removeFromSuperview()
        page.translatesAutoresizingMaskIntoConstraints = true
        page.frame = container.bounds
        page.autoresizingMask = [.flexibleWidth, .flexibleHeight]
        page.isHidden = false
        container.addSubview(page)
    }

    /// Passes on what changed in the engine's tab since the last look.
    fileprivate func follow(_ tab: UnsafeRawPointer) {
        let now = EngineCalls.loading(of: tab)
        let changed = now.isLoading != loading.isLoading || (now.isLoading && abs(now.progress - loading.progress) > 0.02)
        let pending = leaving != nil
        defer {
            if changed || (pending && leaving == nil) {
                loading = now
                onEvent?(.loading(now.isLoading, progress: now.isLoading ? now.progress : 1))
            }
        }
        guard let address = EngineCalls.url(of: tab), address.isWeb else {
            if let leaving, !now.isLoading, leaving.since.timeIntervalSinceNow < -12 {
                self.leaving = nil
                onEvent?(.failed(url: url, message: "No page arrived. Try again."))
            }
            return
        }
        let next = address.absoluteString
        if let leaving {
            if next == leaving.from, now.isLoading || leaving.since.timeIntervalSinceNow > -1.5 { return }
            self.leaving = nil
            // Wherever the load ended up stands in for the address Socket asked for.
            arrive(at: next, replace: true)
        } else if next != url {
            arrive(at: next, replace: false)
        }
        let text = EngineCalls.title(of: tab)
        guard !scripts.take(text, in: tab), text != title else { return }
        title = text
        onEvent?(.title(text.isEmpty ? address.host() ?? next : text))
    }

    private func arrive(at next: String, replace: Bool) {
        let isSamePage = next.split(separator: "#").first == url.split(separator: "#").first
        url = next
        if !isSamePage {
            scripts.cancel()
            title = ""
        }
        onEvent?(.url(next, replace: replace))
    }

    fileprivate func report(url next: String, title: String?) {
        if leaving != nil || next != url {
            leaving = nil
            url = next
            onEvent?(.url(next, replace: false))
        }
        onEvent?(.title(title ?? URL(string: next)?.host() ?? next))
    }

    func load(_ target: URL) {
        engine?.activate(self) { [weak self] in
            guard let self else { return }
            // Only the currently selected pointer may be dereferenced.
            let from = EngineCalls.currentTab().flatMap { EngineCalls.url(of: $0)?.absoluteString } ?? ""
            self.leaving = (from: from, since: Date())
            self.scripts.cancel()
            self.title = ""
            self.url = target.absoluteString
            self.loading = (true, 0.05)
            self.onEvent?(.loading(true, progress: 0.05))
            Chrome.load(target.absoluteString)
        }
    }

    func restore(_ state: Any, url: URL) { load(url) }
    func savedState() -> Any? { url }

    private func command(_ name: String) {
        engine?.activate(self) { Chrome.command(name) }
    }

    func goBack() { command("back") }
    func goForward() { command("forward") }
    func reload() { command("reload") }
    func stop() { command("stop") }

    func snapshot(_ done: @escaping (UIImage?) -> Void) {
        guard container.bounds.width > 0, container.bounds.height > 0 else { return done(nil) }
        let renderer = UIGraphicsImageRenderer(bounds: container.bounds)
        done(renderer.image { _ in _ = container.drawHierarchy(in: container.bounds, afterScreenUpdates: false) })
    }

    func evaluate(_ source: String, _ done: @escaping (Result<Any, Error>) -> Void) {
        guard let tab, EngineCalls.currentTab() == tab, EngineCalls.url(of: tab)?.isWeb == true else {
            done(.failure(HostError("The page is not ready")))
            return
        }
        scripts.run(source, in: tab, done)
    }

    func whenPainted(_ done: @escaping () -> Void) {
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(50))
            done()
        }
    }

    func close() {
        onEvent = nil
        scripts.cancel()
        container.endEditing(true)
        container.removeFromSuperview()
        engine?.remove(self)
    }
}

/// Tells its page when the interface brings it on screen.
private final class PageContainer: UIView {
    var onShow: (() -> Void)?
    override var isHidden: Bool {
        didSet { if !isHidden, oldValue { onShow?() } }
    }
}

// MARK: - Before the engine starts

private enum Startup {
    static let allowAds = "socketAllowAds"
    static let clearData = "socketClearData"

    /// Socket's own tabs, bookmarks and keys are stored elsewhere and stay.
    static func clearSiteData() {
        guard UserDefaults.standard.bool(forKey: clearData) else { return }
        let files = FileManager.default
        var failed = false
        for folder in [URL.applicationSupportDirectory, URL.cachesDirectory].map({ $0.appending(path: "Chromium") })
        where files.fileExists(atPath: folder.path) {
            do { try files.removeItem(at: folder) } catch {
                failed = true
                note("could not clear \(folder.lastPathComponent): \(error)")
            }
        }
        HTTPCookieStorage.shared.removeCookies(since: .distantPast)
        // Try again next time rather than claim it is gone.
        if !failed { UserDefaults.standard.removeObject(forKey: clearData) }
    }

    /// The engine shows its welcome screens until this marker file exists.
    static func skipWelcome() {
        let folder = URL.applicationSupportDirectory.appending(path: "Chromium")
        let marker = folder.appending(path: "First Run")
        guard !FileManager.default.fileExists(atPath: marker.path) else { return }
        do {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try Data().write(to: marker)
        } catch {
            note("could not skip the welcome screens: \(error)")
        }
    }

    /// Ads and trackers fail to resolve inside the engine. It takes extra switches from these settings.
    static func blockDomains() {
        let defaults = UserDefaults.standard
        var rules = ""
        if !defaults.bool(forKey: allowAds),
           let file = Bundle.main.url(forResource: "blocked", withExtension: "txt"),
           let list = try? String(contentsOf: file, encoding: .utf8) {
            rules = list.split(whereSeparator: \.isNewline)
                .map { "MAP \($0) ^NOTFOUND,MAP *.\($0) ^NOTFOUND" }
                .joined(separator: ",")
        }
        defaults.set(!rules.isEmpty, forKey: "EnableFreeformCommandLineFlags")
        defaults.set(rules.isEmpty ? "" : "--host-resolver-rules=" + rules, forKey: "FreeformCommandLineFlag1")
    }
}

/// Socket's own launch screen, over the engine app while it starts.
@MainActor
private enum Cover {
    static var window: UIWindow?
    static var isDone = false

    static func watch() {
        for name in [UIScene.willConnectNotification, UIScene.didActivateNotification] {
            NotificationCenter.default.addObserver(forName: name, object: nil, queue: .main) { note in
                let scene = note.object as? UIWindowScene
                MainActor.assumeIsolated { if let scene { show(on: scene) } }
            }
        }
    }

    private static func show(on scene: UIWindowScene) {
        guard window == nil, !isDone else { return }
        let screen = UIViewController()
        screen.view.backgroundColor = .black
        let mark = UILabel()
        mark.text = "socket"
        mark.textColor = .white
        mark.font = .monospacedSystemFont(ofSize: 30, weight: .heavy)
        mark.translatesAutoresizingMaskIntoConstraints = false
        screen.view.addSubview(mark)
        NSLayoutConstraint.activate([
            mark.centerXAnchor.constraint(equalTo: screen.view.centerXAnchor),
            mark.centerYAnchor.constraint(equalTo: screen.view.centerYAnchor),
        ])
        UIView.animate(withDuration: 0.6, delay: 0, options: [.repeat, .autoreverse]) { mark.alpha = 0.35 }
        let cover = UIWindow(windowScene: scene)
        cover.windowLevel = .normal + 2
        cover.rootViewController = screen
        cover.isHidden = false
        window = cover
        // If Socket never gets going, show what is underneath instead of a black screen for ever.
        lift(after: 15)
    }

    static func lift(after seconds: Double) {
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(seconds))
            guard let cover = window else { return }
            isDone = true
            window = nil
            UIView.animate(withDuration: 0.25, animations: { cover.alpha = 0 }) { _ in cover.isHidden = true }
        }
    }
}

// MARK: - Start

@MainActor
private enum Launcher {
    static var window: UIWindow?
    static var timer: Timer?

    static func installHooks() {
        afterPointer("LocationBarMediator", "setTemplateURLService:") {
            if let loader = $0 as? NSObject { Chrome.loaders.add(loader) }
        }
        hook("LocationBarSteadyViewMediator", "setConsumer:") { original, name in
            typealias Call = @convention(c) (AnyObject, Selector, AnyObject?) -> Void
            let block: @convention(block) (AnyObject, AnyObject?) -> Void = { me, consumer in
                unsafeBitCast(original, to: Call.self)(me, name, consumer)
                if consumer != nil, let source = me as? NSObject { EngineCalls.tabSources.add(source) }
            }
            return block
        }
        after("BrowserViewController", "viewDidLoad") { controller in
            guard let controller = controller as? UIViewController else { return }
            Chrome.browsers.add(controller)
            EngineCalls.tabSources.add(controller)
        }
        after("BrowserViewController", "displayTabViewIfActive") { controller in
            if let source = controller as? NSObject { EngineCalls.tabSources.add(source) }
        }
        after("HandoffManager", "updateUserActivity") { manager in
            guard let manager = manager as? NSObject,
                  let activity = manager.value(forKey: "userActivity") as? NSUserActivity,
                  let url = activity.webpageURL else { return }
            Chrome.onURL?(url.absoluteString, activity.title)
        }
        for name in ["ToolbarViewController", "AdaptiveToolbarViewController"] {
            afterBool(name, "setCanGoBack:") {
                Chrome.canBack = $0
                Chrome.onHistory?(Chrome.canBack, Chrome.canForward)
            }
        }
        afterBool("AdaptiveToolbarViewController", "setCanGoForward:") {
            Chrome.canForward = $0
            Chrome.onHistory?(Chrome.canBack, Chrome.canForward)
        }
        hook("ToolbarViewController", "setCanGoForward:animated:") { original, name in
            typealias Call = @convention(c) (AnyObject, Selector, Bool, Bool) -> Void
            let block: @convention(block) (AnyObject, Bool, Bool) -> Void = { me, value, animated in
                unsafeBitCast(original, to: Call.self)(me, name, value, animated)
                Chrome.canForward = value
                Chrome.onHistory?(Chrome.canBack, value)
            }
            return block
        }
        hook("ToolbarViewController", "setNTPVisible:isStartSurface:isLoading:loadingProgress:") { original, name in
            typealias Call = @convention(c) (AnyObject, Selector, Bool, Bool, Bool, Double) -> Void
            let block: @convention(block) (AnyObject, Bool, Bool, Bool, Double) -> Void = { me, ntp, start, loading, progress in
                unsafeBitCast(original, to: Call.self)(me, name, ntp, start, loading, progress)
                Chrome.onLoading?(loading, progress)
            }
            return block
        }
        afterBool("AdaptiveToolbarViewController", "setLoadingState:") {
            Chrome.isLoading = $0
            Chrome.onLoading?($0, Chrome.progress)
        }
        hook("AdaptiveToolbarViewController", "setLoadingProgressFraction:") { original, name in
            typealias Call = @convention(c) (AnyObject, Selector, Double) -> Void
            let block: @convention(block) (AnyObject, Double) -> Void = { me, value in
                unsafeBitCast(original, to: Call.self)(me, name, value)
                Chrome.progress = value
                Chrome.onLoading?(Chrome.isLoading, value)
            }
            return block
        }
    }

    /// The engine app's first-launch screens have to be finished before Socket covers it.
    static func isWelcoming(_ window: UIWindow) -> Bool {
        guard let screen = NSClassFromString("PromoStyleViewController") else { return false }
        var next = window.rootViewController?.presentedViewController
        while let controller = next {
            let shown = (controller as? UINavigationController)?.topViewController ?? controller
            if shown.isKind(of: screen) { return true }
            next = controller.presentedViewController
        }
        return false
    }

    /// Puts Socket on screen once the engine app has a browser to drive.
    static func waitForEngine() {
        timer = Timer.scheduledTimer(withTimeInterval: 0.25, repeats: true) { _ in
            MainActor.assumeIsolated {
                guard Chrome.isReady, window == nil,
                      let scene = UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene })
                          .first(where: { $0.activationState == .foregroundActive }),
                      let under = scene.windows.first(where: { $0.isKeyWindow && $0 !== Cover.window })
                          ?? scene.windows.first(where: { $0 !== Cover.window }),
                      !isWelcoming(under) else { return }
                timer?.invalidate()
                Chrome.window = under
                // Leave exactly one engine tab, the unused one.
                Chrome.openTab()
                Task { @MainActor in
                    try? await Task.sleep(for: .milliseconds(500))
                    var tries = Chrome.tabCount
                    while Chrome.tabCount > 1, tries > 0 {
                        let before = Chrome.tabCount
                        Chrome.showTab(0)
                        try? await Task.sleep(for: .milliseconds(60))
                        guard Chrome.tabCount > 1 else { break }
                        Chrome.command("closeTab")
                        for _ in 0..<20 where Chrome.tabCount >= before {
                            try? await Task.sleep(for: .milliseconds(30))
                        }
                        tries -= 1
                    }
                    let top = UIWindow(windowScene: scene)
                    top.windowLevel = .normal + 1
                    top.rootViewController = ShellController()
                    top.makeKeyAndVisible()
                    window = top
                    Cover.lift(after: 0.7) // time for the interface to draw
                    note("Socket is on screen, \(Chrome.browsers.count) browsers, \(Chrome.loaders.count) loaders, \(Chrome.tabCount) tabs")
                }
            }
        }
    }
}

@_cdecl("socket_blink_start")
func socketBlinkStart() {
    MainActor.assumeIsolated {
        note("starting")
        Startup.clearSiteData()
        Startup.skipWelcome()
        Startup.blockDomains()
        Cover.watch()
        Launcher.installHooks()
        Launcher.waitForEngine()
    }
}
