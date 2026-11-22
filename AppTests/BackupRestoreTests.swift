import XCTest
@testable import Margin

/// M24.271: a backup's notes against the notes folder, and putting one back without overwriting.
final class BackupRestoreTests: XCTestCase {
    private var base: URL!
    private var source: URL!
    private var root: URL!
    private let backup = "2026-11-14 10.30.00"

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("BackupRestoreTests-\(UUID().uuidString)")
        source = base.appendingPathComponent("Notes", isDirectory: true)
        root = base.appendingPathComponent("Backups", isDirectory: true)
        for (path, text) in ["Notes/Plan.md": "# Plan\nnow\n", "Notes/Same.md": "# Same\n",
                             "Backups/2026-11-14 10.30.00/Plan.md": "# Plan\nthen\n", "Backups/2026-11-14 10.30.00/Same.md": "# Same\n",
                             "Backups/2026-11-14 10.30.00/Work/Gone.md": "# Gone\n", "Backups/2026-11-14 10.30.00/pier.png": "PNG",
                             "Backups/2026-11-14 10.30.00/.hidden.md": "no\n", "Backups/elsewhere.md": "# Outside\n"] {
            let url = base.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(text.utf8).write(to: url)
        }
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private var store: BackupStore { BackupStore(root: root, source: source) }

    func testABackupsNotesSayWhatEachIsNow() async throws {
        let notes = try await store.notes(in: backup, extensions: ["md"])
        XCTAssertEqual(notes.map(\.path), ["Plan.md", "Same.md", "Work/Gone.md"], "the picture and the hidden note are no notes")
        XCTAssertEqual(notes.map(\.state), [.changed, .same, .gone])
    }

    /// M42.31: an encrypted note lists in a backup and comes back beside itself still encrypted.
    func testAnEncryptedNoteListsAndRestoresUnderItsOwnName() async throws {
        for (path, text) in ["Notes/Vault.md.age": "age now\n", "Backups/2026-11-14 10.30.00/Vault.md.age": "age then\n"] {
            try Data(text.utf8).write(to: base.appendingPathComponent(path))
        }
        let notes = try await store.notes(in: backup, extensions: ["md"])
        XCTAssertEqual(notes.map(\.path), ["Plan.md", "Same.md", "Vault.md.age", "Work/Gone.md"])
        let changed = try await store.restore("Vault.md.age", from: backup, label: "2026-11-14 10.30")
        XCTAssertEqual(changed, "Vault (backup 2026-11-14 10.30).md.age")
        XCTAssertEqual(try String(contentsOf: source.appendingPathComponent("Vault (backup 2026-11-14 10.30).md.age"), encoding: .utf8), "age then\n")
    }

    func testARestoreNeverOverwrites() async throws {
        let gone = try await store.restore("Work/Gone.md", from: backup, label: "2026-11-14 10.30")
        XCTAssertEqual(gone, "Work/Gone.md")
        XCTAssertEqual(try String(contentsOf: source.appendingPathComponent("Work/Gone.md"), encoding: .utf8), "# Gone\n")
        let changed = try await store.restore("Plan.md", from: backup, label: "2026-11-14 10.30")
        XCTAssertEqual(changed, "Plan (backup 2026-11-14 10.30).md")
        XCTAssertEqual(try String(contentsOf: source.appendingPathComponent("Plan.md"), encoding: .utf8), "# Plan\nnow\n")
        XCTAssertEqual(try String(contentsOf: source.appendingPathComponent("Plan (backup 2026-11-14 10.30).md"), encoding: .utf8), "# Plan\nthen\n")
        let again = try await store.restore("Plan.md", from: backup, label: "2026-11-14 10.30")
        XCTAssertEqual(again, "Plan (backup 2026-11-14 10.30 2).md")
        let same = try await store.restore("Same.md", from: backup, label: "2026-11-14 10.30")
        XCTAssertNil(same)
    }

