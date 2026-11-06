import Foundation

/// A note a change across notes wrote: what it held, and the digest of what it holds now.
struct AcrossUndo: Sendable {
    let note: NoteID
    /// Nil for a note the change created.
    let previous: Data?
    let written: Digest
}

extension NoteStore {
    /// Writes `text` over a note only if its bytes still hash to `digest`, in the note's own
    /// encoding and line endings. Nil when they do not, or when the note opens read-only.
    func change(_ id: NoteID, to text: String, ifStill digest: Digest) throws -> AcrossUndo? {
        let file = try url(for: id)
        let disk = try coordinatedRead(file)
        let decoded = TextCodec.decode(disk)
        guard TextCodec.digest(disk) == digest, decoded.readOnlyReason == nil else { return nil }
        keepSnapshot(of: id, previous: disk)
        let bytes = TextCodec.encode(text, as: decoded.shape)
        try replace(file, with: bytes)
        return AcrossUndo(note: id, previous: disk, written: TextCodec.digest(bytes))
    }

    /// Writes a new note, never over one that exists. Nil when one does.
    func createNote(_ id: NoteID, text: String) throws -> AcrossUndo? {
        let file = try url(for: id)
        guard !FileManager.default.fileExists(atPath: file.path) else { return nil }
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        let bytes = Data(text.utf8)
        try replace(file, with: bytes)
        return AcrossUndo(note: id, previous: nil, written: TextCodec.digest(bytes))
    }

    /// Puts a note back, only if nothing has changed it since. False when something has.
    func undo(_ record: AcrossUndo) throws -> Bool {
        let file = try url(for: record.note)
        guard TextCodec.digest(try coordinatedRead(file)) == record.written else { return false }
        if let previous = record.previous {
            try replace(file, with: previous)
        } else {
            _ = try trash(record.note)
        }
        return true
    }
}
