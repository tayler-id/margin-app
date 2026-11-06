import Foundation

/// keybindings.json in Margin's Application Support folder, which holds the user's shortcuts as the
/// page's resolver takes them (SPEC "Commands").
enum KeyBindingsFile {
    enum Contents: Equatable {
        case missing
        case bindings([String: [KeyChord]?])
        case broken(String)
    }

    private struct Stored: Decodable {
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
