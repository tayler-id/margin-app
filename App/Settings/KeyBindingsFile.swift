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
            return .bindings(stored.bindings)
        } catch DecodingError.keyNotFound(let key, let context) where context.codingPath.isEmpty {
            return .broken("keybindings.json has no \(key.stringValue).")
        } catch {
            return .broken(reason(error))
        }
    }

    /// Writes one edit. A file that does not parse may be the user's own work, so it moves to
    /// keybindings.json.bad and the next write cannot overwrite it. With nothing left the file goes.
    static func apply(_ change: Change, to id: String, in file: URL) throws {
        var bindings: [String: [KeyChord]?] = [:]
        switch read(file) {
        case .missing: break
        case .bindings(let read): bindings = read
        case .broken:
            let aside = file.appendingPathExtension("bad")
            try? FileManager.default.removeItem(at: aside)
            try FileManager.default.moveItem(at: file, to: aside)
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
