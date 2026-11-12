import Foundation

/// The user's snippets (M18.5), in `<notes root>/.margin/snippets.json`. Native only reads the
/// file. The page holds the snippet parser, so it reads the JSON and says what is wrong with it.
enum NoteSnippets {
    static let file = ".margin/snippets.json"
    /// A snippets file or a template past this many bytes is not read, so one huge file cannot
    /// stall the page it would be sent to.
    static let limit = 1_048_576

    /// The file's text as it is, or why it could not be read. A folder with no file gives neither.
    static func read(root: URL) -> SnippetsFile {
        readFile(root.appendingPathComponent(file))
    }

    /// One file under `.margin` that the page reads as text, which the schema file is too (M21.3).
    static func readFile(_ url: URL) -> SnippetsFile {
        var isFolder: ObjCBool = false
        guard FileManager.default.fileExists(atPath: url.path, isDirectory: &isFolder) else { return SnippetsFile() }
        if isFolder.boolValue { return SnippetsFile(problem: "It is a folder, not a file.") }
        if tooLarge(url) { return SnippetsFile(problem: "It is larger than 1 MB.") }
        guard let data = try? Data(contentsOf: url) else { return SnippetsFile(problem: "Margin could not read it.") }
        guard let text = String(data: data, encoding: .utf8) else { return SnippetsFile(problem: "It is not UTF-8 text.") }
        return SnippetsFile(text: text)
    }

    static func tooLarge(_ url: URL) -> Bool {
        ((try? url.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0) > limit
    }
}
