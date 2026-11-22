import XCTest
@testable import Margin

/// M42.5: Export Encryption Key… writes this Mac's keys as an age identity file, Import Encryption
/// Key… adds the keys a file holds so their notes open here, and Lock Encrypted Notes forgets the keys
/// and closes an encrypted note until Touch ID or the password unlocks them again.
@MainActor
final class EncryptionKeyFileTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private var mine: Age.Identity!
    private var keys: MemoryEncryptionKeys!
    private let plan = NoteID(relativePath: "Plan.md.age")
    private let alpha = NoteID(relativePath: "A.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("EncryptionKeyFileTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        mine = Age.Identity.generate()
        try Age.encrypt(Data("# Plan\n\nThe harbour wall.\n".utf8), to: XCTUnwrap(mine.recipient)).write(to: root.appendingPathComponent("Plan.md.age"))
        try Data("alpha\n".utf8).write(to: root.appendingPathComponent("A.md"))
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 1_000)], ofItemAtPath: root.appendingPathComponent("Plan.md.age").path)
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 2_000)], ofItemAtPath: root.appendingPathComponent("A.md").path)
        editor = FakeEditor()
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "EncryptionKeyFileTests-\(UUID().uuidString)"))
        model = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        model.now = { Date(timeIntervalSince1970: 1_795_000_000) }
        keys = MemoryEncryptionKeys(mine)
        model.encryptionKeys = keys
        try await model.choose(root, remember: false)
        await model.stopWatching()
        editor.sent = []
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
        try? FileManager.default.removeItem(at: root.appendingPathComponent("key.txt"))
    }

    private var notices: [String] { editor.sent.compactMap { if case .notice(let notice) = $0 { notice.text } else { nil } } }

    private var opens: [OpenDocument] { editor.sent.compactMap { if case .openDocument(let open) = $0 { open } else { nil } } }

    func testAnExportedFileIsAnAgeIdentityFileTheCodecReads() async throws {
        let file = root.appendingPathComponent("key.txt")
        await model.exportEncryptionKey(to: file)
        let text = try String(contentsOf: file, encoding: .utf8)
        let recipient = try XCTUnwrap(mine.recipient)
        XCTAssertEqual(text, "# Margin's key for encrypted notes, exported 2026-11-18T11:06:40Z\n# public key: \(recipient.encoded)\n\(mine.encoded)\n")
        XCTAssertEqual(AgeKeyFile.identities(in: text).map(\.encoded), [mine.encoded])
        let permissions = try FileManager.default.attributesOfItem(atPath: file.path)[.posixPermissions] as? Int
        XCTAssertEqual(permissions, 0o600, "only the owner reads it")
        XCTAssertEqual(notices, ["Exported the key to key.txt. Anyone with that file can read your encrypted notes."])
    }

    func testExportWithNoKeyYetWritesNothingAndSaysSo() async throws {
        model.encryptionKeys = MemoryEncryptionKeys()
        let file = root.appendingPathComponent("key.txt")
        await model.exportEncryptionKey(to: file)
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
        XCTAssertEqual(notices, ["This Mac has no key for encrypted notes yet. Encrypt a note to make one."])
    }

    func testAnImportedKeyOpensANoteThisMacCouldNotOpenAndItsOwnKeyStillWorks() async throws {
        let other = Age.Identity.generate()
        try Age.encrypt(Data("# Theirs\n\nFrom the other Mac.\n".utf8), to: XCTUnwrap(other.recipient)).write(to: root.appendingPathComponent("Theirs.md.age"))
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Theirs.md.age").path], rescan: false))
        await model.open(NoteID(relativePath: "Theirs.md.age"))
        XCTAssertEqual(model.openNote, alpha, "this Mac's key does not open it yet")
        let file = root.appendingPathComponent("key.txt")
        try Data("# created: 2026-11-01T10:00:00Z\n# public key: \(try XCTUnwrap(other.recipient).encoded)\n\(other.encoded)\n".utf8).write(to: file)
        editor.sent = []
        await model.importEncryptionKey(from: file)
        XCTAssertEqual(notices, ["Imported 1 key. Notes encrypted for it open on this Mac now."])
        await model.open(NoteID(relativePath: "Theirs.md.age"))
        XCTAssertEqual(opens.last?.text, "# Theirs\n\nFrom the other Mac.\n")
        await model.open(plan)
        XCTAssertEqual(opens.last?.text, "# Plan\n\nThe harbour wall.\n")
        let kept = try await keys.identities().map(\.encoded)
        XCTAssertEqual(kept, [mine.encoded, other.encoded], "this Mac's own key stays first, so new notes are still encrypted for it")
    }

    func testAMacWithNoKeyTakesTheImportedOneAsItsOwn() async throws {
        let empty = MemoryEncryptionKeys()
        model.encryptionKeys = empty
        let file = root.appendingPathComponent("key.txt")
        try Data("\(mine.encoded)\n".utf8).write(to: file)
        await model.importEncryptionKey(from: file)
        await model.open(alpha)
        await model.encryptOpenNote()
        let sealed = try Data(contentsOf: root.appendingPathComponent("A.md.age"))
        XCTAssertEqual(String(decoding: try Age.decrypt(sealed, with: [mine]), as: UTF8.self), "alpha\n", "a new note is encrypted for the imported key, so the other Mac opens it")
        let kept = try await empty.identities().map(\.encoded)
        XCTAssertEqual(kept, [mine.encoded], "no second key was made")
    }

    func testImportingAKeyAlreadyHereOrAFileWithNoKeyChangesNothing() async throws {
        let file = root.appendingPathComponent("key.txt")
        try Data("\(mine.encoded)\n".utf8).write(to: file)
        await model.importEncryptionKey(from: file)
        try Data("# just a comment\nnot a key\n".utf8).write(to: file)
        await model.importEncryptionKey(from: file)
        XCTAssertEqual(notices, ["This Mac already has that key.", "That file holds no age key, such as a line that starts AGE-SECRET-KEY-1."])
        let kept = try await keys.identities().map(\.encoded)
        XCTAssertEqual(kept, [mine.encoded])
    }

    func testLockEncryptedNotesClosesAnEncryptedNoteAndAsksAgainNextTime() async throws {
        await model.open(plan)
        XCTAssertEqual(keys.asks, 1)
        editor.flushReply = FlushResult(id: plan, epoch: model.epoch, version: 1, text: "# Plan\n\nTyped before the lock.\n")
        editor.sent = []
        await model.lockEncryptedNotes()
        XCTAssertNil(model.openNote)
        XCTAssertTrue(editor.sent.contains(.closeDocument(CloseDocument(id: plan))))
        XCTAssertEqual(String(decoding: try Age.decrypt(Data(contentsOf: root.appendingPathComponent("Plan.md.age")), with: [mine]), as: UTF8.self), "# Plan\n\nTyped before the lock.\n", "what was typed is saved before the lock")
        await model.open(plan)
        XCTAssertEqual(keys.asks, 2, "the key is asked for again")
        XCTAssertEqual(model.openNote, plan)
    }

    func testLockLeavesAPlainNoteOpen() async throws {
        await model.open(plan)
        await model.open(alpha)
        editor.sent = []
        await model.lockEncryptedNotes()
        XCTAssertEqual(model.openNote, alpha)
        XCTAssertFalse(editor.sent.contains { if case .closeDocument = $0 { true } else { false } })
        let snapshot = model.readSnapshot(ReadSnapshot(id: plan, name: "2026-11-22 08.00.00.md"))
        XCTAssertNotNil(snapshot.problem, "a locked key reads no snapshot either")
    }

    func testTheMenusHoldTheKeyCommands() throws {
        let note = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "Note" }?.submenu)
        XCTAssertEqual(note.items.first { $0.action == #selector(AppDelegate.exportEncryptionKey(_:)) }?.title, "Export Encryption Key…")
        XCTAssertEqual(note.items.first { $0.action == #selector(AppDelegate.importEncryptionKey(_:)) }?.title, "Import Encryption Key…")
        XCTAssertEqual(note.items.first { $0.action == #selector(AppDelegate.lockEncryptedNotes(_:)) }?.title, "Lock Encrypted Notes")
    }
}
