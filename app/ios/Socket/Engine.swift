import UIKit

// What the shell needs from a browser engine. WebKit implements it today (WebKitEngine.swift);
// another engine only has to provide these two protocols.

/// `true` means the thing is allowed.
struct Breakers: Equatable {
    var ads = false
    var js = true
    var images = true
    var autoplay = false
    var cookies = false

    init() {}

    init(json: Any?, base: Breakers) {
        self = base
        guard let json = json as? [String: Any] else { return }
        if let value = json["ads"] as? Bool { ads = value }
        if let value = json["js"] as? Bool { js = value }
        if let value = json["images"] as? Bool { images = value }
        if let value = json["autoplay"] as? Bool { autoplay = value }
        if let value = json["cookies"] as? Bool { cookies = value }
    }
}

struct Blocking {
    var domains: [String] = []
    var sites: [String: Breakers] = [:]
    var defaults = Breakers()

    init() {}

    init(json: [String: Any]) {
        defaults = Breakers(json: json["defaults"], base: Breakers())
        let rules = json["rules"] as? [Any] ?? []
        let named = rules.compactMap { (($0 as? [String: Any])?["domain"] as? String)?.lowercased() }
        domains = Set(named.filter(Blocking.isDomain)).sorted()
        for (host, value) in json["sites"] as? [String: Any] ?? [:] {
            sites[host.lowercased()] = Breakers(json: value, base: defaults)
        }
    }

    /// The interface may store "example.com" for www.example.com, or the other way round.
    func breakers(for host: String) -> Breakers {
        let host = host.lowercased()
        let bare = host.hasPrefix("www.") ? String(host.dropFirst(4)) : host
        return sites[host] ?? sites[bare] ?? sites["www." + bare] ?? defaults
    }

    private static func isDomain(_ text: String) -> Bool {
        let allowed = Set("abcdefghijklmnopqrstuvwxyz0123456789.-_")
        return text.contains(".") && !text.hasPrefix(".") && !text.hasSuffix(".") && text.allSatisfy(allowed.contains)
    }
}

enum PageEvent {
    case url(String, replace: Bool)
    case title(String)
    case loading(Bool, progress: Double)
    case history(canBack: Bool, canForward: Bool)
    case blocked(count: Int, url: String)
    case newTab(url: String, background: Bool)
    case share(URL)
    case failed(url: String, message: String)
    case scrolled(y: Double)
    case pulled(distance: Double, state: String)
    case crashed
}

@MainActor
protocol Page: AnyObject {
    var view: UIView { get }
    var onEvent: ((PageEvent) -> Void)? { get set }
    /// A finger is on the page right now.
    var isTouched: Bool { get }

    func load(_ url: URL)
    /// Brings back a page put away with `savedState`, including its history and scroll position.
    func restore(_ state: Any, url: URL)
    func savedState() -> Any?
    func goBack()
    func goForward()
    func reload()
    func stop()
    func snapshot(_ done: @escaping (UIImage?) -> Void)
    func evaluate(_ source: String, _ done: @escaping (Result<Any, Error>) -> Void)
    /// Calls back once the page has drawn a frame, or soon after if it cannot.
    func whenPainted(_ done: @escaping () -> Void)
    func close()
}

@MainActor
protocol Engine: AnyObject {
    func makePage(isPrivate: Bool) -> Page
    func setBlocking(_ blocking: Blocking, _ done: @escaping () -> Void)
    /// Runs `action` as soon as blocking is in place.
    func whenReady(_ action: @escaping () -> Void)
    /// Forgets everything private pages stored.
    func endPrivateSession()
    /// Deletes cookies, logins and caches. Answers true when that happens at the next launch instead.
    func clearSiteData(_ done: @escaping (Bool) -> Void)
}

@MainActor
protocol Presenter: AnyObject {
    /// Returns false when it cannot be shown now. `page` is the page asking; hidden pages may not ask.
    func present(_ controller: UIViewController, for page: Page?) -> Bool
}

struct HostError: LocalizedError {
    let message: String
    init(_ message: String) { self.message = message }
    var errorDescription: String? { message }
}

/// Passes on the first answer it is given and ignores the rest.
@MainActor
final class Once<Value> {
    private var action: ((Value) -> Void)?
    init(_ action: @escaping (Value) -> Void) { self.action = action }

    func fire(_ value: Value) {
        let action = self.action
        self.action = nil
        action?(value)
    }

    func fire(_ value: Value, after seconds: Double) {
        Task { @MainActor in
            try? await Task.sleep(for: .seconds(seconds))
            self.fire(value)
        }
    }
}
