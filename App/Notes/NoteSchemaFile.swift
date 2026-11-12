import Foundation

/// The naming convention and field groups (M21.3), in `<notes root>/.margin/schema.json`. Native
/// only reads the file, as it does the snippets file, and the page says what is wrong with it.
enum NoteSchemaFile {
    static let file = ".margin/schema.json"

    /// The file's text as it is, or why it could not be read. A folder with no file gives neither.
    static func read(root: URL) -> SnippetsFile {
        NoteSnippets.readFile(root.appendingPathComponent(file))
    }
}
