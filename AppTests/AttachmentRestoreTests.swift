import XCTest
@testable import Margin

/// M24.51: Note Health names the newest backup that holds a missing file, and Restore puts the
/// file back at its path through the model.
@MainActor
final class AttachmentRestoreTests: XCTestCase {
    private var root: URL!
    private var model: AppModel!
    private let note = NoteID(relativePath: "Trip/Pier.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AttachmentRestoreTests-\(UUID().uuidString)")
        let notes = root.appendingPathComponent("Notes")
        try FileManager.default.createDirectory(at: notes.appendingPathComponent("Trip"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: notes.appendingPathComponent("attachments"), withIntermediateDirectories: true)
        try Data("# Pier\n\n![pier](../attachments/pier.png) ![map](../attachments/never.png)\n\nAgain ![](../attachments/pier.png)\n".utf8).write(to: notes.appendingPathComponent("Trip/Pier.md"))
        try Data([0x89, 0x50, 0x4E, 0x47, 1]).write(to: notes.appendingPathComponent("attachments/pier.png"))
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathComponent("Snapshots")
        model.backupsBase = root.appendingPathComponent("Backups")
        model.backupTimeZone = .gmt
        try await model.choose(notes, remember: false)
        await model.stopWatching()
        await model.backUpNow()
        try FileManager.default.removeItem(at: notes.appendingPathComponent("attachments/pier.png"))
        await model.open(note)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    func testNoteHealthNamesTheBackupThatHoldsAMissingFileAndRestorePutsItBack() async throws {
        let list = await model.listBackups()
        let backup = try XCTUnwrap(list.backups.first)
        let held = HealthBackup(name: backup.name, at: backup.at, path: "attachments/pier.png")
        let report = try await model.noteHealth()
        XCTAssertEqual(report.issues, [
            HealthIssue(kind: .missingFile, line: 2, target: "../attachments/pier.png", backup: held),
            HealthIssue(kind: .missingFile, line: 2, target: "../attachments/never.png"),
            HealthIssue(kind: .missingFile, line: 4, target: "../attachments/pier.png", backup: held),
        ])
        let restored = await model.restoreFromBackup(RestoreFromBackup(name: held.name, path: held.path))
        XCTAssertEqual(restored, BackupRestored(said: "Restored attachments/pier.png.", failed: false))
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Notes/attachments/pier.png")), Data([0x89, 0x50, 0x4E, 0x47, 1]))
        let after = try await model.noteHealth()
        XCTAssertEqual(after.issues, [HealthIssue(kind: .missingFile, line: 2, target: "../attachments/never.png")])
    }

    func testARestoreThatCannotHappenSaysItFailed() async throws {
        let unknown = await model.restoreFromBackup(RestoreFromBackup(name: "2001-01-01 00.00.00", path: "attachments/pier.png"))
        XCTAssertEqual(unknown, BackupRestored(said: "Margin has no such backup.", failed: true))
        let unnamed = await model.restoreFromBackup(RestoreFromBackup(name: "nope", path: "attachments/pier.png"))
        XCTAssertEqual(unnamed, BackupRestored(said: "Margin has no such backup.", failed: true), "a name that is no backup's time")
        let list = await model.listBackups()
        let name = try XCTUnwrap(list.backups.first?.name)
        let absent = await model.restoreFromBackup(RestoreFromBackup(name: name, path: "attachments/never.png"))
        XCTAssertEqual(absent, BackupRestored(said: "That backup holds no such file.", failed: true))
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Notes/attachments/pier.png").path))
    }
}
