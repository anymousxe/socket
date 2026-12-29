// Direct calls into the Blink build Socket is packed with. engine.json lists where each function sits
// in that exact build (made by ios/blink-symbols.py); a different build is refused by its id.
import Foundation
import MachO
import UIKit

@MainActor
enum EngineCalls {
    /// Objects in the engine app that know which tab it is showing. Some belong to parts that are
    /// not in use and know nothing, so all of them are asked.
    static let tabSources = NSHashTable<NSObject>.weakObjects()

    private static let addresses: [String: UnsafeRawPointer]? = find()
    private static var scriptsAllowed = false

    private static var hasGivenUp = false

    static var isAvailable: Bool { addresses != nil && !hasGivenUp }

    /// Goes back to following the engine app's own interface: no page scripts, but pages still open.
    static func giveUp(_ reason: String) {
        guard isAvailable else { return }
        hasGivenUp = true
        note("direct engine calls are off: \(reason)")
    }

    private static func find() -> [String: UnsafeRawPointer]? {
        struct Table: Decodable {
            let uuid: String
            let offsets: [String: Int]
        }
        guard let file = Bundle.main.url(forResource: "engine", withExtension: "json"),
              let table = try? JSONDecoder().decode(Table.self, from: Data(contentsOf: file)) else {
            note("engine.json is missing")
            return nil
        }
        for index in 0..<_dyld_image_count() {
            guard let name = _dyld_get_image_name(index), String(cString: name).hasSuffix("/chrome_framework"),
                  let header = _dyld_get_image_header(index) else { continue }
            let base = UnsafeRawPointer(header)
            guard buildID(base) == table.uuid else {
                note("the engine is not the build engine.json was made for")
                return nil
            }
            return table.offsets.mapValues { base + $0 }
        }
        note("the engine is not loaded")
        return nil
    }

    private static func buildID(_ base: UnsafeRawPointer) -> String? {
        let header = base.load(as: mach_header_64.self)
        var command = base + MemoryLayout<mach_header_64>.size
        for _ in 0..<header.ncmds {
            let load = command.load(as: load_command.self)
            if load.cmd == UInt32(LC_UUID) {
                return UUID(uuid: command.loadUnaligned(fromByteOffset: 8, as: uuid_t.self)).uuidString
            }
            command += Int(load.cmdsize)
        }
        return nil
    }

    /// The tab the engine shows, or nil when it is not the kind of object these calls are made for.
    static func currentTab() -> UnsafeRawPointer? {
        let name = NSSelectorFromString("currentWebState")
        guard isAvailable, let vtable = addresses?["vtable"] else { return nil }
        typealias Call = @convention(c) (AnyObject, Selector) -> UnsafeRawPointer?
        for source in tabSources.allObjects where source.responds(to: name) {
            if let tab = unsafeBitCast(source.method(for: name), to: Call.self)(source, name),
               tab.load(as: UnsafeRawPointer.self) == vtable + 16 { return tab }
        }
        return nil
    }

    static func url(of tab: UnsafeRawPointer) -> URL? {
        guard let get = addresses?["url"], let convert = addresses?["nsurl"] else { return nil }
        typealias Get = @convention(c) (UnsafeRawPointer) -> UnsafeRawPointer
        typealias Convert = @convention(c) (UnsafeRawPointer) -> Unmanaged<NSURL>?
        let address = unsafeBitCast(get, to: Get.self)(tab)
        return unsafeBitCast(convert, to: Convert.self)(address)?.takeUnretainedValue() as URL?
    }

    /// The engine keeps text of up to 11 UTF-16 units in place and points to anything longer.
    static func title(of tab: UnsafeRawPointer) -> String {
        guard let get = addresses?["title"] else { return "" }
        typealias Get = @convention(c) (UnsafeRawPointer) -> UnsafeRawPointer
        let text = unsafeBitCast(get, to: Get.self)(tab)
        let tail = text.load(fromByteOffset: 23, as: UInt8.self)
        let isLong = tail & 0x80 != 0
        let count = isLong ? text.load(fromByteOffset: 8, as: Int.self) : Int(tail)
        guard count > 0, count <= (isLong ? 65_536 : 11) else { return "" }
        let start = isLong ? text.load(as: UnsafeRawPointer.self) : text
        return String(decoding: UnsafeBufferPointer(start: start.assumingMemoryBound(to: UInt16.self), count: count), as: UTF16.self)
    }

