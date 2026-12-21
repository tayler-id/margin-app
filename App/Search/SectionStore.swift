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
        /// The title, heading path, tags and date that go before the text when it is indexed (M50.5).
        let header: String
        let text: String
        /// SHA-256 of the section's text, so later stages can skip a section that has not changed.
        let hash: String
    }

    /// A section a search found, best first.
    struct Hit: Equatable, Sendable {
        let note: String
        let heading: String?
        let text: String
        /// The section's hash, which names it when a chat sends it (M50.7).
        let hash: String
    }

    struct Failure: Error, CustomStringConvertible {
        let description: String
    }

    /// A page of a PDF the note links, which goes in as one of the note's sections (M50.11). `stamp`
    /// changes when the file does, so a changed PDF cuts its note again.
    struct Attachment: Sendable {
        let name: String
        let page: Int
        let text: String
        let stamp: String
    }

    /// The pages of the PDFs a note links, read off the actor for a note the rules let in, from its
    /// text with protected passages taken out, under the folder's rules.
    typealias Attachments = @Sendable (NoteID, String, AIWorkspace) async -> [Attachment]

    /// A note cut into what the store keeps, or nothing when the rules keep it out.
    private struct Cut: Sendable {
        struct Piece: Sendable {
            let heading: String?
            let header: String
            /// The header's headings and its tags and date, which the index weighs apart.
            let path: String
            let labels: String
            let text: String
            let hash: String
        }

        let note: NoteID
        let hash: String
        /// Nil when the rules keep the note out.
        let pieces: [Piece]?
        /// The text marks a protected passage, so replacing the note's rows rewrites the index (M50.F3).
        var protects = false
    }

    /// In `user_version`. A file of another format is emptied and filled again. 2 adds the FTS5
    /// index (M50.4), 3 each section's header (M50.5), 4 linked PDFs' pages (M50.11).
    private static let format: Int32 = 4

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
    private let attachments: Attachments
    /// Notes a change wrote during the current fill. The fill read them earlier, so its text is older.
    private var changed: Set<NoteID> = []
    /// How many writers hold the open transaction. A fill holds one across its reads, and a change
    /// that arrives meanwhile joins it.
    private var depth = 0
    /// Set when the rules took rows out, so the commit that holds the delete rewrites the index
    /// and empties the log.
    private var purged = false

    init(file: URL, attachments: @escaping Attachments = { _, _, _ in [] }) throws {
        self.attachments = attachments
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
            DROP TABLE IF EXISTS sections_fts; DROP TABLE IF EXISTS sections; DROP TABLE IF EXISTS notes;
            CREATE TABLE notes (path TEXT PRIMARY KEY, hash TEXT NOT NULL);
            CREATE TABLE sections (id INTEGER PRIMARY KEY, note TEXT NOT NULL, ordinal INTEGER NOT NULL, heading TEXT, header TEXT NOT NULL, body TEXT NOT NULL, hash TEXT NOT NULL);
            CREATE UNIQUE INDEX sections_by_note ON sections (note, ordinal);
            CREATE VIRTUAL TABLE sections_fts USING fts5(title, heading, labels, body, content='', contentless_delete=1, tokenize='porter unicode61 remove_diacritics 2');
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

    static func hash(_ text: String) -> String {
        var hex: [UInt8] = []
        hex.reserveCapacity(64)
        for byte in SHA256.hash(data: Data(text.utf8)) {
            hex.append(digits[Int(byte >> 4)])
            hex.append(digits[Int(byte & 0x0f)])
        }
        return String(decoding: hex, as: UTF8.self)
    }

    /// Cuts a note off the actor, so a fill cuts many at once. The headers come from the text with
    /// its protected passages taken out, so a tag inside one never reaches a header.
    private static func cut(_ note: NoteID, text: String, rules: AIWorkspace, pages: [Attachment] = []) -> Cut {
        guard rules.refusal(note: note, text: text) == nil else { return Cut(note: note, hash: "", pieces: nil) }
        let open = AskPassages.withoutProtected(text)
        let sections = AskPassages.sections(of: open)
        let title = SectionHeader.title(of: note)
        let properties = NoteProperties.read(open)
        let parts = SectionHeader.parts(of: sections, title: title, properties: properties)
        var pieces = zip(sections, parts).filter { !$0.0.text.isEmpty }.map { section, part in
            Cut.Piece(heading: section.heading, header: SectionHeader.text(title: title, part), path: part.path.joined(separator: " "), labels: part.labels, text: section.text, hash: hash(section.text))
        }
        // M50.11: each page of a linked PDF, headed by the file and the page, cited as the note.
        let labels = SectionHeader.labels(properties)
        for page in pages where !page.text.isEmpty {
            let heading = "\(page.name), page \(page.page)"
            pieces.append(Cut.Piece(heading: heading, header: SectionHeader.text(title: title, SectionHeader.Parts(path: [heading], labels: labels)), path: heading, labels: labels, text: page.text, hash: hash(page.text)))
        }
        return Cut(note: note, hash: noteFormat + hash(text + pages.map { "\n\($0.name)\u{0}\($0.stamp)" }.joined()), pieces: pieces, protects: text.contains("margin:protect"))
    }

    /// The note's linked PDFs' pages, read only for a note the rules let in.
    private static func pages(_ note: NoteID, text: String, rules: AIWorkspace, from attachments: Attachments) async -> [Attachment] {
        rules.refusal(note: note, text: text) == nil ? await attachments(note, AskPassages.withoutProtected(text), rules) : []
    }

    private func begin() {
        if depth == 0 { query("BEGIN") }
        depth += 1
    }

    /// Commits when the last writer ends. After a purge it first rewrites the FTS5 index as one new
    /// segment, since a delete leaves the words of the rows it took in the old segments' pages, then
    /// writes what deleted pages held back to the file and empties the log, so text the rules took
    /// out is gone from both.
    private func end() {
        depth -= 1
        guard depth == 0 else { return }
        if purged { query("INSERT INTO sections_fts (sections_fts) VALUES ('optimize')") }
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
            query("DELETE FROM sections_fts WHERE rowid IN (SELECT id FROM sections WHERE note = ?)", [note.relativePath])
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
        // M50.F3: a passage that became protected leaves the old rows' words in the index's pages.
        if stored != nil, cut.protects { purged = true }
        drop([cut.note])
        query("INSERT INTO notes (path, hash) VALUES (?, ?)", [cut.note.relativePath, cut.hash])
        let title = SectionHeader.title(of: cut.note)
        for (ordinal, piece) in pieces.enumerated() {
            query("INSERT INTO sections (note, ordinal, heading, header, body, hash) VALUES (?, ?, ?, ?, ?, ?)", [cut.note.relativePath, String(ordinal), piece.heading, piece.header, piece.text, piece.hash])
            query("INSERT INTO sections_fts (rowid, title, heading, labels, body) VALUES (last_insert_rowid(), ?, ?, ?, ?)", [title, piece.path, piece.labels, piece.text])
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
                let attachments = self.attachments
                group.addTask {
                    guard let text = await read(id) else { return nil }
                    return Self.cut(id, text: text, rules: rules, pages: await Self.pages(id, text: text, rules: rules, from: attachments))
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

    /// The newest update each note started, so one that a newer overtook while it read its PDFs drops (M50.F3).
    private var started: [NoteID: Int] = [:]
    private var updates = 0

    /// A note's text changed on disk.
    func update(_ note: NoteID, text: String, rules: AIWorkspace) async {
        changed.insert(note)
        updates += 1
        let mine = updates
        started[note] = mine
        let pages = await Self.pages(note, text: text, rules: rules, from: attachments)
        guard started[note] == mine else { return }
        apply(Self.cut(note, text: text, rules: rules, pages: pages))
    }

    /// Notes gone from the folder. Their text was never kept out of AI, so the index is not rewritten for them.
    func remove(_ notes: [NoteID]) {
        guard !notes.isEmpty else { return }
        changed.formUnion(notes)
        begin()
        drop(notes)
        end()
    }

    /// Weights for FTS5's `bm25()`. A word in the title says most about what a note is for, the
    /// headings down to a section and the note's tags and date name it, and the body counts once
    /// (M50.4, M50.5).
    static let weights = (title: 10.0, heading: 4.0, labels: 4.0, body: 1.0)

    /// The sections that hold the question's words, best first by BM25 with the title and
    /// headings weighted. Each word is one quoted term, so nothing a user types runs as FTS5 syntax.
    func search(_ question: String, limit: Int = 64) -> [Hit] {
        let terms = AskPassages.terms(of: question)
        guard !terms.isEmpty else { return [] }
        let match = terms.map { "\"" + $0.replacingOccurrences(of: "\"", with: "\"\"") + "\"" }.joined(separator: " OR ")
        var found: [Hit] = []
        let weights = Self.weights
        query("SELECT s.note, s.heading, s.body, s.hash FROM sections_fts JOIN sections s ON s.id = sections_fts.rowid WHERE sections_fts MATCH ? ORDER BY bm25(sections_fts, \(weights.title), \(weights.heading), \(weights.labels), \(weights.body)), s.note, s.ordinal LIMIT \(limit)", [match]) { statement in
            found.append(Hit(note: Self.text(statement, 0) ?? "", heading: Self.text(statement, 1), text: Self.text(statement, 2) ?? "", hash: Self.text(statement, 3) ?? ""))
        }
        return found
    }

    /// Which of `notes` the store holds, which are the notes the folder's rules let into AI (M50.8).
    func holds(_ notes: [NoteID]) -> Set<NoteID> {
        var held = Set<NoteID>()
        for note in notes { query("SELECT 1 FROM notes WHERE path = ?", [note.relativePath]) { _ in held.insert(note) } }
        return held
    }

    /// One note's sections, in their order in the note.
    func sections(of note: NoteID) -> [Section] {
        var found: [Section] = []
        query("SELECT note, heading, header, body, hash FROM sections WHERE note = ? ORDER BY ordinal", [note.relativePath]) { statement in
            found.append(Section(note: Self.text(statement, 0) ?? "", heading: Self.text(statement, 1), header: Self.text(statement, 2) ?? "", text: Self.text(statement, 3) ?? "", hash: Self.text(statement, 4) ?? ""))
        }
        return found
    }

    /// Every section, by note and then by its place in the note.
    func sections() -> [Section] {
        var found: [Section] = []
        query("SELECT note, heading, header, body, hash FROM sections ORDER BY note, ordinal") { statement in
            found.append(Section(note: Self.text(statement, 0) ?? "", heading: Self.text(statement, 1), header: Self.text(statement, 2) ?? "", text: Self.text(statement, 3) ?? "", hash: Self.text(statement, 4) ?? ""))
        }
        return found
    }
}
