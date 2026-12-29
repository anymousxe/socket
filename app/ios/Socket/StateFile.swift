import Foundation

/// The interface's saved state. An actor, so reads and writes happen one at a time and in order.
actor StateFile {
    private let url = URL.applicationSupportDirectory.appending(path: "state.json")

    func load() -> String? {
        try? String(contentsOf: url, encoding: .utf8)
    }

    func save(_ json: String) throws {
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(json.utf8).write(to: url, options: .atomic)
    }
}