    static func loading(of tab: UnsafeRawPointer) -> (isLoading: Bool, progress: Double) {
        guard let isLoading = addresses?["isLoading"], let progress = addresses?["progress"] else { return (false, 1) }
        typealias IsLoading = @convention(c) (UnsafeRawPointer) -> Bool
        typealias Progress = @convention(c) (UnsafeRawPointer) -> Double
        return (unsafeBitCast(isLoading, to: IsLoading.self)(tab), unsafeBitCast(progress, to: Progress.self)(tab))
    }

    static func run(_ script: String, in tab: UnsafeRawPointer) {
        guard let run = addresses?["run"], let allow = addresses?["allowScripts"] else { return }
        if !scriptsAllowed {
            unsafeBitCast(allow, to: (@convention(c) () -> Void).self)()
            scriptsAllowed = true
        }
        typealias Run = @convention(c) (UnsafeRawPointer, NSString) -> Void
        unsafeBitCast(run, to: Run.self)(tab, script as NSString)
    }
}

/// Scripts Socket runs in a page. The engine call gives nothing back, so the script leaves its answer
/// in the page's title for a moment, under a name made up for that one call.
@MainActor
final class PageScripts {
    typealias Done = (Result<Any, Error>) -> Void

    private static let mark = "socket-"
    private var waiting: [String: Done] = [:]
    private var pieces: [String: [String]] = [:]

    static func isAnswer(_ title: String) -> Bool {
        title.range(of: "^socket-[0-9a-f]{32}:[0-9]+/[0-9]+:", options: .regularExpression) != nil
    }

    func run(_ source: String, in tab: UnsafeRawPointer, _ done: @escaping Done) {
        let name = Self.mark + UUID().uuidString.replacingOccurrences(of: "-", with: "").lowercased() + ":"
        waiting[name] = done
        EngineCalls.run("""
        (async () => {
        const pack = (value) => encodeURIComponent(JSON.stringify(value));
        let answer;
        try { const value = await (
        \(source)
        ); answer = pack({ value: value === undefined ? null : value }); }
        catch (error) { answer = pack({ error: String((error && error.message) || error) }); }
        if (answer.length > 60000) answer = pack({ error: "The answer was too long" });
        const wait = (ms) => new Promise((next) => setTimeout(next, ms));
        while (/^socket-[0-9a-f]{32}:/.test(document.title)) await wait(60);
        const title = document.title, parts = answer.match(/[^]{1,3000}/g);
        for (let i = 0; i < parts.length; i++) {
          const text = "\(name)" + i + "/" + parts.length + ":" + parts[i];
          const taken = new Promise((next) => addEventListener("\(name)" + i, next, { once: true }));
          document.title = text;
          await Promise.race([taken, wait(3000)]);
          if (document.title !== text) return;
        }
        document.title = title;
        })()
        """, in: tab)
    }

    /// Hands a title over if it is part of an answer. Returns whether it was one.
    func take(_ title: String, in tab: UnsafeRawPointer) -> Bool {
        guard Self.isAnswer(title) else { return false }
        let fields = title.split(separator: ":", maxSplits: 2, omittingEmptySubsequences: false)
        let name = String(fields[0]) + ":", place = fields[1].split(separator: "/").compactMap { Int($0) }
        guard waiting[name] != nil, place.count == 2, place[1] <= 20, place[0] == pieces[name, default: []].count else { return true }
        pieces[name, default: []].append(String(fields[2]))
        EngineCalls.run("dispatchEvent(new Event(\"\(name)\(place[0])\"))", in: tab)
        guard place[0] + 1 == place[1], let done = waiting.removeValue(forKey: name) else { return true }
        let text = (pieces.removeValue(forKey: name) ?? []).joined().removingPercentEncoding ?? ""
        let answer = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any]
        if let message = answer?["error"] as? String {
            done(.failure(HostError(message)))
        } else if let value = answer?["value"] {
            done(.success(value))
        } else {
            done(.failure(HostError("The page gave no usable answer")))
        }
        return true
    }

    func cancel() {
        let left = waiting.values
        waiting.removeAll()
        pieces.removeAll()
        for done in left { done(.failure(HostError("The page changed"))) }
    }
}
