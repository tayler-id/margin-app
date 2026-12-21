import Foundation

/// A note a change across notes wrote: what it held, and the digest of what it holds now.
struct AcrossUndo: Sendable {
    let note: NoteID
    /// Nil for a note the change created.
    let previous: Data?
    let written: Digest
    /// The note's authorship record before the change, which undo puts back.
    var spans: [AuthorshipSpan]?
}

enum AuthorshipPlace {
    /// Each span where its quote is in `text`, in UTF-16 offsets as the page counts them, nearest
    /// where the change moved its old place and over no span placed before it. A span whose quote
    /// is gone drops (M26-P2-2).
    static func moved(_ spans: [AuthorshipSpan], from old: String, into text: String) -> [AuthorshipSpan] {
        let before = Array(old.utf16)
        let units = Array(text.utf16)
        // The change is what lies between the text both sides share at the start and at the end.
        var prefix = 0
        while prefix < before.count, prefix < units.count, before[prefix] == units[prefix] { prefix += 1 }
        var suffix = 0
        while suffix < before.count - prefix, suffix < units.count - prefix, before[before.count - 1 - suffix] == units[units.count - 1 - suffix] { suffix += 1 }
        let mapped = { (at: Int) in at >= before.count - suffix ? at + units.count - before.count : at }
        var placed: [AuthorshipSpan] = []
        for span in spans {
            let quote = Array(span.quote.utf16)
            guard let head = quote.first, quote.count <= units.count else { continue }
            var best: Int?
            let wanted = mapped(span.from)
            for at in 0...(units.count - quote.count) where units[at] == head && Array(units[at..<(at + quote.count)]) == quote {
                guard !placed.contains(where: { at < $0.to && $0.from < at + quote.count }) else { continue }
                if best.map({ abs(at - wanted) < abs($0 - wanted) }) ?? true { best = at }
            }
            if let best { placed.append(AuthorshipSpan(from: best, to: best + quote.count, quote: span.quote, source: span.source)) }
        }
        return placed
    }
}

extension NoteStore {
    /// Writes `text` over a note only if its bytes still hash to `digest`, in the note's own
    /// encoding and line endings. Nil when they do not, or when the note opens read-only.
    func change(_ id: NoteID, to text: String, ifStill digest: Digest) throws -> AcrossUndo? {
        try write(id, text: text, ifStill: digest).map { AcrossUndo(note: $0.note, previous: $0.before, written: TextCodec.digest($0.after)) }
    }

    /// Writes a new note, never over one that exists. Nil when one does.
    func createNote(_ id: NoteID, text: String) throws -> AcrossUndo? {
        guard !id.isEncrypted else { throw EncryptedNote(id: id) }
        let folder = (id.relativePath as NSString).deletingLastPathComponent
        guard !isEncryptedFolder(folder) else { throw EncryptedFolder(folder: folder) }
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
