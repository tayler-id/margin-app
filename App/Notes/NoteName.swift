import Foundation

/// The file name a new note's title becomes.
enum NoteName {
    /// APFS takes 255 UTF-8 bytes in a name. This leaves room for " 999.md".
    static let maxTitleBytes = 247

    /// `title` composed, with `/` and `:`, which macOS forbids in a file name, as `-`, control
    /// characters such as line breaks and tabs as spaces, the edges trimmed, and leading dots
    /// dropped so the file is not hidden. A blank title becomes "Untitled".
    static func clean(_ title: String) -> String {
        let mapped = String(title.precomposedStringWithCanonicalMapping.map { character -> Character in
            if character == "/" || character == ":" { return "-" }
            if character.unicodeScalars.allSatisfy({ CharacterSet.controlCharacters.contains($0) }) { return " " }
            return character
        })
        var name = Substring(mapped.trimmingCharacters(in: .whitespaces))
        while name.first == "." { name = name.dropFirst() }
        var cut = String(name)
        while cut.utf8.count > maxTitleBytes { cut.removeLast() }
        let result = cut.trimmingCharacters(in: .whitespaces)
        return result.isEmpty ? "Untitled" : result
    }
}
