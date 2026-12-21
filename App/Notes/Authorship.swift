import CryptoKit
import Foundation

/// `.margin/authorship/<hash>.json`, which keeps the note's own bytes free of it (D26).
struct AuthorshipFile: Codable, Equatable, Sendable {
    var version = 1
    var spans: [AuthorshipSpan]

    /// A hash, so a file name holds no part of a note's title.
    static func name(for note: NoteID) -> String {
        SHA256.hash(data: Data(note.relativePath.utf8)).prefix(16).map { String(format: "%02x", $0) }.joined()
    }
}

extension NoteStore {
    private func authorshipFile(of id: NoteID) -> URL {
        root.appendingPathComponent(".margin/authorship/\(AuthorshipFile.name(for: id)).json")
    }

    /// Nil for a note with no record, or a file that cannot be read. The note itself never depends on it.
    func authorship(of id: NoteID) -> [AuthorshipSpan]? {
        let file = authorshipFile(of: id)
        // Every opening reads this, inside the store, so a record still in iCloud must not hold it.
        if isDataless(file) {
            try? startDownload(file)
            return nil
        }
        guard let data = try? Data(contentsOf: file) else { return nil }
        return (try? JSONDecoder().decode(AuthorshipFile.self, from: data))?.spans
    }

    func setAuthorship(_ spans: [AuthorshipSpan], of id: NoteID) throws {
        let file = authorshipFile(of: id)
        guard !spans.isEmpty else {
            try? FileManager.default.removeItem(at: file)
            return
        }
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try JSONEncoder().encode(AuthorshipFile(spans: spans)).write(to: file, options: .atomic)
    }

    func moveAuthorship(from old: NoteID, to new: NoteID) {
        try? FileManager.default.moveItem(at: authorshipFile(of: old), to: authorshipFile(of: new))
    }
}
