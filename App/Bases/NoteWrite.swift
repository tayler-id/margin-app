import Foundation

/// A note a base cell wrote, with its bytes on each side, so Undo and Redo can swap them (M28.6).
struct NoteWriteRecord: Sendable {
    let note: NoteID
    let before: Data
    let after: Data
}

extension NoteStore {
    /// Writes `text` over a note only if its bytes still hash to `digest`, in the note's own
    /// encoding and line endings. Nil when they do not, or when the note opens read-only.
    func write(_ id: NoteID, text: String, ifStill digest: Digest) throws -> NoteWriteRecord? {
        guard !id.isEncrypted else { throw EncryptedNote(id: id) }
        let file = try url(for: id)
        let disk = try coordinatedRead(file)
        let decoded = TextCodec.decode(disk)
        guard TextCodec.digest(disk) == digest, decoded.readOnlyReason == nil else { return nil }
        keepSnapshot(of: id, previous: disk)
        let bytes = TextCodec.encode(text, as: decoded.shape)
        try replace(file, with: bytes)
        return NoteWriteRecord(note: id, before: disk, after: bytes)
    }

    /// Puts back the bytes from before the write, or with `back` false the bytes it wrote, only
    /// while the note still holds the other side. False when something has changed it since.
    func swap(_ record: NoteWriteRecord, back: Bool) throws -> Bool {
        guard !record.note.isEncrypted else { throw EncryptedNote(id: record.note) }
        let file = try url(for: record.note)
        let (holds, next) = back ? (record.after, record.before) : (record.before, record.after)
        let disk = try coordinatedRead(file)
        guard disk == holds else { return false }
        keepSnapshot(of: record.note, previous: disk)
        try replace(file, with: next)
        return true
    }
}
