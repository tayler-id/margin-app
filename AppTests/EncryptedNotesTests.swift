import AppKit
import XCTest
@testable import Margin

/// M42.31: Encrypt Note and Decrypt Note, the key behind a stand-in for the Keychain, and an
/// encrypted note opened, saved and reloaded through it, kept out of AI and Chat.
@MainActor
final class EncryptedNotesTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private var identity: Age.Identity!
    private var keys: MemoryEncryptionKeys!
    private let plan = NoteID(relativePath: "Plan.md.age")
    private let alpha = NoteID(relativePath: "A.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("EncryptedNotesTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        identity = Age.Identity.generate()
        try sealed("# Plan\n\nThe harbour wall.\n").write(to: root.appendingPathComponent("Plan.md.age"))
        try Data("alpha\n".utf8).write(to: root.appendingPathComponent("A.md"))
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 1_000)], ofItemAtPath: root.appendingPathComponent("Plan.md.age").path)
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 2_000)], ofItemAtPath: root.appendingPathComponent("A.md").path)
        editor = FakeEditor()
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "EncryptedNotesTests-\(UUID().uuidString)"))
        model = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.trashItem = NoteStoreTests.trash(into: root.appendingPathExtension("trash"))
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        keys = MemoryEncryptionKeys(identity)
        model.encryptionKeys = keys
        try await model.choose(root, remember: false)
        XCTAssertEqual(model.openNote, alpha, "the newest note, the plain one, opens first")
        await model.stopWatching()
        editor.sent = []
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
        try? FileManager.default.removeItem(at: root.appendingPathExtension("trash"))
    }

    private func sealed(_ text: String, to other: Age.Identity? = nil) throws -> Data {
        try Age.encrypt(Data(text.utf8), to: XCTUnwrap((other ?? identity).recipient))
    }

    private func opened(_ text: String, with other: Age.Identity? = nil) throws -> String {
        let file = try Data(contentsOf: root.appendingPathComponent(text))
        return String(decoding: try Age.decrypt(file, with: [other ?? identity]), as: UTF8.self)
    }

    private var pageMessages: [NativeToWeb] { editor.sent.filter { if case .notesChanged = $0 { false } else { true } } }

    private var opens: [OpenDocument] { editor.sent.compactMap { if case .openDocument(let open) = $0 { open } else { nil } } }

    private var notices: [String] { editor.sent.compactMap { if case .notice(let notice) = $0 { notice.text } else { nil } } }

    private func exists(_ name: String) -> Bool {
        FileManager.default.fileExists(atPath: root.appendingPathComponent(name).path)
    }

    func testAnEncryptedNoteOpensThroughTheKeyWhichIsAskedForOnceASession() async throws {
        await model.open(plan)
        XCTAssertEqual(model.openNote, plan)
        XCTAssertEqual(opens.map(\.text), ["# Plan\n\nThe harbour wall.\n"])
        await model.open(alpha)
        await model.open(plan)
        XCTAssertEqual(opens.map(\.text), ["# Plan\n\nThe harbour wall.\n", "alpha\n", "# Plan\n\nThe harbour wall.\n"])
        XCTAssertEqual(keys.asks, 1, "the key stays unlocked once it opened a note")
    }

    func testALockedKeyAMissingKeyAndAnotherMacsKeyEachLeaveTheNoteClosedAndSayWhy() async throws {
        keys.refuse(true)
        await model.open(plan)
        XCTAssertEqual(model.openNote, alpha)
        XCTAssertEqual(notices, ["Margin did not open \"Plan\", since its key stayed locked."])

        editor.sent = []
        keys.refuse(false)
        model.encryptionKeys = MemoryEncryptionKeys()
        await model.open(plan)
        XCTAssertEqual(model.openNote, alpha)
        XCTAssertEqual(notices, ["This Mac has no key for encrypted notes. Import one with Import Encryption Key…"])

        editor.sent = []
        model.encryptionKeys = MemoryEncryptionKeys(Age.Identity.generate())
        await model.open(plan)
        XCTAssertEqual(model.openNote, alpha)
        XCTAssertEqual(notices, ["This Mac's key does not open \"Plan\"."])
        XCTAssertEqual(opens, [], "no note reached the page")
    }

    func testASaveOfAnEncryptedNoteWritesAnAgeFileAndTheSameTextWritesNothing() async throws {
        await model.open(plan)
        let saved = await model.save(Save(id: plan, epoch: model.epoch, version: 1, text: "# Plan\n\nThe harbour wall, rebuilt.\n"))
        XCTAssertEqual(saved, SaveResult(outcome: .written))
        let disk = try String(contentsOf: root.appendingPathComponent("Plan.md.age"), encoding: .utf8)
        XCTAssertTrue(disk.hasPrefix("-----BEGIN AGE ENCRYPTED FILE-----\n"), disk)
        XCTAssertFalse(disk.contains("harbour"))
        XCTAssertEqual(try opened("Plan.md.age"), "# Plan\n\nThe harbour wall, rebuilt.\n")
        let again = await model.save(Save(id: plan, epoch: model.epoch, version: 3, text: "# Plan\n\nThe harbour wall, rebuilt.\n"))
        XCTAssertEqual(again, SaveResult(outcome: .unchanged))
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Plan.md.age"), encoding: .utf8), disk, "an unchanged save leaves the file's bytes alone")
        let late = await model.save(Save(id: plan, epoch: model.epoch, version: 2, text: "# Plan\n\nOlder.\n"))
        XCTAssertEqual(late, SaveResult(outcome: .stale), "the unchanged save still moved the version, so an older one cannot land")
    }

    func testTheStoreNeverWritesPlainTextIntoAnEncryptedNote() async throws {
        let store = try XCTUnwrap(model.store)
        _ = try await store.readEncrypted(plan)
        let before = try Data(contentsOf: root.appendingPathComponent("Plan.md.age"))
        do {
            _ = try await store.write(plan, text: "the harbour wall in the clear\n", version: 1)
            XCTFail("the store wrote plain text into an encrypted note")
        } catch {
            XCTAssertEqual(error.localizedDescription, "This note is encrypted.")
        }
        do {
            _ = try await store.write(plan, text: "the harbour wall in the clear\n", ifStill: TextCodec.digest(before))
            XCTFail("a base cell's write reached an encrypted note")
        } catch {
            XCTAssertEqual(error.localizedDescription, "This note is encrypted.")
        }
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Plan.md.age")), before)
    }

    func testAnOutsideChangeReachesThePageDecryptedAndOneThisKeyCannotOpenIsRefused() async throws {
        await model.open(plan)
        editor.sent = []
        try sealed("# Plan\n\nFrom the other Mac.\n").write(to: root.appendingPathComponent("Plan.md.age"))
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Plan.md.age").path], rescan: false))
        XCTAssertEqual(pageMessages, [.applyExternalText(ApplyExternalText(id: plan, text: "# Plan\n\nFrom the other Mac.\n"))])
        let same = await model.save(Save(id: plan, epoch: model.epoch, version: 1, text: "# Plan\n\nFrom the other Mac.\n"))
        XCTAssertEqual(same, SaveResult(outcome: .unchanged), "the outside text is the note's base now")

        editor.sent = []
        try sealed("# Plan\n\nFor someone else.\n", to: Age.Identity.generate()).write(to: root.appendingPathComponent("Plan.md.age"))
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Plan.md.age").path], rescan: false))
        XCTAssertEqual(pageMessages, [.notice(Notice(text: "\"Plan\" changed on disk, and this Mac's key does not open the new version."))])
    }

    func testAnOutsideChangeOverUnsavedTextKeepsTheDiskVersionAsAnEncryptedCopy() async throws {
        await model.open(plan)
        let time = try XCTUnwrap(Calendar.current.date(from: DateComponents(year: 2026, month: 11, day: 22, hour: 9, minute: 5)))
        model.now = { time }
        editor.applies = false
        editor.flushReply = FlushResult(id: plan, epoch: model.epoch, version: 1, text: "# Plan\n\nTyped here.\n")
        let outside = try sealed("# Plan\n\nFrom the other Mac.\n")
        try outside.write(to: root.appendingPathComponent("Plan.md.age"))
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Plan.md.age").path], rescan: false))
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Plan (conflict 2026-11-22 0905).md.age")), outside, "the copy is the age file as it was, and lists as an encrypted note")
        XCTAssertEqual(try opened("Plan.md.age"), "# Plan\n\nTyped here.\n")
    }

    func testEncryptNoteWritesTheAgeFileThenTakesAwayThePlainNoteAndItsSnapshots() async throws {
        model.encryptionKeys = MemoryEncryptionKeys()
        let made = try XCTUnwrap(model.encryptionKeys as? MemoryEncryptionKeys)
        let snapshots = SnapshotStore.root(for: root, in: root.appendingPathExtension("snapshots")).appendingPathComponent("A.md", isDirectory: true)
        try FileManager.default.createDirectory(at: snapshots, withIntermediateDirectories: true)
        try Data("alpha, an hour ago\n".utf8).write(to: snapshots.appendingPathComponent("2026-11-22 08.00.00.md"))
        editor.flushReply = FlushResult(id: alpha, epoch: model.epoch, version: 1, text: "alpha typed\n")
        await model.encryptOpenNote()
        XCTAssertFalse(exists("A.md"), "the plain note is gone")
        XCTAssertFalse(FileManager.default.fileExists(atPath: snapshots.path), "its plain snapshots are gone")
        let madeKeys = try await made.identities()
        let key = try XCTUnwrap(madeKeys.first, "the first encrypted note made the key")
        XCTAssertEqual(try opened("A.md.age", with: key), "alpha typed\n")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "A.md.age"))
        XCTAssertEqual(model.notes.map(\.id.relativePath).sorted(), ["A.md.age", "Plan.md.age"])
        let found = await model.index.search("typed")
        XCTAssertEqual(found.map(\.id.relativePath), [], "the words left the search index with the plain file")
        XCTAssertTrue(pageMessages.contains(.noteMoved(NoteMoved(from: alpha, to: NoteID(relativePath: "A.md.age")))))
        let saved = await model.save(Save(id: alpha, epoch: model.epoch, version: 2, text: "alpha typed again\n"))
        XCTAssertEqual(saved, SaveResult(outcome: .written), "a late save under the old name lands in the encrypted note")
        XCTAssertEqual(try opened("A.md.age", with: key), "alpha typed again\n")
        XCTAssertFalse(exists("A.md"))
    }

    func testEncryptNoteLeavesThePlainNoteWhenTheKeyStaysLockedOrTheNameIsTaken() async throws {
        keys.refuse(true)
        await model.encryptOpenNote()
        XCTAssertTrue(exists("A.md"))
        XCTAssertFalse(exists("A.md.age"))
        XCTAssertEqual(notices, ["Margin did not encrypt \"A\", since its key stayed locked."])

        editor.sent = []
        keys.refuse(false)
        try Data("someone's file\n".utf8).write(to: root.appendingPathComponent("A.md.age"))
        await model.encryptOpenNote()
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("A.md.age"), encoding: .utf8), "someone's file\n")
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("A.md"), encoding: .utf8), "alpha\n")
        XCTAssertEqual(notices, ["A note named A.md.age is already here, so Margin left \"A\" as it is."])
    }

    func testDecryptNoteWritesThePlainNoteThenTakesAwayTheAgeFile() async throws {
        await model.open(plan)
        await model.decryptOpenNote()
        XCTAssertFalse(exists("Plan.md.age"))
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Plan.md"), encoding: .utf8), "# Plan\n\nThe harbour wall.\n")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Plan.md"))
        XCTAssertEqual(model.notes.map(\.id.relativePath).sorted(), ["A.md", "Plan.md"])
    }

    /// Found in M42.4: a rename took the store's default extension, so `Plan.md.age` became `Draft.md`,
    /// a plain note, and the next save wrote the words in the clear.
    func testRenamingAnEncryptedNoteKeepsItEncrypted() async throws {
        await model.open(plan)
        let renamed = await model.rename(plan, to: "Draft")
        XCTAssertEqual(renamed?.to, NoteID(relativePath: "Draft.md.age"))
        XCTAssertFalse(exists("Draft.md"))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Draft.md.age"))
        let saved = await model.save(Save(id: NoteID(relativePath: "Draft.md.age"), epoch: model.epoch, version: 1, text: "# Draft\n\nThe harbour wall.\n"))
        XCTAssertEqual(saved, SaveResult(outcome: .written))
        XCTAssertEqual(try opened("Draft.md.age"), "# Draft\n\nThe harbour wall.\n")
        let same = await model.save(Save(id: NoteID(relativePath: "Draft.md.age"), epoch: model.epoch, version: 2, text: "# Draft\n\nThe harbour wall.\n"))
        XCTAssertEqual(same, SaveResult(outcome: .unchanged))
    }

    // MARK: M42.F4

    /// M42-P2-7: the spec says an export writes an encrypted note's words, since the user asked for
    /// them, and Copy as Markdown, Tagged PDF and the PDF's page marks threw "This note is encrypted."
    func testCopyAsMarkdownTaggedPDFAndPageMarksReadAnOpenEncryptedNote() async throws {
        let text = "---\nauthor: Ann Lee\n---\n# Harbour\n\nThe wall.\n"
        try sealed(text).write(to: root.appendingPathComponent("Harbour.md.age"))
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Harbour.md.age").path], rescan: false))
        let harbour = NoteID(relativePath: "Harbour.md.age")
        await model.open(harbour)
        let copied = try await model.markdownSource()
        XCTAssertEqual(copied, text)
        let marks = await model.pageMarks(for: harbour, title: "Harbour")
        XCTAssertEqual(marks.values["author"], "Ann Lee")
        editor.sent = []
        _ = try? await model.noteTaggedPDF(title: "Harbour")
        let asked = editor.sent.compactMap { if case .taggedDocument(let request) = $0 { request.text } else { nil } }
        XCTAssertEqual(asked, [text])
    }

    /// M42-P2-7: a folder export leaves an encrypted note out of its HTML pages and says so, and the
    /// Markdown export copies its age file as it is, so it stays encrypted.
    func testAFolderExportKeepsEncryptedNotesSealedAndSaysSo() async throws {
        let site = root.appendingPathExtension("site")
        let copy = root.appendingPathExtension("copy")
        defer {
            try? FileManager.default.removeItem(at: site)
            try? FileManager.default.removeItem(at: copy)
        }
        // The page echoes each note's text, so a page drawn from an encrypted note would hold its words.
        editor.renderNoteReply = { request in RenderedHTML(title: request.id.relativePath, html: "<p>\(request.text)</p>", text: request.text) }
        let html = try await model.exportFolder(to: site, format: .html)
        XCTAssertEqual(html.notes, 1)
        XCTAssertEqual(html.sealed, 1)
        XCTAssertEqual(FolderExport.words(html), "Exported 1 note and 0 files. Left out 1 encrypted note.")
        let pages = FileManager.default.enumerator(at: site, includingPropertiesForKeys: nil)?.compactMap { $0 as? URL } ?? []
        XCTAssertFalse(pages.isEmpty)
        for page in pages where !page.hasDirectoryPath {
            XCTAssertFalse(String(decoding: try Data(contentsOf: page), as: UTF8.self).contains("harbour wall"), "\(page.lastPathComponent) holds the encrypted note's words")
        }
        _ = try await model.exportFolder(to: copy, format: .markdown)
        XCTAssertEqual(try Data(contentsOf: copy.appendingPathComponent("Plan.md.age")), try Data(contentsOf: root.appendingPathComponent("Plan.md.age")))
    }

    // MARK: M42.F5

    /// M42-P3-5: after Encrypt Note and a save, no file in the notes folder or its snapshots holds the
    /// note's words.
    func testNoFileHoldsAnEncryptedNotesWordsAfterEncryptNoteAndASave() async throws {
        let snapshots = SnapshotStore.root(for: root, in: root.appendingPathExtension("snapshots")).appendingPathComponent("A.md", isDirectory: true)
        try FileManager.default.createDirectory(at: snapshots, withIntermediateDirectories: true)
        try Data("alpha, the lighthouse keeper's log\n".utf8).write(to: snapshots.appendingPathComponent("2026-11-22 08.00.00.md"))
        editor.flushReply = FlushResult(id: alpha, epoch: model.epoch, version: 1, text: "alpha, the lighthouse keeper's log\n")
        await model.encryptOpenNote()
        let saved = await model.save(Save(id: NoteID(relativePath: "A.md.age"), epoch: model.epoch, version: 2, text: "alpha, the lighthouse keeper's log, page two\n"))
        XCTAssertEqual(saved, SaveResult(outcome: .written))
        var read = 0
        for folder in [root!, root.appendingPathExtension("snapshots")] {
            let files = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: nil)?.allObjects.compactMap { $0 as? URL } ?? []
            for file in files where !file.hasDirectoryPath {
                read += 1
                XCTAssertFalse(String(decoding: try Data(contentsOf: file), as: UTF8.self).contains("lighthouse"), "\(file.path) holds the encrypted note's words")
            }
        }
        XCTAssertGreaterThan(read, 1, "the scan read the files")
    }

    /// M42-P3-2: when the open note cannot be saved, a lock keeps it open, as its text has nowhere else
    /// to go, but still forgets the keys, so a Mac that sleeps holds none.
    func testALockWhoseSaveFailsKeepsTheNoteOpenAndStillForgetsTheKeys() async throws {
        await model.open(plan)
        XCTAssertEqual(keys.asks, 1)
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: root.path)
        defer { try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: root.path) }
        editor.flushReply = FlushResult(id: plan, epoch: model.epoch, version: 1, text: "# Plan\n\nTyped as the Mac sleeps.\n")
        editor.sent = []
        await model.lockEncryptedNotes()
        XCTAssertEqual(model.openNote, plan, "its unsaved text stays in the editor")
        XCTAssertFalse(model.encryptedNotesUnlocked)
        XCTAssertEqual(notices, ["Margin could not save \"Plan\", so it kept the note open. Its key is locked, and the next save asks for it."])
    }

    /// M42-P3-1: a snapshot read with the key locked says so, rather than that the key does not open it.
    func testASnapshotReadWithTheKeyLockedSaysToUnlockIt() async throws {
        let folder = SnapshotStore.root(for: root, in: root.appendingPathExtension("snapshots")).appendingPathComponent("Plan.md.age", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try sealed("# Plan\n\nAn hour ago.\n").write(to: folder.appendingPathComponent("2026-11-22 08.00.00.md"))
        XCTAssertEqual(model.readSnapshot(ReadSnapshot(id: plan, name: "2026-11-22 08.00.00.md")), NotePeek(problem: "The key for encrypted notes is locked. Open the note to unlock it, then look again."))
    }

    /// M42-P3-4: a sealed create refused for bytes that are not an age file says so.
    func testASealedCreateOfBytesThatAreNotAnAgeFileSaysSo() async throws {
        let store = try XCTUnwrap(model.store)
        do {
            _ = try await store.createEncrypted(title: "Leak", sealed: Data("the harbour wall in the clear\n".utf8))
            XCTFail("made an encrypted note of plain bytes")
        } catch {
            XCTAssertEqual(error.localizedDescription, "Margin made no encrypted note, since what it was given is not an age file.")
        }
        XCTAssertFalse(exists("Leak.md.age"))
    }

    func testAIAndChatKeepAnEncryptedNoteOut() async throws {
        await model.open(plan)
        let prepared = await model.aiPreparation()
        XCTAssertEqual(prepared, .refused("This note is encrypted, so it stays out of AI."))
        let chat = await model.chatPreparation(note: plan, adds: [])
        XCTAssertEqual(chat, .refused("This note is encrypted, so it stays out of AI."))
        let added = await model.chatAdditions(["Plan.md.age"])
        XCTAssertEqual(added.rows.map(\.problem), ["This note is encrypted, so it stays out of AI."])
        XCTAssertEqual(added.rows.map(\.keptOut), [1])
        XCTAssertEqual(added.notes, [])
    }

    func testASnapshotOfAnEncryptedNoteReadsThroughTheKey() async throws {
        await model.open(plan)
        let folder = SnapshotStore.root(for: root, in: root.appendingPathExtension("snapshots")).appendingPathComponent("Plan.md.age", isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try sealed("# Plan\n\nAn hour ago.\n").write(to: folder.appendingPathComponent("2026-11-22 08.00.00.md"))
        XCTAssertEqual(model.readSnapshot(ReadSnapshot(id: plan, name: "2026-11-22 08.00.00.md")), NotePeek(text: "# Plan\n\nAn hour ago.\n"))
    }

    func testAnEncryptedRowShowsANinePointLockBeforeItsTime() throws {
        let list = NoteListController()
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 280, height: 240), styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = list.scrollView
        let metas = [NoteMeta(id: plan, title: "Plan", folder: "", modified: .distantPast, size: 1), NoteMeta(id: alpha, title: "A", folder: "", modified: .distantPast, size: 1)]
        list.pinned = [plan]
        list.show(metas, query: "")
        list.scrollView.layoutSubtreeIfNeeded()
        let cells = try metas.map { meta in
            let row = try XCTUnwrap(list.tableRow(of: meta.id))
            return try XCTUnwrap(list.tableView.view(atColumn: 0, row: row, makeIfNecessary: true) as? NoteCellView)
        }
        XCTAssertEqual(cells.map(\.lock.isHidden), [false, true])
        XCTAssertEqual(cells[0].lock.image?.accessibilityDescription, "Encrypted")
        XCTAssertEqual(cells[0].lock.symbolConfiguration, NSImage.SymbolConfiguration(pointSize: 9, weight: .regular))
        XCTAssertEqual(cells[0].lock.contentTintColor, .tertiaryLabelColor)
        cells[0].layoutSubtreeIfNeeded()
        XCTAssertLessThan(cells[0].lock.frame.maxX, cells[0].time.frame.minX, "before the time")
        XCTAssertLessThan(cells[0].pin.frame.maxX, cells[0].lock.frame.minX, "the pin sits before the lock")
    }

    func testTheNoteMenuEncryptsAndDecrypts() throws {
        let note = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "Note" }?.submenu)
        XCTAssertEqual(note.items.first { $0.action == #selector(AppDelegate.encryptNote(_:)) }?.title, "Encrypt Note")
        XCTAssertEqual(note.items.first { $0.action == #selector(AppDelegate.decryptNote(_:)) }?.title, "Decrypt Note")
    }
}
