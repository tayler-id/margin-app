import Foundation

/// Path relative to the notes root, POSIX separators, NFC normalized. The identity of a note.
struct NoteID: Hashable, Sendable {
    let relativePath: String
}

extension NoteID: Codable {
    init(from decoder: Decoder) throws {
        relativePath = try decoder.singleValueContainer().decode(String.self)
    }

    func encode(to encoder: Encoder) throws {
        var container = encoder.singleValueContainer()
        try container.encode(relativePath)
    }
}

enum EditorMode: String, Codable, Sendable { case edit, split, preview }

struct NoteMeta: Identifiable, Hashable, Sendable {
    let id: NoteID
    var title: String               // file name without extension
    var folder: String              // relative folder path, "" for root
    var modified: Date
    var size: Int
}