    func testANameOrPathOutsideTheBackupIsRefused() async throws {
        do {
            _ = try await store.notes(in: "..", extensions: ["md"])
            XCTFail("a name it does not list was read")
        } catch let error as BackupStore.BackupError {
            XCTAssertEqual(error, .noSuchBackup)
        }
        do {
            _ = try await store.restore("../elsewhere.md", from: backup, label: "x")
            XCTFail("a path outside the backup was restored")
        } catch let error as BackupStore.BackupError {
            XCTAssertEqual(error, .noSuchNote)
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: source.appendingPathComponent("../elsewhere.md").standardizedFileURL.path) && FileManager.default.fileExists(atPath: base.appendingPathComponent("Notes/elsewhere.md").path))
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: source.path).sorted(), ["Plan.md", "Same.md"])
    }

    /// M24.51: the newest backup with a file at a path, past newer ones without it.
    func testTheNewestBackupThatHoldsAFileIsFound() async throws {
        for (path, text) in ["2026-11-14 11.30.00/Plan.md": "# Plan\n", "2026-11-13 09.00.00/pier.png": "OLD", "2026-11-13 09.00.00/attachments/map.png": "MAP"] {
            let url = root.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(text.utf8).write(to: url)
        }
        let pier = try await store.newest(holding: "pier.png")
        XCTAssertEqual(pier?.name, "2026-11-14 10.30.00", "the newest backup holds no pier.png, so the one before it")
        XCTAssertEqual(pier?.at, BackupStore.time(of: "2026-11-14 10.30.00"))
        let map = try await store.newest(holding: "attachments/map.png")
        XCTAssertEqual(map?.name, "2026-11-13 09.00.00")
        let none = try await store.newest(holding: "attachments/none.png")
        XCTAssertNil(none?.name)
        let folder = try await store.newest(holding: "Work")
        XCTAssertNil(folder?.name, "a folder is no file")
        let outside = try await store.newest(holding: "../elsewhere.md")
        XCTAssertNil(outside?.name, "a path that climbs out of every backup")
    }
}

/// M24.271: browsing and restoring through the model.
@MainActor
final class BackupBrowseModelTests: XCTestCase {
    private var root: URL!
    private var model: AppModel!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("BackupBrowseModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Notes"), withIntermediateDirectories: true)
        try Data("# Plan\nthen\n".utf8).write(to: root.appendingPathComponent("Notes/Plan.md"))
        try Data("# Draft\n".utf8).write(to: root.appendingPathComponent("Notes/Draft.md"))
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathComponent("Snapshots")
        model.backupsBase = root.appendingPathComponent("Backups")
        model.backupTimeZone = .gmt
        try await model.choose(root.appendingPathComponent("Notes"), remember: false)
        await model.stopWatching()
        await model.backUpNow()
        try Data("# Plan\nnow\n".utf8).write(to: root.appendingPathComponent("Notes/Plan.md"))
        try FileManager.default.removeItem(at: root.appendingPathComponent("Notes/Draft.md"))
        await model.apply(FolderEvents(paths: ["Plan.md", "Draft.md"].map { root.appendingPathComponent("Notes").appendingPathComponent($0).path }, rescan: false))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    func testTheListAndABackupsNotesComeBack() async throws {
        let list = await model.listBackups()
        XCTAssertEqual(list.backups.count, 1)
        XCTAssertEqual(list.backups.first?.files, 2)
        XCTAssertEqual(list.backups.first.flatMap { BackupStore.time(of: $0.name)?.ISO8601Format() }, list.backups.first?.at)
        let notes = await model.listBackupNotes(list.backups.first?.name ?? "")
        XCTAssertEqual(notes, BackupNotes(notes: [BackupNote(path: "Draft.md", state: .gone), BackupNote(path: "Plan.md", state: .changed)]))
        let unknown = await model.listBackupNotes("nope")
        XCTAssertEqual(unknown, BackupNotes(problem: "Margin has no such backup."))
    }

    func testARestoreSaysWhatItDidAndTheNoteJoinsTheList() async throws {
        let name = (await model.listBackups()).backups.first?.name ?? ""
        let restored = await model.restoreFromBackup(RestoreFromBackup(name: name, path: "Draft.md"))
        XCTAssertEqual(restored, BackupRestored(said: "Restored Draft.md.", failed: false))
        XCTAssertTrue(model.notes.contains { $0.id == NoteID(relativePath: "Draft.md") })
        let beside = await model.restoreFromBackup(RestoreFromBackup(name: name, path: "Plan.md"))
        XCTAssertEqual(beside, BackupRestored(said: "Put Plan (backup \(name.prefix(16))).md beside Plan.md, which changed since.", failed: false))
        XCTAssertTrue(model.notes.contains { $0.id == NoteID(relativePath: "Plan (backup \(name.prefix(16))).md") })
        let same = await model.restoreFromBackup(RestoreFromBackup(name: name, path: "Draft.md"))
        XCTAssertEqual(same, BackupRestored(said: "Draft.md is the same as in that backup.", failed: false))
        let outside = await model.restoreFromBackup(RestoreFromBackup(name: name, path: "../Notes/Plan.md"))
        XCTAssertEqual(outside, BackupRestored(said: "That backup holds no such file.", failed: true))
    }

    func testShowInFinderOpensOnlyABackupItLists() async throws {
        var opened: [URL] = []
        model.openInFinder = { opened.append($0) }
        let name = (await model.listBackups()).backups.first?.name ?? ""
        await model.showBackup(name)
        await model.showBackup("..")
        XCTAssertEqual(opened, [model.backupsRoot.appendingPathComponent(name, isDirectory: true)])
    }
}
