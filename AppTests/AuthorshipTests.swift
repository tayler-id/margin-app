import XCTest
@testable import Margin

final class AuthorshipStoreTests: XCTestCase {
    private var root: URL!
    private var store: NoteStore!
    private let note = NoteID(relativePath: "Plan.md")
    private let span = AuthorshipSpan(from: 4, to: 7, quote: "dos", source: AuthorshipSource(kind: .ai, provider: "claude", model: "claude-opus-5-5", at: "2026-11-06T12:00:00.000Z"))

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AuthorshipStoreTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        store = NoteStore(root: root, snapshots: SnapshotStore(root: root.appendingPathExtension("snapshots")))
        try Data("one dos\n".utf8).write(to: root.appendingPathComponent("Plan.md"))
        _ = try await store.scan()
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private var records: [String] {
        (try? FileManager.default.contentsOfDirectory(atPath: root.appendingPathComponent(".margin/authorship").path)) ?? []
    }

    func testAMissingRecordIsNil() async {
        let spans = await store.authorship(of: note)
        XCTAssertNil(spans)
    }

    func testARecordReadsBackFromAFileNamedForTheNote() async throws {
        try await store.setAuthorship([span], of: note)
        let spans = await store.authorship(of: note)
        XCTAssertEqual(spans, [span])
        XCTAssertEqual(records, ["\(AuthorshipFile.name(for: note)).json"])
    }

    /// SHA-256 of the path, so a name holds no part of the note's title.
    func testTheFileNameIsTheHashOfTheNotesPath() {
        XCTAssertEqual(AuthorshipFile.name(for: NoteID(relativePath: "Plan.md")), "dde1614c4051ac71f0b96d482590082d")
    }

    func testTheFileHoldsAVersionAndItsSpans() async throws {
        try await store.setAuthorship([span], of: note)
        let file = root.appendingPathComponent(".margin/authorship/\(try XCTUnwrap(records.first))")
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(contentsOf: file)) as? NSDictionary)
        XCTAssertEqual(json, [
            "version": 1,
            "spans": [["from": 4, "to": 7, "quote": "dos", "source": ["kind": "ai", "provider": "claude", "model": "claude-opus-5-5", "at": "2026-11-06T12:00:00.000Z"]]],
        ] as NSDictionary)
    }

    func testAnEmptyRecordLeavesNoFile() async throws {
        try await store.setAuthorship([span], of: note)
        try await store.setAuthorship([], of: note)
        XCTAssertEqual(records, [])
    }

    /// A record iCloud keeps only in the cloud is not read, since the read waits on the download.
    /// The note opens without its marks, and the download starts for the next opening.
    func testARecordStillInICloudIsNotReadAndItsDownloadStarts() async throws {
        let asked = Asked()
        let cloud = NoteStore(root: root, snapshots: SnapshotStore(root: root.appendingPathExtension("snapshots")), startDownload: { asked.add($0) }, isDataless: { $0.path.contains("/.margin/authorship/") })
        _ = try await cloud.scan()
        try await cloud.setAuthorship([span], of: note)
        let spans = await cloud.authorship(of: note)
        XCTAssertNil(spans)
        XCTAssertEqual(asked.urls.map(\.lastPathComponent), ["\(AuthorshipFile.name(for: note)).json"])
    }

    func testARecordOnThisMacIsReadWithNoDownload() async throws {
        let asked = Asked()
        let local = NoteStore(root: root, snapshots: SnapshotStore(root: root.appendingPathExtension("snapshots")), startDownload: { asked.add($0) }, isDataless: { _ in false })
        _ = try await local.scan()
        try await local.setAuthorship([span], of: note)
        let spans = await local.authorship(of: note)
        XCTAssertEqual(spans, [span])
        XCTAssertEqual(asked.urls, [])
    }

    /// The real check reads the file's flags. A file written here is on this Mac, and a missing one is not dataless.
    func testAFileOnThisMacIsNotDataless() throws {
        let file = root.appendingPathComponent("Plan.md")
        XCTAssertFalse(NoteStore.isDataless(file))
        XCTAssertFalse(NoteStore.isDataless(root.appendingPathComponent("Missing.md")))
    }

    func testABrokenFileReadsAsNoRecord() async throws {
        try await store.setAuthorship([span], of: note)
        let file = root.appendingPathComponent(".margin/authorship/\(try XCTUnwrap(records.first))")
        try Data("not json".utf8).write(to: file)
        let spans = await store.authorship(of: note)
        XCTAssertNil(spans)
    }

    func testARenameKeepsTheRecord() async throws {
        try await store.setAuthorship([span], of: note)
        let renamed = try await store.rename(note, to: "Roadmap")
        let spans = await store.authorship(of: renamed)
        let old = await store.authorship(of: note)
        XCTAssertEqual(spans, [span])
        XCTAssertNil(old)
    }

    func testARenameOutsideMarginKeepsTheRecord() async throws {
        try await store.setAuthorship([span], of: note)
        _ = try await store.read(note)
        try FileManager.default.moveItem(at: root.appendingPathComponent("Plan.md"), to: root.appendingPathComponent("Moved.md"))
        let moved = NoteID(relativePath: "Moved.md")
        let found = await store.follow(note, among: [moved])
        XCTAssertEqual(found, moved)
        let spans = await store.authorship(of: moved)
        XCTAssertEqual(spans, [span])
    }

    func testARenameOfANoteWithNoRecordIsFine() async throws {
        let renamed = try await store.rename(note, to: "Roadmap")
        XCTAssertEqual(renamed, NoteID(relativePath: "Roadmap.md"))
    }
}

