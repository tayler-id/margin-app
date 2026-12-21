import Foundation

/// The naming convention and field groups (M21.3), in `<notes root>/.margin/schema.json`. Native
/// reads the file for the page, as it does the snippets file, and writes it for Open Schema Settings
/// (M39.4). The page says what is wrong with it.
enum NoteSchemaFile {
    static let file = ".margin/schema.json"

    /// What Open Schema Settings writes when the folder has no file (M39.4): the page's default
    /// names, written out so they can be changed. The built-in audit group needs no entry.
    static let defaultText = """
    {
      "version": 1,
      "naming": {
        "pk": "pk_{table}",
        "fk": "fk_{table}_{column}",
        "unique": "uq_{table}_{column}",
        "index": "idx_{table}_{column}",
        "check": "ck_{table}_{rule}"
      },
      "groups": {}
    }

    """

    struct Unusable: LocalizedError {
        let problem: String
        var errorDescription: String? { "Margin could not open .margin/schema.json. \(problem)" }
    }

    /// The file's text for editing, written with `defaultText` first when the folder has none. The
    /// write refuses a name that exists, so a file another app writes meanwhile is kept.
    static func openForEditing(root: URL) throws -> String {
        let url = root.appendingPathComponent(file)
        if !FileManager.default.fileExists(atPath: url.path) {
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            do {
                try Data(defaultText.utf8).write(to: url, options: .withoutOverwriting)
            } catch CocoaError.fileWriteFileExists {}
        }
        let read = read(root: root)
        if let problem = read.problem { throw Unusable(problem: problem) }
        return read.text ?? ""
    }

    struct NotSaved: LocalizedError {
        let reason: String
        var errorDescription: String? { "Margin could not save .margin/schema.json. \(reason)" }
    }

    /// Writes the edited text in one step, through a symlink to the file it names.
    static func save(_ text: String, root: URL) throws {
        let url = root.appendingPathComponent(file).resolvingSymlinksInPath()
        do {
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(text.utf8).write(to: url, options: .atomic)
        } catch {
            throw NotSaved(reason: error.localizedDescription)
        }
    }

    /// The file's text as it is, or why it could not be read. A folder with no file gives neither.
    static func read(root: URL) -> SnippetsFile {
        NoteSnippets.readFile(root.appendingPathComponent(file))
    }
}
