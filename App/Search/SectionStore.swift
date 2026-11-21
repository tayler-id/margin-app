import CryptoKit
import Foundation
import SQLite3

/// Each section of each note the folder's rules let into AI, in one SQLite file under
/// `Margin/Retrieval/` (M50.3, D41). Protected passages are placeholders before a note is cut, a
/// note the rules keep out has no row, and deleted text is overwritten and checkpointed out of the
/// log, so the file keeps no copy of what the rules took out.
actor SectionStore {
    struct Section: Equatable, Sendable {
        let note: String
        let heading: String?
        let text: String
        /// SHA-256 of the section's text, so later stages can skip a section that has not changed.
        let hash: String
    }

    struct Failure: Error, CustomStringConvertible {
        let description: String
    }

    /// A note cut into what the store keeps, or nothing when the rules keep it out.
    private struct Cut: Sendable {
        struct Piece: Sendable {
            let heading: String?
            let text: String
            let hash: String
        }

        let note: NoteID
        let hash: String
        /// Nil when the rules keep the note out.
        let pieces: [Piece]?
    }

    /// In `user_version`. A file of another format is emptied and filled again.
    private static let format: Int32 = 1

    /// Before each note's hash, so a note cut by an older format is cut again.
    private static let noteFormat = "1:"

    /// Notes a fill writes in one transaction.
    private static let batch = 500

    /// Closes the file when the store lets go of it.
    private final class Connection: @unchecked Sendable {
        let pointer: OpaquePointer
        var statements: [String: OpaquePointer] = [:]
        init(_ pointer: OpaquePointer) { self.pointer = pointer }
        deinit {
            for statement in statements.values { sqlite3_finalize(statement) }
            sqlite3_close_v2(pointer)
        }
    }

    private var connection: Connection?
    /// Notes a change wrote during the current fill. The fill read them earlier, so its text is older.
    private var changed: Set<NoteID> = []
    /// How many writers hold the open transaction. A fill holds one across its reads, and a change
    /// that arrives meanwhile joins it.
    private var depth = 0
    /// Set when rows went, so the log is emptied once the transaction holding the delete commits.
    private var purged = false

    init(file: URL) throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        var opened: OpaquePointer?
        guard sqlite3_open_v2(file.path, &opened, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE | SQLITE_OPEN_NOMUTEX, nil) == SQLITE_OK, let opened else {
            let message = opened.map { String(cString: sqlite3_errmsg($0)) } ?? "out of memory"
            sqlite3_close_v2(opened)
            throw Failure(description: "could not open \(file.lastPathComponent): \(message)")
        }
        connection = Connection(opened)
        try Self.run(opened, "PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA secure_delete = ON;")
        if Self.version(opened) != Self.format {
            try Self.run(opened, """
            DROP TABLE IF EXISTS sections; DROP TABLE IF EXISTS notes;
            CREATE TABLE notes (path TEXT PRIMARY KEY, hash TEXT NOT NULL);
            CREATE TABLE sections (id INTEGER PRIMARY KEY, note TEXT NOT NULL, ordinal INTEGER NOT NULL, heading TEXT, body TEXT NOT NULL, hash TEXT NOT NULL);
            CREATE UNIQUE INDEX sections_by_note ON sections (note, ordinal);
            PRAGMA user_version = \(Self.format);
            """)
        }
    }

    /// Deletes every store in the folder with its log, as turning AI off does.
    static func deleteFiles(in folder: URL) {
        let files = (try? FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)) ?? []
        for file in files where [".sqlite", ".sqlite-wal", ".sqlite-shm"].contains(where: file.lastPathComponent.hasSuffix) {
            try? FileManager.default.removeItem(at: file)
        }
    }

    func close() {
        connection = nil
    }

    private static func run(_ db: OpaquePointer, _ sql: String) throws {
        var error: UnsafeMutablePointer<CChar>?
        guard sqlite3_exec(db, sql, nil, nil, &error) == SQLITE_OK else {
            let message = error.map { String(cString: $0) } ?? "unknown error"
            sqlite3_free(error)
            throw Failure(description: message)
        }
    }

    private static func version(_ db: OpaquePointer) -> Int32 {
        var statement: OpaquePointer?
        guard sqlite3_prepare_v2(db, "PRAGMA user_version", -1, &statement, nil) == SQLITE_OK else { return -1 }
        defer { sqlite3_finalize(statement) }
        return sqlite3_step(statement) == SQLITE_ROW ? sqlite3_column_int(statement, 0) : -1
    }

    private static let transient = unsafeBitCast(-1, to: sqlite3_destructor_type.self)

    /// Runs one statement with text bindings, prepared once and kept, and hands each row to `row`.
    @discardableResult
    private func query(_ sql: String, _ values: [String?] = [], row: ((OpaquePointer) -> Void)? = nil) -> Bool {
        guard let connection else { return false }
        let statement: OpaquePointer
        if let kept = connection.statements[sql] {
            statement = kept
        } else {
            var prepared: OpaquePointer?
            guard sqlite3_prepare_v2(connection.pointer, sql, -1, &prepared, nil) == SQLITE_OK, let prepared else { return false }
            connection.statements[sql] = prepared
            statement = prepared
        }
        defer {
            sqlite3_reset(statement)
            sqlite3_clear_bindings(statement)
        }
        for (at, value) in values.enumerated() {
            if let value { sqlite3_bind_text(statement, Int32(at + 1), value, -1, Self.transient) } else { sqlite3_bind_null(statement, Int32(at + 1)) }
        }
        while true {
            switch sqlite3_step(statement) {
            case SQLITE_ROW: row?(statement)
            case SQLITE_DONE: return true
            default: return false
            }
        }
    }

    private static func text(_ statement: OpaquePointer, _ column: Int32) -> String? {
        sqlite3_column_text(statement, column).map { String(cString: $0) }
    }

    private static let digits = Array("0123456789abcdef".utf8)

    private static func hash(_ text: String) -> String {
        var hex: [UInt8] = []
        hex.reserveCapacity(64)
        for byte in SHA256.hash(data: Data(text.utf8)) {
            hex.append(digits[Int(byte >> 4)])
            hex.append(digits[Int(byte & 0x0f)])
        }
        return String(decoding: hex, as: UTF8.self)
    }

    /// Cuts a note off the actor, so a fill cuts many at once.
    private static func cut(_ note: NoteID, text: String, rules: AIWorkspace) -> Cut {
        guard rules.refusal(note: note, text: text) == nil else { return Cut(note: note, hash: "", pieces: nil) }
        let pieces = AskPassages.sections(of: AskPassages.withoutProtected(text)).filter { !$0.text.isEmpty }.map {
            Cut.Piece(heading: $0.heading, text: $0.text, hash: hash($0.text))
        }
        return Cut(note: note, hash: noteFormat + hash(text), pieces: pieces)
    }

    private func begin() {
        if depth == 0 { query("BEGIN") }
        depth += 1
    }

    /// Commits when the last writer ends, then writes what deleted pages held back to the file and
    /// empties the log, so text a purge overwrote is gone from both.
    private func end() {
        depth -= 1
        guard depth == 0 else { return }
        query("COMMIT")
        if purged, let connection {
            sqlite3_wal_checkpoint_v2(connection.pointer, nil, SQLITE_CHECKPOINT_TRUNCATE, nil, nil)
        }
        purged = false
    }

    private func storedHash(of note: NoteID) -> String? {
        var found: String?
        query("SELECT hash FROM notes WHERE path = ?", [note.relativePath]) { found = Self.text($0, 0) }
        return found
    }

    /// Inside a transaction.
    private func drop(_ notes: [NoteID]) {
        for note in notes {
            query("DELETE FROM sections WHERE note = ?", [note.relativePath])
            query("DELETE FROM notes WHERE path = ?", [note.relativePath])
        }
    }

    /// Replaces the note's sections, or deletes them when the rules keep it out.
    private func apply(_ cut: Cut) {
        let stored = storedHash(of: cut.note)
        guard let pieces = cut.pieces else {
            guard stored != nil else { return }
            begin()
            drop([cut.note])
            purged = true
            end()
            return
        }
        guard stored != cut.hash else { return }
        begin()
        drop([cut.note])
        query("INSERT INTO notes (path, hash) VALUES (?, ?)", [cut.note.relativePath, cut.hash])
        for (ordinal, piece) in pieces.enumerated() {
            query("INSERT INTO sections (note, ordinal, heading, body, hash) VALUES (?, ?, ?, ?, ?)", [cut.note.relativePath, String(ordinal), piece.heading, piece.text, piece.hash])
        }
        end()
    }

    /// Fills the store from the folder's notes under its rules. Notes gone, and notes the rules
    /// keep out by their path, go before the first note is read. `read` gives a note's text, or nil
    /// when it cannot be read, which leaves its rows as they were. Notes are read and cut a few per
    /// core at once, as the note index reads them, and written as each arrives.
    func fill(_ ids: [NoteID], rules: AIWorkspace, read: @escaping @Sendable (NoteID) async -> String?) async {
        changed = []
        let allowed = Set(ids.filter { rules.refusal(note: $0, text: "") == nil }.map(\.relativePath))
        var stored: [String] = []
        query("SELECT path FROM notes") { statement in Self.text(statement, 0).map { stored.append($0) } }
        let gone = stored.filter { !allowed.contains($0) }.map(NoteID.init(relativePath:))
        if !gone.isEmpty {
            begin()
            drop(gone)
            purged = true
            end()
        }
        var queue = ids.filter { allowed.contains($0.relativePath) }.makeIterator()
        await withTaskGroup(of: Cut?.self) { group in
            func readNext() {
                guard !Task.isCancelled, let id = queue.next() else { return }
                group.addTask {
                    guard let text = await read(id) else { return nil }
                    return Self.cut(id, text: text, rules: rules)
                }
            }
            for _ in 0..<(2 * ProcessInfo.processInfo.activeProcessorCount) { readNext() }
            var written = 0
            begin()
            for await cut in group {
                if let cut, !changed.contains(cut.note) {
                    apply(cut)
                    written += 1
                    if written % Self.batch == 0 {
                        end()
                        begin()
                    }
                }
                readNext()
            }
            end()
        }
    }

    /// A note's text changed on disk.
    func update(_ note: NoteID, text: String, rules: AIWorkspace) {
        changed.insert(note)
        apply(Self.cut(note, text: text, rules: rules))
    }

    func remove(_ notes: [NoteID]) {
        guard !notes.isEmpty else { return }
        changed.formUnion(notes)
        begin()
        drop(notes)
        purged = true
        end()
    }

    /// Every section, by note and then by its place in the note.
    func sections() -> [Section] {
        var found: [Section] = []
        query("SELECT note, heading, body, hash FROM sections ORDER BY note, ordinal") { statement in
            found.append(Section(note: Self.text(statement, 0) ?? "", heading: Self.text(statement, 1), text: Self.text(statement, 2) ?? "", hash: Self.text(statement, 3) ?? ""))
        }
        return found
    }
}
