import UIKit
import WebKit

@MainActor
final class WebKitEngine: Engine {
    static let adsIdentifier = "socket-ads"
    /// Our scripts run apart from the page's own, so a page cannot tamper with them.
    static let world = WKContentWorld.world(name: "Socket")

    weak var presenter: Presenter?
    let downloads = Downloads()

    private(set) var blocking = Blocking()
    /// Goes up whenever a compiled list changes, so pages know to pick up the new one.
    private(set) var generation = 0

    private var ads: WKContentRuleList?
    private var images: WKContentRuleList?
    private var cookies: WKContentRuleList?
    private var compiling = 0
    private var waiting: [() -> Void] = []
    private var privateStore: WKWebsiteDataStore?
    private let pages = NSHashTable<WebKitPage>.weakObjects()

    // The autoplay script replaces play(), which only works from inside the page's own world, and
    // has to be there before the page's first script. Embedded players live in frames.
    private let autoplayScript = WebKitEngine.script("autoplay", mainFrameOnly: false, world: .page)
    private let cookieScript = WebKitEngine.script("cookies", mainFrameOnly: true, world: WebKitEngine.world)

    init(presenter: Presenter) {
        self.presenter = presenter
        downloads.presenter = presenter
        compile("socket-images", [Self.rule(["url-filter": ".*", "resource-type": ["image"]], "block")]) { [weak self] in self?.images = $0 }
        compile("socket-cookies", [Self.rule(["url-filter": ".*", "load-type": ["third-party"]], "block-cookies")]) { [weak self] in self?.cookies = $0 }
    }

    func makePage(isPrivate: Bool) -> Page {
        let configuration = WKWebViewConfiguration()
        configuration.websiteDataStore = isPrivate ? privateSession() : .default()
        configuration.applicationNameForUserAgent = Self.browserName
        configuration.allowsInlineMediaPlayback = true
        configuration.mediaTypesRequiringUserActionForPlayback = blocking.defaults.autoplay ? [] : .all
        configuration.preferences.isElementFullscreenEnabled = true
        let page = WebKitPage(engine: self, configuration: configuration)
        pages.add(page)
        return page
    }

    func endPrivateSession() {
        privateStore = nil
    }

    func clearSiteData(_ done: @escaping (Bool) -> Void) {
        WKWebsiteDataStore.default().removeData(
            ofTypes: WKWebsiteDataStore.allWebsiteDataTypes(), modifiedSince: .distantPast
        ) { done(false) }
    }

    func whenReady(_ action: @escaping () -> Void) {
        if compiling == 0 { action() } else { waiting.append(action) }
    }

    func setBlocking(_ next: Blocking, _ done: @escaping () -> Void) {
        let domainsChanged = next.domains != blocking.domains
        blocking = next
        if domainsChanged {
            if next.domains.isEmpty {
                ads = nil
                generation += 1
            } else {
                compile(Self.adsIdentifier, next.domains.map { Self.adRule($0) }) { [weak self] list in
                    // A newer set of domains may have arrived while this one compiled.
                    guard let self, self.blocking.domains == next.domains else { return }
                    self.ads = list
                }
            }
        }
        whenReady { [weak self] in
            for page in self?.pages.allObjects ?? [] { page.refreshBreakers() }
            done()
        }
    }

    func ruleLists(for breakers: Breakers) -> [WKContentRuleList] {
        [breakers.ads ? nil : ads, breakers.images ? nil : images, breakers.cookies ? nil : cookies].compactMap { $0 }
    }

    func scripts(for breakers: Breakers) -> [WKUserScript] {
        [breakers.autoplay ? nil : autoplayScript, breakers.cookies ? nil : cookieScript].compactMap { $0 }
    }

    // MARK: Private

    private func privateSession() -> WKWebsiteDataStore {
        if let privateStore { return privateStore }
        let store = WKWebsiteDataStore.nonPersistent()
        privateStore = store
        return store
    }

    private func compile(_ identifier: String, _ rules: [[String: Any]], _ use: @escaping (WKContentRuleList?) -> Void) {
        guard let store = WKContentRuleListStore.default(),
              let data = try? JSONSerialization.data(withJSONObject: rules) else { return }
        compiling += 1
        store.compileContentRuleList(
            forIdentifier: identifier,
            encodedContentRuleList: String(decoding: data, as: UTF8.self)
        ) { [weak self] list, error in
            if let error { journal.error("Rule list \(identifier, privacy: .public) failed: \(error.localizedDescription, privacy: .public)") }
            use(list)
            self?.finishedCompiling()
        }
    }

    private func finishedCompiling() {
        generation += 1
        compiling -= 1
        guard compiling == 0 else { return }
        let ready = waiting
        waiting = []
        for action in ready { action() }
    }

    /// Blocks the domain and its subdomains when another site asks for them.
    private static func adRule(_ domain: String) -> [String: Any] {
        let name = domain.replacingOccurrences(of: ".", with: "\\.")
        return rule(["url-filter": "^[^:]+://+([^:/]+\\.)?\(name)[:/]", "load-type": ["third-party"]], "block")
    }

    private static func rule(_ trigger: [String: Any], _ action: String) -> [String: Any] {
        ["trigger": trigger, "action": ["type": action]]
    }

    private static func script(_ name: String, mainFrameOnly: Bool, world: WKContentWorld) -> WKUserScript? {
        guard let url = Bundle.main.url(forResource: name, withExtension: "js"),
              let source = try? String(contentsOf: url, encoding: .utf8) else { return nil }
        return WKUserScript(source: source, injectionTime: .atDocumentStart, forMainFrameOnly: mainFrameOnly, in: world)
    }

    /// Without this, sites that sniff for a browser treat the app as an embedded view.
    private static let browserName: String = {
        let version = UIDevice.current.systemVersion.split(separator: ".").prefix(2).joined(separator: ".")
        return "Version/\(version) Mobile/15E148 Safari/604.1"
    }()
}
