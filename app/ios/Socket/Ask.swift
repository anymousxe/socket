import Foundation
import LocalAuthentication
import Security

/// API keys for Ask. They live in the Keychain on this phone only and never go back to the interface.
enum KeyStore {
    struct Entry: Codable {
        let key: String
        let base: String?
    }

    static let providers = ["gemini", "openai", "anthropic", "openrouter", "groq", "custom"]
    private static let service = "app.socket.ask"

    private static func query(_ provider: String) -> [String: Any] {
        [
            kSecClass as String: kSecClassGenericPassword,
            kSecAttrService as String: service,
            kSecAttrAccount as String: provider,
        ]
    }

    static func save(_ entry: Entry, for provider: String) throws {
        let data = try JSONEncoder().encode(entry)
        let changes: [String: Any] = [
            kSecValueData as String: data,
            kSecAttrAccessible as String: kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
        ]
        let update = SecItemUpdate(query(provider) as CFDictionary, changes as CFDictionary)
        if update == errSecSuccess { return }
        guard update == errSecItemNotFound else { throw HostError("The key could not be updated (\(update))") }
        var item = query(provider)
        item[kSecValueData as String] = data
        item[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let status = SecItemAdd(item as CFDictionary, nil)
        guard status == errSecSuccess else { throw HostError("The key could not be saved (\(status))") }
    }

    static func load(_ provider: String) -> Entry? {
        var item = query(provider)
        item[kSecReturnData as String] = true
        var found: CFTypeRef?
        guard SecItemCopyMatching(item as CFDictionary, &found) == errSecSuccess, let data = found as? Data else { return nil }
        return try? JSONDecoder().decode(Entry.self, from: data)
    }

    static func remove(_ provider: String) throws {
        let status = SecItemDelete(query(provider) as CFDictionary)
        guard status == errSecSuccess || status == errSecItemNotFound else {
            throw HostError("The key could not be removed (\(status))")
        }
    }
}

/// Sends the interface's request to the provider the key belongs to, and nowhere else.
final class AskClient: NSObject, URLSessionTaskDelegate {
    static let shared = AskClient()

    private static let origins = [
        "gemini": "https://generativelanguage.googleapis.com",
        "openai": "https://api.openai.com",
        "anthropic": "https://api.anthropic.com",
        "openrouter": "https://openrouter.ai",
        "groq": "https://api.groq.com",
    ]
    private static let maxBytes = 8 * 1024 * 1024

    private let session: URLSession = {
        let configuration = URLSessionConfiguration.ephemeral
        configuration.timeoutIntervalForRequest = 90
        configuration.timeoutIntervalForResource = 90
        configuration.httpCookieStorage = nil
        configuration.urlCache = nil
        return URLSession(configuration: configuration)
    }()

    /// An https address with nothing in it that could hide where the key goes.
    static func cleanBase(_ text: String) throws -> String {
        var text = text.trimmingCharacters(in: .whitespacesAndNewlines)
        while text.hasSuffix("/") { text.removeLast() }
        guard let parts = URLComponents(string: text), parts.scheme?.lowercased() == "https",
              let host = parts.host, !host.isEmpty, parts.user == nil, parts.password == nil,
              parts.query == nil, parts.fragment == nil else {
            throw HostError("The address must start with https:// and have no ? or # in it")
        }
        return text
    }

    static func request(provider: String, entry: KeyStore.Entry, options: [String: Any]) throws -> URLRequest {
        guard let base = origins[provider] ?? entry.base else { throw HostError("That provider has no address") }
        guard let path = options["path"] as? String, path.hasPrefix("/"), !path.hasPrefix("//"),
              let url = URL(string: base + path), url.scheme?.lowercased() == "https",
              url.host() == URL(string: base)?.host(), url.port == URL(string: base)?.port, url.user() == nil else {
            throw HostError("Bad request address")
        }
        let method = options["method"] as? String ?? "GET"
        guard method == "GET" || method == "POST" else { throw HostError("Bad request method") }

        var request = URLRequest(url: url)
        request.httpMethod = method
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if method == "POST" {
            request.httpBody = Data((options["body"] as? String ?? "{}").utf8)
            request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        }
        switch provider {
        case "gemini":
            request.setValue(entry.key, forHTTPHeaderField: "x-goog-api-key")
        case "anthropic":
            request.setValue(entry.key, forHTTPHeaderField: "x-api-key")
            request.setValue("2026-10-21", forHTTPHeaderField: "anthropic-version")
        default:
            request.setValue("Bearer \(entry.key)", forHTTPHeaderField: "Authorization")
        }
        return request
    }

    func send(_ request: URLRequest) async throws -> [String: Any] {
        let (data, response) = try await session.data(for: request, delegate: self)
        guard let response = response as? HTTPURLResponse else { throw HostError("No answer from the provider") }
        guard data.count <= Self.maxBytes else { throw HostError("The answer was too large") }
        return ["status": response.statusCode, "body": String(decoding: data, as: UTF8.self)]
    }

    /// A redirect could carry the key to another server, so none is followed.
    func urlSession(
        _ session: URLSession, task: URLSessionTask, willPerformHTTPRedirection response: HTTPURLResponse,
        newRequest request: URLRequest, completionHandler: @escaping (URLRequest?) -> Void
    ) {
        completionHandler(nil)
    }
}

/// Face ID, Touch ID or the phone's passcode.
enum Owner {
    static func unlock(_ reason: String) async throws -> Bool {
        let context = LAContext()
        var problem: NSError?
        guard context.canEvaluatePolicy(.deviceOwnerAuthentication, error: &problem) else {
            throw HostError("Set a passcode on this iPhone first")
        }
        return await withUnsafeContinuation { done in
            context.evaluatePolicy(.deviceOwnerAuthentication, localizedReason: reason) { passed, _ in
                done.resume(returning: passed)
            }
        }
    }
}
