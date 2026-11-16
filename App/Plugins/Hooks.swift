import Foundation

/// The notes folder's hooks (M32.7), in `.margin/hooks.json`: the command to run on save and the
/// one to run on open. Native only reads the file, as it reads the snippets file, and the page
/// reads the JSON, says what is wrong with it, and runs the hooks.
enum NoteHooks {
    static let file = ".margin/hooks.json"

    static func read(root: URL) -> SnippetsFile {
        NoteSnippets.readFile(root.appendingPathComponent(file))
    }

    /// Whether a batch of folder events names the hooks file itself.
    static func touched(_ paths: [String]) -> Bool {
        paths.contains { $0.hasSuffix("/\(file)") }
    }
}
