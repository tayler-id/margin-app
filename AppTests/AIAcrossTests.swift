import XCTest
@testable import Margin

final class AcrossStoreTests: XCTestCase {
    private var root: URL!
    private var store: NoteStore!
    private let note = NoteID(relativePath: "Plan.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AcrossStoreTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        store = NoteStore(root: root, snapshots: SnapshotStore(root: root.appendingPathExtension("snapshots")))
        try write("one\r\ntwo\r\n")
        _ = try await store.scan()
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private var file: URL { root.appendingPathComponent("Plan.md") }
    private func write(_ text: String) throws { try Data(text.utf8).write(to: file) }
    private func disk() throws -> String { try XCTUnwrap(String(data: Data(contentsOf: file), encoding: .utf8)) }

    func testAChangeWritesOverTheBytesItWasMadeFrom_inTheNotesOwnLineEndings() async throws {
        let digest = try await store.read(note).diskDigest
        let record = try await store.change(note, to: "one\nTWO\n", ifStill: digest)
        XCTAssertNotNil(record)
        XCTAssertEqual(try disk(), "one\r\nTWO\r\n")
    }

    func testANoteChangedOnDiskIsHeldBack() async throws {
        let digest = try await store.read(note).diskDigest
        try write("changed outside\n")
        let record = try await store.change(note, to: "one\nTWO\n", ifStill: digest)
        XCTAssertNil(record)
        XCTAssertEqual(try disk(), "changed outside\n")
    }

    func testUndoPutsBackTheExactBytes() async throws {
        let digest = try await store.read(note).diskDigest
        let record = try await store.change(note, to: "one\nTWO\n", ifStill: digest)
        let undone = try await store.undo(XCTUnwrap(record))
        XCTAssertTrue(undone)
        XCTAssertEqual(try disk(), "one\r\ntwo\r\n")
    }

    func testUndoLeavesANoteChangedSince() async throws {
        let digest = try await store.read(note).diskDigest
        let record = try await store.change(note, to: "one\nTWO\n", ifStill: digest)
        try write("changed after\n")
        let undone = try await store.undo(XCTUnwrap(record))
        XCTAssertFalse(undone)
        XCTAssertEqual(try disk(), "changed after\n")
    }

    /// The snapshot is what a crash leaves to recover from.
    func testAChangeTakesASnapshotFirst() async throws {
        let digest = try await store.read(note).diskDigest
        _ = try await store.change(note, to: "one\nTWO\n", ifStill: digest)
        let folder = root.appendingPathExtension("snapshots").appendingPathComponent("Plan.md")
        let copies = try FileManager.default.contentsOfDirectory(at: folder, includingPropertiesForKeys: nil)
        XCTAssertEqual(try copies.map { try String(contentsOf: $0, encoding: .utf8) }, ["one\r\ntwo\r\n"])
    }

    func testAReadOnlyNoteIsHeldBack() async throws {
        try Data([0xFF, 0x00, 0xD8]).write(to: file)
        let digest = TextCodec.digest(Data([0xFF, 0x00, 0xD8]))
        let record = try await store.change(note, to: "words\n", ifStill: digest)
        XCTAssertNil(record)
        XCTAssertEqual(try Data(contentsOf: file), Data([0xFF, 0x00, 0xD8]))
    }
}

@MainActor
final class AcrossModelTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let a = NoteID(relativePath: "A.md")
    private let b = NoteID(relativePath: "B.md")
    private let c = NoteID(relativePath: "C.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AcrossModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Private"), withIntermediateDirectories: true)
        for name in ["A", "B", "C"] { try write("\(name).md", "\(name) old\n") }
        try write("Private/Secret.md", "kept\n")
        try write("Out.md", "---\nai: false\n---\nkept\n")
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        try write(".margin/ai.md", "Write for engineers.\n")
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

    private func edits(_ read: AcrossNotes) throws -> [AcrossEdit] {
        try read.notes.map { AcrossEdit(id: $0.id, digest: try XCTUnwrap($0.digest), text: try XCTUnwrap($0.text).replacingOccurrences(of: "old", with: "new")) }
    }

    func testReadingGivesEachNotesTextAndDigest_andTheFoldersInstructions() async throws {
        let read = await model.readAcross([a, b])
        XCTAssertEqual(read.notes.map(\.text), ["A old\n", "B old\n"])
        XCTAssertEqual(read.notes.map(\.problem), [nil, nil])
        XCTAssertEqual(read.notes.first?.digest, TextCodec.digest(Data("A old\n".utf8)).hex)
        XCTAssertEqual(read.context, [AIPreparedContext(title: "Project instructions", words: 3, bytes: 21)])
    }

    func testNotesKeptOutOfAIGoNowhere() async throws {
        let read = await model.readAcross([NoteID(relativePath: "Private/Secret.md"), NoteID(relativePath: "Out.md")])
        XCTAssertEqual(read.notes.map(\.text), [nil, nil])
        XCTAssertEqual(read.notes.map(\.problem), ["Private is kept out of AI by .margin/ai.json.", "This note says ai: false, so it stays out of AI."])
    }

    func testANoteThatCannotBeReadSaysSo() async throws {
        let read = await model.readAcross([NoteID(relativePath: "Gone.md")])
        XCTAssertEqual(read.notes.map(\.problem), ["Margin could not read this note."])
    }

    func testReadingSavesTheOpenNoteFirst() async throws {
        await model.open(a)
        editor.flushReply = FlushResult(id: a, epoch: model.epoch, version: 1, text: "A typed old\n")
        let read = await model.readAcross([a])
        XCTAssertEqual(read.notes.first?.text, "A typed old\n")
    }

    func testApplyingAcrossThreeNotesHoldsBackTheOneChangedOnDisk() async throws {
        let read = await model.readAcross([a, b, c])
        try write("B.md", "B changed outside\n")
        let result = await model.applyAcross(try edits(read))
        XCTAssertEqual(result, AcrossResult(applied: [a, c], held: [AcrossHeld(id: b, reason: "B.md changed on disk, so Margin left it alone.")]))
        XCTAssertEqual(try text("A.md"), "A new\n")
        XCTAssertEqual(try text("B.md"), "B changed outside\n")
        XCTAssertEqual(try text("C.md"), "C new\n")
    }

    func testOneUndoRestoresEveryNoteInTheSet() async throws {
        let read = await model.readAcross([a, b, c])
        _ = await model.applyAcross(try edits(read))
        let result = await model.undoAcross()
        XCTAssertEqual(result, AcrossResult(applied: [a, b, c], held: []))
        XCTAssertEqual(try ["A.md", "B.md", "C.md"].map(text), ["A old\n", "B old\n", "C old\n"])
    }

    func testUndoHoldsBackANoteChangedSince() async throws {
        let read = await model.readAcross([a, b])
        _ = await model.applyAcross(try edits(read))
        try write("B.md", "B later\n")
        let result = await model.undoAcross()
        XCTAssertEqual(result, AcrossResult(applied: [a], held: [AcrossHeld(id: b, reason: "B.md changed since, so Margin left it alone.")]))
        XCTAssertEqual(try text("B.md"), "B later\n")
    }

    func testANoteHeldBackCanBeRestoredOnceTheUserPutsItBack() async throws {
        let read = await model.readAcross([a, b])
        _ = await model.applyAcross(try edits(read))
        try write("B.md", "B later\n")
        _ = await model.undoAcross()
        try write("B.md", "B new\n")
        let second = await model.undoAcross()
        XCTAssertEqual(second, AcrossResult(applied: [b], held: []))
        XCTAssertEqual(try text("B.md"), "B old\n")
    }

    func testASecondUndoHasNothingToDo() async throws {
        let read = await model.readAcross([a])
        _ = await model.applyAcross(try edits(read))
        _ = await model.undoAcross()
        let second = await model.undoAcross()
        XCTAssertEqual(second, AcrossResult(applied: [], held: []))
        XCTAssertEqual(try text("A.md"), "A old\n")
    }

    /// Undo goes by a note's path, so in another folder it would write to the wrong note.
    func testSwitchingFoldersForgetsTheSet() async throws {
        let read = await model.readAcross([a])
        _ = await model.applyAcross(try edits(read))
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        addTeardownBlock { [other] in try? FileManager.default.removeItem(at: other) }
        try Data("A elsewhere\n".utf8).write(to: other.appendingPathComponent("A.md"))
        try await model.choose(other, remember: false)
        let result = await model.undoAcross()
        XCTAssertEqual(result, AcrossResult(applied: [], held: []))
        XCTAssertEqual(try String(contentsOf: other.appendingPathComponent("A.md"), encoding: .utf8), "A elsewhere\n")
    }

    func testANewSetReplacesTheOneUndoWouldRestore() async throws {
        let first = await model.readAcross([a])
        _ = await model.applyAcross(try edits(first))
        let second = await model.readAcross([b])
        _ = await model.applyAcross(try edits(second))
        _ = await model.undoAcross()
        XCTAssertEqual(try text("A.md"), "A new\n")
        XCTAssertEqual(try text("B.md"), "B old\n")
    }

    /// A note added to the set after the read could be one the rules keep out.
    func testApplyRefusesANoteTheRulesKeepOut() async throws {
        let secret = NoteID(relativePath: "Private/Secret.md")
        let digest = TextCodec.digest(Data("kept\n".utf8)).hex
        let result = await model.applyAcross([AcrossEdit(id: secret, digest: digest, text: "changed\n")])
        XCTAssertEqual(result, AcrossResult(applied: [], held: [AcrossHeld(id: secret, reason: "Private is kept out of AI by .margin/ai.json.")]))
        XCTAssertEqual(try text("Private/Secret.md"), "kept\n")
    }

    func testAcceptedTextJoinsTheNotesRecord() async throws {
        let span = AuthorshipSpan(from: 2, to: 5, quote: "new", source: AuthorshipSource(kind: .ai, provider: "onDevice", model: "SystemLanguageModel", at: "2026-11-06T12:00:00.000Z"))
        let read = await model.readAcross([a])
        var edit = try XCTUnwrap(try edits(read).first)
        edit.authorship = [span]
        _ = await model.applyAcross([edit])
        let record = await model.store?.authorship(of: a)
        XCTAssertEqual(record, [span])
    }

    func testTheOpenNoteShowsTheChange() async throws {
        await model.open(a)
        let read = await model.readAcross([a])
        _ = await model.applyAcross(try edits(read))
        let shown = editor.sent.compactMap { message -> String? in
            switch message {
            case .openDocument(let document): document.text
            case .applyExternalText(let applied): applied.text
            default: nil
            }
        }
        XCTAssertEqual(shown.last, "A new\n")
    }

    func testAPreparationForAnotherNoteUsesThatNotesRules() async throws {
        await model.open(a)
        let prepared = await model.aiPreparation(for: NoteID(relativePath: "Private/Secret.md"))
        XCTAssertEqual(prepared, .refused("Private is kept out of AI by .margin/ai.json."))
    }
}

@MainActor
final class AcrossRunTests: XCTestCase {
    func testAnAcrossRunsTaskIsWhatTheUserAsked() throws {
        let run = AIRun(run: 7, command: "ai.across", scope: .note, text: "words", detail: "Rename Acme to Apex", note: NoteID(relativePath: "A.md"))
        XCTAssertEqual(AICommand.request(for: run)?.task, "Rename Acme to Apex")
    }

    func testAnEmptyAskRunsNothing() {
        XCTAssertNil(AICommand.request(for: AIRun(run: 7, command: "ai.across", scope: .note, text: "words", detail: "  ")))
    }

    func testARunForAnotherNoteAsksThatNotesRules() async {
        var asked: [NoteID?] = []
        let ai = AIRunner(provider: { FakeProvider(events: [.finished(.done, nil)]) }, send: { _ in }, prepare: { note in
            asked.append(note)
            return .ready([])
        })
        let note = NoteID(relativePath: "B.md")
        await ai.run(AIRun(run: 7, command: "ai.across", scope: .note, text: "words", detail: "Fix", note: note))
        XCTAssertEqual(asked, [note])
    }
}
