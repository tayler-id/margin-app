import Foundation

/// Margin's own tools over the notes folder, for one chat turn whose list holds All notes and whose
/// model takes tools (M50.9, D44). Each only reads, so none waits for Allow Once, and each answers
/// only from notes the folder's rules let into AI. A note kept out and a note that is not there get
/// the same answer, so asking cannot tell them apart. The turn reads at most `words` words of notes.
actor NotesToolbox: ChatToolbox {
    /// How the tools reach the notes, each checking the folder's rules against the text as it is now.
    struct Notes: Sendable {
        var search: @Sendable (String) async -> [NotesRetrieval.Found]
        var section: @Sendable (NoteID, String?) async -> Read
        var links: @Sendable (NoteID) async -> [NoteID]?
        var property: @Sendable (String, String) async -> [NoteID]
    }

    /// What a read found: a section, a note that holds no section by that heading, or no note it may read.
    enum Read: Sendable {
        case section(heading: String?, text: String)
        case noHeading(String)
        case noNote
    }

    static let server = "Margin"
    private let notes: Notes
    private let words: Int
    private var left: Int

    init(notes: Notes, words: Int) {
        self.notes = notes
        self.words = words
        left = words
    }

    private static func tool(_ name: String, _ description: String, _ schema: String) -> (row: ChatToolRow, tool: AITool) {
        (ChatToolRow(server: server, name: name, readOnly: true), AITool(name: name, description: description, schema: schema))
    }

    func tools() async -> [(row: ChatToolRow, tool: AITool)] {
        [
            Self.tool("search_notes", "Searches the notes by their words and meaning, and gives the best section of each note found, as [[note#heading]] then its text.", #"{"type":"object","properties":{"query":{"type":"string","description":"What to look for"}},"required":["query"]}"#),
            Self.tool("read_section", "Reads one section of a note, by the note's path and the section's heading, or its first section without one.", #"{"type":"object","properties":{"note":{"type":"string","description":"The note's path, such as Harbour/Pier.md"},"heading":{"type":"string","description":"The section's heading"}},"required":["note"]}"#),
            Self.tool("links", "Lists the notes a note links to and the notes that link to it.", #"{"type":"object","properties":{"note":{"type":"string","description":"The note's path"}},"required":["note"]}"#),
            Self.tool("find_by_property", "Lists the notes whose front matter gives a property a value, such as status: tested, or that carry a tag when the key is tags.", #"{"type":"object","properties":{"key":{"type":"string"},"value":{"type":"string"}},"required":["key","value"]}"#),
        ]
    }

    private static func noNote(_ path: String) -> String {
        "Margin has no note it may read at \(path)."
    }

    private static func cited(_ note: NoteID, _ heading: String?) -> String {
        heading.map { "[[\(note.relativePath)#\($0)]]" } ?? "[[\(note.relativePath)]]"
    }

    func call(_ name: String, argumentsJSON: String) async -> MCPCallResult {
        guard left > 0 else { return MCPCallResult(text: "This turn has read its \(words) words of notes, so Margin read nothing more.", isError: true) }
        let given = (try? JSONSerialization.jsonObject(with: Data(argumentsJSON.utf8))) as? [String: Any] ?? [:]
        let text: String
        switch name {
        case "search_notes":
            let found = await notes.search(given["query"] as? String ?? "")
            text = found.isEmpty ? "No note AI may read matched that search." : found.map { "\(Self.cited($0.id, $0.heading))\n\($0.text)" }.joined(separator: "\n\n")
        case "read_section":
            let path = given["note"] as? String ?? ""
            switch await notes.section(NoteID(relativePath: path), given["heading"] as? String) {
            case .section(let heading, let section): text = "\(Self.cited(NoteID(relativePath: path), heading))\n\(section)"
            case .noHeading(let heading): text = heading.isEmpty ? "\(path) has no section with text." : "\(path) has no section headed \(heading)."
            case .noNote: text = Self.noNote(path)
            }
        case "links":
            let path = given["note"] as? String ?? ""
            guard let linked = await notes.links(NoteID(relativePath: path)) else { return MCPCallResult(text: Self.noNote(path), isError: false) }
            text = linked.isEmpty ? "No note AI may read links to or from \(path)." : linked.map { Self.cited($0, nil) }.joined(separator: "\n")
        case "find_by_property":
            let key = given["key"] as? String ?? ""
            let value = given["value"] as? String ?? ""
            let found = await notes.property(key, value)
            text = found.isEmpty ? "No note AI may read has \(key): \(value)." : found.map { Self.cited($0, nil) }.joined(separator: "\n")
        default:
            return MCPCallResult(text: "Margin has no tool named \(name).", isError: true)
        }
        let count = text.split(whereSeparator: \.isWhitespace).count
        guard count > left else {
            left -= count
            return MCPCallResult(text: text, isError: false)
        }
        let cut = AskPassages.firstWords(of: text, left)
        left = 0
        return MCPCallResult(text: cut + "\n[Margin stopped at this turn's \(words) words of notes.]", isError: false)
    }

    func stop() async {}
}
