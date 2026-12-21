import CryptoKit
import Foundation
import OSLog

/// Pinned notes per notes folder (SPEC "Panel anatomy", sections and pins). A normal run keeps them
/// in ~/Library/Application Support/Margin/pins.json, never in a note, since file safety invariant 1
/// rules out a `pinned:` key. With no file, as in tests and isolated runs, they live in memory.
@MainActor final class PinStore {
    struct Contents: Codable, Equatable {
        var roots: [String: [String]] = [:]
        var version = 1
    }

    static var standardFile: URL {
        URL.applicationSupportDirectory.appendingPathComponent("Margin/pins.json")
    }

    let file: URL?
    private var contents: Contents

    init(file: URL?) {
        self.file = file
        contents = file.flatMap(Self.read) ?? Contents()
    }

    /// A file that does not decode holds other folders' pins, so it moves to pins.json.bad and the
    /// next save cannot overwrite it.
    private static func read(_ file: URL) -> Contents? {
        guard let data = try? Data(contentsOf: file) else { return nil }
        do {
            return try JSONDecoder().decode(Contents.self, from: data)
        } catch {
            let aside = file.appendingPathExtension("bad")
            try? FileManager.default.removeItem(at: aside)
            try? FileManager.default.moveItem(at: file, to: aside)
            Logger(subsystem: "com.tayler.margin", category: "pins").error("moved an unreadable pins file aside: \(String(describing: error), privacy: .public)")
            return nil
        }
    }

    /// A notes folder's key: the SHA-256 of its standardized path, in hex.
    static func key(for root: URL) -> String {
        SHA256.hash(data: Data(root.standardizedFileURL.path.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    func pins(in root: URL) -> [NoteID] {
        (contents.roots[Self.key(for: root)] ?? []).map(NoteID.init(relativePath:))
    }

    func set(_ pins: [NoteID], in root: URL) {
        contents.roots[Self.key(for: root)] = pins.isEmpty ? nil : pins.map(\.relativePath)
        guard let file else { return }
        do {
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            let encoder = JSONEncoder()
            encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
            try encoder.encode(contents).write(to: file, options: .atomic)
        } catch {
            Logger(subsystem: "com.tayler.margin", category: "pins").error("could not save pins: \(String(describing: error), privacy: .public)")
        }
    }
}
