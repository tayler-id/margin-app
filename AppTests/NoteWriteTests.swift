import XCTest
@testable import Margin

/// A base's cell edits a note the editor does not have open (M28.6). The page reads the note,
/// sets one key with its front matter writer, and native writes the text over the bytes it read.
final class NoteWriteStoreTests: XCTestCase {
    private var root: URL!
    private var store: NoteStore!
    private let note = NoteID(relativePath: "Plan.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteWriteStoreTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        store = NoteStore(root: root, snapshots: SnapshotStore(root: root.appendingPathExtension("snapshots")))
        try write("---\r\nstatus: draft\r\n---\r\n")
        _ = try await store.scan()
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private var file: URL { root.appendingPathComponent("Plan.md") }
    private func write(_ text: String) throws { try Data(text.utf8).write(to: file) }
    private func disk() throws -> String { try XCTUnwrap(String(data: Data(contentsOf: file), encoding: .utf8)) }

    func testAWriteKeepsTheBytesOnEachSide_inTheNotesOwnLineEndings() async throws {
        let digest = try await store.read(note).diskDigest
        let record = try await store.write(note, text: "---\nstatus: done\n---\n", ifStill: digest)
        XCTAssertEqual(try disk(), "---\r\nstatus: done\r\n---\r\n")
        XCTAssertEqual(record?.before, Data("---\r\nstatus: draft\r\n---\r\n".utf8))
        XCTAssertEqual(record?.after, Data("---\r\nstatus: done\r\n---\r\n".utf8))
    }

    func testSwappingPutsEachSideBackInTurn() async throws {
        let digest = try await store.read(note).diskDigest
        let written = try await store.write(note, text: "---\nstatus: done\n---\n", ifStill: digest)
        let record = try XCTUnwrap(written)
        let undone = try await store.swap(record, back: true)
        XCTAssertTrue(undone)
        XCTAssertEqual(try disk(), "---\r\nstatus: draft\r\n---\r\n")
        let redone = try await store.swap(record, back: false)
        XCTAssertTrue(redone)
        XCTAssertEqual(try disk(), "---\r\nstatus: done\r\n---\r\n")
    }

    func testASwapLeavesANoteChangedSince() async throws {
        let digest = try await store.read(note).diskDigest
        let written = try await store.write(note, text: "---\nstatus: done\n---\n", ifStill: digest)
        let record = try XCTUnwrap(written)
        try write("changed after\n")
        let undone = try await store.swap(record, back: true)
        XCTAssertFalse(undone)
        XCTAssertEqual(try disk(), "changed after\n")
    }

    func testAWriteOverBytesThatChangedIsHeldBack() async throws {
        let digest = try await store.read(note).diskDigest
        try write("changed outside\n")
        let record = try await store.write(note, text: "---\nstatus: done\n---\n", ifStill: digest)
        XCTAssertNil(record)
        XCTAssertEqual(try disk(), "changed outside\n")
    }
}

@MainActor
final class NoteWriteModelTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let a = NoteID(relativePath: "A.md")
    private let b = NoteID(relativePath: "B.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteWriteModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Private"), withIntermediateDirectories: true)
        try write("A.md", "---\nstatus: draft\n---\nA\n")
        try write("B.md", "---\nstatus: draft\n---\nB\n")
        try write("Private/Secret.md", "---\nstatus: draft\n---\nkept\n")
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
    }

    override func tearDown() async throws {
        await model.stopWatching()
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    private func text(_ path: String) throws -> String {
        try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8)
    }

    private func status(of id: NoteID) async -> PropertyValue? {
        let rows = await model.index.evaluate(EvaluateBase(filter: nil, columns: ["status"]), today: "2026-11-09")
        return rows.rows.first { $0.id == id.relativePath }?.values["status"]
    }

    /// Reads B and writes it back with `status: done`, as a cell does.
    private func setDone(_ id: NoteID) async throws -> NoteWritten {
        let read = await model.readNote(id)
        let digest = try XCTUnwrap(read.digest)
        let edited = try XCTUnwrap(read.text).replacingOccurrences(of: "status: draft", with: "status: done")
        return await model.writeNote(WriteNote(id: id, digest: digest, text: edited))
    }

    func testReadingGivesTheTextAndTheDigestOfItsBytes() async throws {
        let read = await model.readNote(b)
        XCTAssertEqual(read, NoteRead(text: "---\nstatus: draft\n---\nB\n", digest: TextCodec.digest(Data("---\nstatus: draft\n---\nB\n".utf8)).hex))
    }

    func testReadingSavesTheOpenNoteFirst() async throws {
        await model.open(a)
        editor.flushReply = FlushResult(id: a, epoch: model.epoch, version: 1, text: "---\nstatus: typed\n---\nA\n")
        let read = await model.readNote(a)
        XCTAssertEqual(read.text, "---\nstatus: typed\n---\nA\n")
    }

    /// M24.171: a note to show beside the draft is read as it is on disk, and nothing is saved or written.
    func testPeekingGivesANotesTextAndSavesNothing() async throws {
        await model.open(a)
        editor.sent = []
        editor.flushReply = FlushResult(id: a, epoch: model.epoch, version: 1, text: "---\nstatus: typed\n---\nA\n")
        let peeked = await model.peekNote(b)
        XCTAssertEqual(peeked, NotePeek(text: "---\nstatus: draft\n---\nB\n"))
        XCTAssertEqual(editor.sent, [], "the open note is not saved, since nothing is written")
        XCTAssertEqual(try text("B.md"), "---\nstatus: draft\n---\nB\n")
    }

    func testPeekingAReadOnlyNoteGivesItsTextAndAGoneNoteSaysSo() async throws {
        // Latin-1 bytes are no UTF-8, so the note opens read-only, and its text is still shown.
        try Data([0x43, 0x61, 0x66, 0xE9, 0x0A]).write(to: root.appendingPathComponent("Latin.md"))
        let latin = await model.peekNote(NoteID(relativePath: "Latin.md"))
        XCTAssertEqual(latin, NotePeek(text: "Caf\u{FFFD}\n"))
        let gone = await model.peekNote(NoteID(relativePath: "Gone.md"))
        XCTAssertEqual(gone, NotePeek(problem: "Gone.md is no longer in the notes folder."))
    }

    func testANoteThatCannotBeReadOrWrittenSaysSo() async throws {
        let gone = await model.readNote(NoteID(relativePath: "Gone.md"))
        XCTAssertEqual(gone, NoteRead(problem: "Margin could not read Gone.md."))
        try Data([0xFF, 0x00, 0xD8]).write(to: root.appendingPathComponent("Odd.md"))
        let odd = await model.readNote(NoteID(relativePath: "Odd.md"))
        XCTAssertNil(odd.text)
        XCTAssertNotNil(odd.problem)
    }

    /// M28.F2: the note opens before the index holds the folder, so the page hears when the index
    /// is ready and after each outside change, and its bases ask again.
    func testThePageHearsOnceTheIndexHoldsTheFolder_andAfterAnOutsideChange() async throws {
        let opened = try XCTUnwrap(editor.sent.firstIndex { if case .openDocument = $0 { true } else { false } })
        let changed = try XCTUnwrap(editor.sent.lastIndex { if case .notesChanged = $0 { true } else { false } })
        XCTAssertLessThan(opened, changed)
        // The real watcher would deliver the same write a second time, so this test delivers it alone.
        await model.stopWatching()
        editor.sent = []
        try write("B.md", "---\nstatus: done\n---\nB\n")
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("B.md").path], rescan: false))
        XCTAssertEqual(editor.sent.filter { if case .notesChanged = $0 { true } else { false } }.count, 1)
        editor.sent = []
        await model.apply(FolderEvents(paths: [], rescan: true))
        XCTAssertEqual(editor.sent.filter { if case .notesChanged = $0 { true } else { false } }.count, 1, "a full rescan rebuilds the index too")
    }

    /// M28.F3: the page reads and writes only files the note list shows.
    func testAFileThatIsNotANoteIsNeitherReadNorWritten() async throws {
        try write("Data.json", "{\"status\": \"draft\"}\n")
        try write(".Hidden.md", "---\nstatus: draft\n---\n")
        for path in ["Data.json", ".margin/ai.json", ".Hidden.md"] {
            let id = NoteID(relativePath: path)
            let read = await model.readNote(id)
            XCTAssertEqual(read, NoteRead(problem: "\(path) is not a note, so Margin left it alone."), path)
            let before = try text(path)
            let written = await model.writeNote(WriteNote(id: id, digest: TextCodec.digest(Data(before.utf8)).hex, text: "changed\n"))
            XCTAssertEqual(written, NoteWritten(problem: "\(path) is not a note, so Margin left it alone."), path)
            XCTAssertEqual(try text(path), before, path)
        }
    }

    func testAWriteChangesTheNote_andTheIndexReadsTheNewValue() async throws {
        let written = try await setDone(b)
        XCTAssertEqual(written, NoteWritten(edit: 1))
        XCTAssertEqual(try text("B.md"), "---\nstatus: done\n---\nB\n")
        let shown = await status(of: b)
        XCTAssertEqual(shown, .text("done"))
    }

    func testAWriteOverANoteChangedOnDiskIsHeldBack() async throws {
        let read = await model.readNote(b)
        try write("B.md", "---\nstatus: outside\n---\nB\n")
        let written = await model.writeNote(WriteNote(id: b, digest: try XCTUnwrap(read.digest), text: "---\nstatus: done\n---\nB\n"))
        XCTAssertEqual(written, NoteWritten(problem: "B.md changed on disk, so Margin left it alone."))
        XCTAssertEqual(try text("B.md"), "---\nstatus: outside\n---\nB\n")
    }

    func testUndoAndRedoSwapTheBytes_andTheIndexFollows() async throws {
        let done = try await setDone(b)
        let edit = try XCTUnwrap(done.edit)
        let undone = await model.undoNoteWrite(UndoNoteWrite(edit: edit, redo: false))
        XCTAssertEqual(undone, NoteWritten(edit: edit))
        XCTAssertEqual(try text("B.md"), "---\nstatus: draft\n---\nB\n")
        let afterUndo = await status(of: b)
        XCTAssertEqual(afterUndo, .text("draft"))
        let redone = await model.undoNoteWrite(UndoNoteWrite(edit: edit, redo: true))
        XCTAssertEqual(redone, NoteWritten(edit: edit))
        XCTAssertEqual(try text("B.md"), "---\nstatus: done\n---\nB\n")
    }

    func testUndoLeavesANoteChangedSince() async throws {
        let done = try await setDone(b)
        let edit = try XCTUnwrap(done.edit)
        try write("B.md", "---\nstatus: later\n---\nB\n")
        let undone = await model.undoNoteWrite(UndoNoteWrite(edit: edit, redo: false))
        XCTAssertEqual(undone, NoteWritten(problem: "B.md changed since, so Margin left it alone."))
        XCTAssertEqual(try text("B.md"), "---\nstatus: later\n---\nB\n")
    }

    func testEachWriteHasItsOwnUndo() async throws {
        let doneA = try await setDone(a)
        let doneB = try await setDone(b)
        let first = try XCTUnwrap(doneA.edit)
        let second = try XCTUnwrap(doneB.edit)
        XCTAssertEqual([first, second], [1, 2])
        _ = await model.undoNoteWrite(UndoNoteWrite(edit: first, redo: false))
        XCTAssertEqual(try text("A.md"), "---\nstatus: draft\n---\nA\n")
        XCTAssertEqual(try text("B.md"), "---\nstatus: done\n---\nB\n")
    }

    func testAnEditMarginNoLongerHoldsChangesNothing() async throws {
        let unknown = await model.undoNoteWrite(UndoNoteWrite(edit: 9, redo: false))
        XCTAssertEqual(unknown, NoteWritten(problem: "Margin no longer holds this edit, so it left the note alone."))
    }

    /// Margin keeps the newest 100, so a long session's history cannot grow without end.
    func testTheOldestEditIsForgottenAfterAHundredMore() async throws {
        let done = try await setDone(b)
        let first = try XCTUnwrap(done.edit)
        for round in 0..<100 {
            let read = await model.readNote(a)
            _ = await model.writeNote(WriteNote(id: a, digest: try XCTUnwrap(read.digest), text: "---\nstatus: \(round)\n---\nA\n"))
        }
        let undone = await model.undoNoteWrite(UndoNoteWrite(edit: first, redo: false))
        XCTAssertEqual(undone, NoteWritten(problem: "Margin no longer holds this edit, so it left the note alone."))
        let held = await model.undoNoteWrite(UndoNoteWrite(edit: first + 1, redo: false))
        XCTAssertEqual(held, NoteWritten(problem: "A.md changed since, so Margin left it alone."), "still held, though later writes changed A")
        let newest = await model.undoNoteWrite(UndoNoteWrite(edit: first + 100, redo: false))
        XCTAssertEqual(newest, NoteWritten(edit: first + 100))
        XCTAssertEqual(try text("A.md"), "---\nstatus: 98\n---\nA\n")
    }

    /// An edit is the user's own, so a folder's AI rules do not apply to it.
    func testANoteKeptOutOfAIIsStillTheUsersToEdit() async throws {
        let written = try await setDone(NoteID(relativePath: "Private/Secret.md"))
        XCTAssertEqual(written, NoteWritten(edit: 1))
        XCTAssertEqual(try text("Private/Secret.md"), "---\nstatus: done\n---\nkept\n")
    }

    /// Undo goes by a note's path, so in another folder it would write to the wrong note.
    func testSwitchingFoldersForgetsTheEdits() async throws {
        let done = try await setDone(a)
        let edit = try XCTUnwrap(done.edit)
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        addTeardownBlock { [other] in try? FileManager.default.removeItem(at: other) }
        try Data("---\nstatus: done\n---\nA\n".utf8).write(to: other.appendingPathComponent("A.md"))
        try await model.choose(other, remember: false)
        let undone = await model.undoNoteWrite(UndoNoteWrite(edit: edit, redo: false))
        XCTAssertEqual(undone, NoteWritten(problem: "Margin no longer holds this edit, so it left the note alone."))
        XCTAssertEqual(try String(contentsOf: other.appendingPathComponent("A.md"), encoding: .utf8), "---\nstatus: done\n---\nA\n")
    }
}
