import Foundation

/// keybindings.json in Margin's Application Support folder, which holds the user's shortcuts as the
/// page's resolver takes them (SPEC "Commands").
enum KeyBindingsFile {
    enum Contents: Equatable {
        case missing
        case bindings([String: [KeyChord]?])
        case broken(String)
    }

    /// One edit from the Shortcuts pane. `reset` takes the command back to its default keys.
    enum Change: Equatable, Sendable {
        case keys([KeyChord])
        case unbind
        case reset
    }

    private struct Stored: Codable {
        var version: Int
        var bindings: [String: [KeyChord]?]
    }

    static var standardFile: URL {
        URL.applicationSupportDirectory.appendingPathComponent("Margin/keybindings.json")
    }

    static func read(_ file: URL) -> Contents {
        guard let data = try? Data(contentsOf: file) else { return .missing }
        do {
            let stored = try JSONDecoder().decode(Stored.self, from: data)
            guard stored.version == 1 else { return .broken("keybindings.json is version \(stored.version), and Margin reads version 1.") }
            return checked(stored.bindings)
        } catch DecodingError.keyNotFound(let key, let context) where context.codingPath.isEmpty {
            return .broken("keybindings.json has no \(key.stringValue).")
        } catch {
            return .broken(reason(error))
        }
    }

    private static let namedKeys: Set<String> = ["Enter", "Backspace", "Escape", "Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"]

    /// One spelling for every key, since the page lowercases a letter and the menu reads an uppercase
    /// one as Shift held, and a key name neither side knows would match nothing without a word.
    private static func checked(_ bindings: [String: [KeyChord]?]) -> Contents {
        var clean: [String: [KeyChord]?] = [:]
        for (id, chords) in bindings.sorted(by: { $0.key < $1.key }) {
            guard let chords else {
                clean[id] = .some(nil)
                continue
            }
            guard chords.allSatisfy({ $0.key.count == 1 || namedKeys.contains($0.key) }) else {
                return .broken("keybindings.json has a bad value at bindings.\(id).")
            }
            clean[id] = .some(chords.map { KeyChord(key: $0.key.count == 1 ? $0.key.lowercased() : $0.key, mods: $0.mods) })
        }
        return .bindings(clean)
    }

    /// A file that does not parse may be the user's own work, so it never gets overwritten or deleted.
    /// The first free name wins, so an older copy stays too.
    private static func moveAside(_ file: URL) throws {
        var aside = file.appendingPathExtension("bad")
        var copy = 2
        while FileManager.default.fileExists(atPath: aside.path) {
            aside = file.appendingPathExtension("bad\(copy)")
            copy += 1
        }
        try FileManager.default.moveItem(at: file, to: aside)
    }

    /// Reset All. A broken file moves aside rather than going for good.
    static func removeAll(in file: URL) throws {
        if case .broken = read(file) {
            try moveAside(file)
        } else {
            try? FileManager.default.removeItem(at: file)
        }
    }

    /// Writes one edit. With nothing left the file goes.
    static func apply(_ change: Change, to id: String, in file: URL) throws {
        var bindings: [String: [KeyChord]?] = [:]
        switch read(file) {
        case .missing: break
        case .bindings(let read): bindings = read
        case .broken: try moveAside(file)
        }
        switch change {
        case .keys(let keys): bindings[id] = .some(keys)
        case .unbind: bindings[id] = .some(nil)
        case .reset: bindings.removeValue(forKey: id)
        }
        guard !bindings.isEmpty else {
            try? FileManager.default.removeItem(at: file)
            return
        }
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        try encoder.encode(Stored(version: 1, bindings: bindings)).write(to: file, options: .atomic)
    }

    /// Names the command whose value is wrong, which is as far as a person needs to look.
    private static func reason(_ error: Error) -> String {
        let path: [CodingKey]
        switch error as? DecodingError {
        case .typeMismatch(_, let context), .valueNotFound(_, let context), .keyNotFound(_, let context), .dataCorrupted(let context): path = context.codingPath
        default: path = []
        }
        guard !path.isEmpty else { return "keybindings.json is not valid JSON." }
        return "keybindings.json has a bad value at \(path.prefix(2).map(\.stringValue).joined(separator: "."))."
    }
}