@MainActor
final class AuthorshipModelTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let note = NoteID(relativePath: "Plan.md")
    private let span = AuthorshipSpan(from: 4, to: 7, quote: "dos", source: AuthorshipSource(kind: .ai, provider: "onDevice", model: "SystemLanguageModel", at: "2026-11-06T12:00:00.000Z"))

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AuthorshipModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("one two\n".utf8).write(to: root.appendingPathComponent("Plan.md"))
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.open(note)
    }

    override func tearDown() async throws {
        await model.stopWatching()
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private var records: [String] {
        (try? FileManager.default.contentsOfDirectory(atPath: root.appendingPathComponent(".margin/authorship").path)) ?? []
    }

    func testASaveWritesTheRecordBesideTheNote_andTheNotesBytesHoldNoTrace() async throws {
        let result = await model.save(Save(id: note, epoch: model.epoch, version: 1, text: "one dos\n", authorship: [span]))
        XCTAssertEqual(result.outcome, .written)
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Plan.md")), Data("one dos\n".utf8))
        XCTAssertEqual(records.count, 1)
    }

    func testASaveWithNoRecordWritesNone() async throws {
        await model.save(Save(id: note, epoch: model.epoch, version: 1, text: "one dos\n"))
        XCTAssertEqual(records, [])
    }

    func testAStaleSaveWritesNoRecord() async throws {
        await model.save(Save(id: note, epoch: model.epoch - 1, version: 1, text: "one dos\n", authorship: [span]))
        XCTAssertEqual(records, [])
    }

    func testAnEmptiedRecordRemovesItsFile() async throws {
        await model.save(Save(id: note, epoch: model.epoch, version: 1, text: "one dos\n", authorship: [span]))
        await model.save(Save(id: note, epoch: model.epoch, version: 2, text: "one\n", authorship: []))
        XCTAssertEqual(records, [])
    }

    func testOpeningANoteSendsItsRecord() async throws {
        await model.save(Save(id: note, epoch: model.epoch, version: 1, text: "one dos\n", authorship: [span]))
        await model.open(note)
        let opened = editor.sent.compactMap { if case .openDocument(let document) = $0 { document } else { nil } }.last
        XCTAssertEqual(opened?.authorship, [span])
    }

    func testASaveOfTheSameTextStillWritesTheRecord() async throws {
        let result = await model.save(Save(id: note, epoch: model.epoch, version: 1, text: "one two\n", authorship: [span]))
        XCTAssertEqual(result.outcome, .unchanged)
        XCTAssertEqual(records.count, 1)
    }

    /// The page closes the note before a folder switch, and what it held goes to the old folder.
    func testClosingForAFolderSwitchWritesTheRecord() async throws {
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: other) }
        editor.closeReply = FlushResult(id: note, epoch: model.epoch, version: 1, text: "one dos\n", authorship: [span])
        try await model.choose(other, remember: false)
        XCTAssertEqual(records.count, 1)
    }

    /// A reloaded page holds nothing, so the record comes back with the note.
    func testReopeningSendsTheRecord() async throws {
        await model.save(Save(id: note, epoch: model.epoch, version: 1, text: "one dos\n", authorship: [span]))
        await model.reopen()
        let opened = editor.sent.compactMap { if case .openDocument(let document) = $0 { document } else { nil } }.last
        XCTAssertEqual(opened?.authorship, [span])
    }

    func testAFlushCarriesTheRecord() async throws {
        editor.flushReply = FlushResult(id: note, epoch: model.epoch, version: 1, text: "one dos\n", authorship: [span])
        await model.flush()
        XCTAssertEqual(records.count, 1)
    }
}

/// The files a test store asked iCloud to download.
private final class Asked: @unchecked Sendable {
    private let lock = NSLock()
    private var held: [URL] = []
    var urls: [URL] { lock.withLock { held } }
    func add(_ url: URL) { lock.withLock { held.append(url) } }
}
