import Foundation

/// Path relative to the notes root, POSIX separators, NFC normalized. The identity of a note.
struct NoteID: Hashable, Sendable {
    let relativePath: String
}

extension NoteID {
    /// An encrypted note, an age file named `<name>.md.age` (M42.3, D59).
    var isEncrypted: Bool { relativePath.lowercased().hasSuffix(".md.age") }
}

/// A reader asked for an encrypted note's words, which only opening it with the key gives (M42.3, D61).
struct EncryptedNote: LocalizedError {
    let id: NoteID
    var errorDescription: String? { "This note is encrypted." }
}

/// Bytes handed to a sealed create that are not an age file (M42.F5).
struct NotAnAgeFile: LocalizedError {
    var errorDescription: String? { "Margin made no encrypted note, since what it was given is not an age file." }
}

/// A file changed on disk between Margin reading it and taking it away, so Margin kept it (M42.F2).
struct ChangedMeanwhile: Error {}

/// Why a plain note was not made in a folder that keeps its notes encrypted (M42.4).
struct EncryptedFolder: LocalizedError {
    let folder: String
    var errorDescription: String? { "\(folder.isEmpty ? "The notes folder" : folder) keeps its notes encrypted, so Margin made no plain note there." }
}

/// An encrypted note's age file as it is on disk, for the editor's open to decrypt (M42.31).
struct SealedNote: Sendable {
    let meta: NoteMeta
    let data: Data
    let digest: Digest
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
    /// An iCloud Drive file that is not downloaded yet, seen through its ".<name>.icloud" placeholder.
    var isPlaceholder = false
    var created: Date? = nil
}

enum LineEnding: String, Codable, Sendable { case lf, crlf, cr }

enum TextEncoding: String, Codable, Sendable { case utf8, utf16LittleEndian, utf16BigEndian }

/// How the file looked on disk, so a save writes the same shape back.
struct TextShape: Codable, Equatable, Sendable {
    var encoding: TextEncoding
    var hasBOM: Bool
    var lineEnding: LineEnding      // the majority style when a file mixes them
    var endsWithNewline: Bool
}

struct Digest: Hashable, Sendable {
    let hex: String
}

struct LoadedNote: Sendable {
    let meta: NoteMeta
    let text: String                // LF-normalized for the editor
    let shape: TextShape
    let diskDigest: Digest          // SHA-256 of the exact bytes read
    /// Why the note opened read-only, shown as a banner. Nil when it can be edited.
    let readOnlyReason: String?
}
