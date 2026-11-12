import Foundation

/// The user's snippets (M18.5), in `<notes root>/.margin/snippets.json`. Native only reads the
/// file. The page holds the snippet parser, so it reads the JSON and says what is wrong with it.
enum NoteSnippets {
    static let file = ".margin/snippets.json"

    /// The file's text as it is, or why it could not be read. A folder with no file gives neither.
    static func read(root: URL) -> SnippetsFile {
        guard let data = try? Data(contentsOf: root.appendingPathComponent(file)) else { return SnippetsFile() }
        guard let text = String(data: data, encoding: .utf8) else { return SnippetsFile(problem: "It is not UTF-8 text.") }
        return SnippetsFile(text: text)
    }
}
