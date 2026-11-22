import XCTest
@testable import Margin

/// M42.4: a folder that holds a `.encrypted` file keeps its notes encrypted. Encrypt Folder writes
/// the file and seals each note in it and below it, a note made in it is sealed from its first byte,
/// and a plain note that turns up in it is sealed when it arrives with the key unlocked, or when it opens.
@MainActor
final class EncryptedFoldersTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private var identity: Age.Identity!
    private var keys: MemoryEncryptionKeys!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("EncryptedFoldersTests-\(UUID().uuidString)")
        for (path, text) in ["A.md": "alpha\n", "Work/Plan.md": "# Plan\n\nThe harbour wall.\n", "Work/Deep/Notes.md": "# Notes\n\nLamps at dusk.\n", "Home/List.md": "# List\n\nBread.\n"] {
            let url = root.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(text.utf8).write(to: url)
            try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: path == "A.md" ? 2_000 : 1_000)], ofItemAtPath: url.path)
        }
        identity = Age.Identity.generate()
        editor = FakeEditor()
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "EncryptedFoldersTests-\(UUID().uuidString)"))
        model = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.trashItem = NoteStoreTests.trash(into: root.appendingPathExtension("trash"))
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        keys = MemoryEncryptionKeys(identity)
        model.encryptionKeys = keys
        try await model.choose(root, remember: false)
        XCTAssertEqual(model.openNote, NoteID(relativePath: "A.md"))
        await model.stopWatching()
        editor.sent = []
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
        try? FileManager.default.removeItem(at: root.appendingPathExtension("trash"))
    }

    private func exists(_ path: String) -> Bool {
        FileManager.default.fileExists(atPath: root.appendingPathComponent(path).path)
    }

    private func opened(_ path: String) throws -> String {
        String(decoding: try Age.decrypt(Data(contentsOf: root.appendingPathComponent(path)), with: [identity]), as: UTF8.self)
    }

    private var notices: [String] { editor.sent.compactMap { if case .notice(let notice) = $0 { notice.text } else { nil } } }

    private var listed: [String] { model.notes.map(\.id.relativePath).sorted() }

    func testEncryptFolderMarksItAndSealsEachNoteInItAndBelowIt() async throws {
        await model.encryptFolder("Work")
        XCTAssertTrue(exists("Work/.encrypted"))
        XCTAssertEqual(try opened("Work/Plan.md.age"), "# Plan\n\nThe harbour wall.\n")
        XCTAssertEqual(try opened("Work/Deep/Notes.md.age"), "# Notes\n\nLamps at dusk.\n")
        XCTAssertFalse(exists("Work/Plan.md"))
        XCTAssertFalse(exists("Work/Deep/Notes.md"))
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Home/List.md"), encoding: .utf8), "# List\n\nBread.\n", "a folder beside it stays as it was")
        XCTAssertEqual(listed, ["A.md", "Home/List.md", "Work/Deep/Notes.md.age", "Work/Plan.md.age"])
        XCTAssertEqual(notices, ["Encrypted 2 notes in Work."])
        let found = await model.index.search("harbour")
        XCTAssertEqual(found.map(\.id.relativePath), [])
    }

    func testEncryptFolderSealsTheOpenNoteWithWhatThePageHeld() async throws {
        await model.open(NoteID(relativePath: "Work/Plan.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "Work/Plan.md"), epoch: model.epoch, version: 1, text: "# Plan\n\nTyped here.\n")
        await model.encryptFolder("Work")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Work/Plan.md.age"))
        XCTAssertEqual(try opened("Work/Plan.md.age"), "# Plan\n\nTyped here.\n")
        XCTAssertTrue(editor.sent.contains(.noteMoved(NoteMoved(from: NoteID(relativePath: "Work/Plan.md"), to: NoteID(relativePath: "Work/Plan.md.age")))))
    }

    func testALockedKeyLeavesTheFolderAsItWas() async throws {
        keys.refuse(true)
        await model.encryptFolder("Work")
        XCTAssertFalse(exists("Work/.encrypted"))
        XCTAssertTrue(exists("Work/Plan.md"))
        XCTAssertFalse(exists("Work/Plan.md.age"))
        XCTAssertEqual(notices, ["Margin did not encrypt Work, since its key stayed locked."])
    }

    func testANoteMadeInAnEncryptedFolderIsSealedFromItsFirstByte() async throws {
        await model.encryptFolder("Work")
        editor.sent = []
        let made = await model.create(title: "Fresh", in: "Work")
        XCTAssertEqual(made, NoteID(relativePath: "Work/Fresh.md.age"))
        XCTAssertFalse(exists("Work/Fresh.md"))
        XCTAssertEqual(try opened("Work/Fresh.md.age"), "")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Work/Fresh.md.age"))
        let saved = await model.save(Save(id: NoteID(relativePath: "Work/Fresh.md.age"), epoch: model.epoch, version: 1, text: "Fresh words.\n"))
        XCTAssertEqual(saved, SaveResult(outcome: .written))
        XCTAssertEqual(try opened("Work/Fresh.md.age"), "Fresh words.\n")
        await model.setScope("Work")
        let chat = await model.saveChat(Chat(id: UUID(), title: "Asked", updated: .distantPast, turns: [ChatTurn(role: .user, text: "How deep?"), ChatTurn(role: .assistant, text: "Four metres.")]))
        XCTAssertEqual(chat, ChatSaved(title: "Asked"))
        XCTAssertEqual(try opened("Work/Asked.md.age"), "# Asked\n\n**You:**\n\nHow deep?\n\n**Margin:**\n\nFour metres.\n", "Save Chat as Note seals it too")
        XCTAssertFalse(exists("Work/Asked.md"))
    }

    func testTheStoreMakesNoPlainNoteInAnEncryptedFolder() async throws {
        await model.encryptFolder("Work")
        let store = try XCTUnwrap(model.store)
        do {
            _ = try await store.create(title: "Leak", in: "Work/Deep", text: "the harbour wall in the clear\n")
            XCTFail("the store made a plain note in an encrypted folder")
        } catch {
            XCTAssertEqual(error.localizedDescription, "Work/Deep keeps its notes encrypted, so Margin made no plain note there.")
        }
        XCTAssertFalse(exists("Work/Deep/Leak.md"))
    }

    func testDecryptNoteLeavesANoteInAnEncryptedFolderEncrypted() async throws {
        await model.encryptFolder("Work")
        await model.open(NoteID(relativePath: "Work/Plan.md.age"))
        editor.sent = []
        await model.decryptOpenNote()
        XCTAssertTrue(exists("Work/Plan.md.age"))
        XCTAssertFalse(exists("Work/Plan.md"))
        XCTAssertEqual(notices, ["Margin could not decrypt \"Plan\". Work keeps its notes encrypted, so Margin made no plain note there."])
    }

    func testANoteMovedInWhileTheKeyIsUnlockedIsSealedOnArrival() async throws {
        await model.encryptFolder("Work")
        try FileManager.default.moveItem(at: root.appendingPathComponent("Home/List.md"), to: root.appendingPathComponent("Work/List.md"))
        await model.apply(FolderEvents(paths: ["Home/List.md", "Work/List.md"].map { root.appendingPathComponent($0).path }, rescan: false))
        XCTAssertFalse(exists("Work/List.md"))
        XCTAssertEqual(try opened("Work/List.md.age"), "# List\n\nBread.\n")
        XCTAssertEqual(listed, ["A.md", "Work/Deep/Notes.md.age", "Work/List.md.age", "Work/Plan.md.age"])
    }

    func testAPlainNoteInAnEncryptedFolderIsSealedWhenItOpensWhileTheKeyWasLocked() async throws {
        try Data().write(to: root.appendingPathComponent("Work/.encrypted"))
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Work/.encrypted").path, root.appendingPathComponent("Work/Plan.md").path], rescan: false))
        XCTAssertTrue(exists("Work/Plan.md"), "no key was unlocked, so nothing asked for it")
        XCTAssertEqual(keys.asks, 0)
        await model.open(NoteID(relativePath: "Work/Plan.md"))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Work/Plan.md.age"))
        XCTAssertFalse(exists("Work/Plan.md"))
        let shown = editor.sent.compactMap { if case .openDocument(let open) = $0 { open } else { nil } }.last
        XCTAssertEqual(shown?.id, NoteID(relativePath: "Work/Plan.md.age"))
        XCTAssertEqual(shown?.text, "# Plan\n\nThe harbour wall.\n")
    }

    func testAPlainNoteAndAnEncryptedOneNeverShareATitle() async throws {
        try Data(try Age.encrypt(Data("x\n".utf8), to: XCTUnwrap(identity.recipient))).write(to: root.appendingPathComponent("Vault.md.age"))
        let store = try XCTUnwrap(model.store)
        let made = try await store.create(title: "Vault")
        XCTAssertEqual(made, NoteID(relativePath: "Vault 2.md"))
    }

    func testAIAcrossNotesWritesNoNewNoteInAnEncryptedFolder() async throws {
        await model.encryptFolder("Work")
        let result = await model.applyAcross([AcrossEdit(id: NoteID(relativePath: "Work/Summary.md"), digest: "", text: "A summary.\n")])
        XCTAssertEqual(result.applied, [])
        XCTAssertEqual(result.held.map(\.reason), ["Work keeps its notes encrypted, so AI writes no note there."])
        XCTAssertFalse(exists("Work/Summary.md"))
    }

    /// A key store as slow as Touch ID, whose `make` writes over whatever it held, as the Keychain
    /// store's update did before M42.F1.
    private final class SlowKeys: EncryptionKeyStore, @unchecked Sendable {
        private let lock = NSLock()
        private var kept: [Age.Identity] = []
        private var made = 0
        var makes: Int { lock.withLock { made } }
        var keys: [Age.Identity] { lock.withLock { kept } }

        func identities() async throws -> [Age.Identity] {
            try await Task.sleep(for: .milliseconds(30))
            return lock.withLock { kept }
        }

        func make() async throws -> Age.Identity {
            try await Task.sleep(for: .milliseconds(30))
            return lock.withLock {
                made += 1
                let key = Age.Identity.generate()
                kept = [key]
                return key
            }
        }

        func add(_ added: [Age.Identity]) async throws {}
    }

    /// M42-P1-1: two first encryptions at once each made a key, and the second replaced the first, so
    /// the note sealed for the first could never open again.
    func testTwoFirstEncryptionsAtOnceShareOneKey() async throws {
        let slow = SlowKeys()
        model.encryptionKeys = slow
        try Data().write(to: root.appendingPathComponent("Work/.encrypted"))
        let model: AppModel = self.model
        async let one = model.create(title: "One", in: "Work")
        async let two = model.create(title: "Two", in: "Work")
        let made = await [one, two]
        XCTAssertEqual(made, [NoteID(relativePath: "Work/One.md.age"), NoteID(relativePath: "Work/Two.md.age")])
        XCTAssertEqual(slow.makes, 1)
        for path in ["Work/One.md.age", "Work/Two.md.age"] {
            let file = try Data(contentsOf: root.appendingPathComponent(path))
            XCTAssertNoThrow(try Age.decrypt(file, with: slow.keys), "\(path) opens with the key the store kept")
        }
    }

    @MainActor private final class Late {
        var task: Task<SaveResult, Never>?
    }

    // MARK: M42.F2

    /// M42-P2-4: an edit from another app that lands while Encrypt Note writes the age file is not
    /// erased with the old file.
    func testAnOutsideEditLandingMidSealIsKept() async throws {
        await model.open(NoteID(relativePath: "Home/List.md"))
        editor.sent = []
        model.whileDelivering = { step in
            guard step == .sealed else { return }
            self.model.whileDelivering = nil
            try? Data("# List\n\nBread and milk, from the other Mac.\n".utf8).write(to: self.root.appendingPathComponent("Home/List.md"))
        }
        await model.encryptOpenNote()
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Home/List.md"), encoding: .utf8), "# List\n\nBread and milk, from the other Mac.\n")
        XCTAssertFalse(exists("Home/List.md.age"), "the age file of the older text is taken away again")
        XCTAssertEqual(notices, ["\"List\" changed on disk meanwhile, so Margin left it as it is."])
    }

    /// M42-P2-4 for Decrypt Note: an edit to the age file that lands meanwhile is not erased.
    func testAnOutsideEditToTheAgeFileLandingMidDecryptIsKept() async throws {
        await model.encryptFolder("Work")
        try FileManager.default.removeItem(at: root.appendingPathComponent("Work/.encrypted"))
        await model.open(NoteID(relativePath: "Work/Plan.md.age"))
        editor.sent = []
        let newer = try Age.encrypt(Data("# Plan\n\nRebuilt on the other Mac.\n".utf8), to: XCTUnwrap(identity.recipient))
        model.whileDelivering = { step in
            guard step == .sealed else { return }
            self.model.whileDelivering = nil
            try? newer.write(to: self.root.appendingPathComponent("Work/Plan.md.age"))
        }
        await model.decryptOpenNote()
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Work/Plan.md.age")), newer)
        XCTAssertFalse(exists("Work/Plan.md"))
        XCTAssertEqual(notices, ["\"Plan\" changed on disk meanwhile, so Margin left it as it is."])
    }

    /// M42-P2-5: the page counts a stale save as saved, so a save that arrives mid-seal for the old
    /// name has to land in the new file.
    func testASaveArrivingMidSealLandsInTheAgeFile() async throws {
        await model.open(NoteID(relativePath: "Home/List.md"))
        let epoch = model.epoch
        let late = Late()
        model.whileDelivering = { step in
            guard step == .sealed else { return }
            self.model.whileDelivering = nil
            late.task = Task { await self.model.save(Save(id: NoteID(relativePath: "Home/List.md"), epoch: epoch, version: 1, text: "# List\n\nTyped mid seal.\n")) }
        }
        await model.encryptOpenNote()
        let saved = await late.task?.value
        XCTAssertEqual(saved, SaveResult(outcome: .written))
        XCTAssertEqual(try opened("Home/List.md.age"), "# List\n\nTyped mid seal.\n")
        XCTAssertFalse(exists("Home/List.md"))
    }

    /// M42-P2-3: a note still being written into an encrypted folder is left until its file has been
    /// still for `arrivalSettle` seconds, then sealed whole.
    func testANoteStillBeingWrittenIsSealedOnlyOnceItSettles() async throws {
        await model.encryptFolder("Work")
        model.arrivalSettle = 0.3
        let file = root.appendingPathComponent("Work/Copy.md")
        try Data("# Copy\n\nThe first half".utf8).write(to: file)
        await model.apply(FolderEvents(paths: [file.path], rescan: false))
        XCTAssertTrue(exists("Work/Copy.md"), "a file written just now is left alone")
        try Data("# Copy\n\nThe first half and the second.\n".utf8).write(to: file)
        await model.apply(FolderEvents(paths: [file.path], rescan: false))
        XCTAssertTrue(exists("Work/Copy.md"))
        try await Task.sleep(for: .milliseconds(1500))
        XCTAssertFalse(exists("Work/Copy.md"), "sealed once it settled, without another event")
        XCTAssertEqual(try opened("Work/Copy.md.age"), "# Copy\n\nThe first half and the second.\n")
    }

    // MARK: M42.F3

    /// M42-P2-1: Decrypt Note gives back a `.md` file, so a base or a `.markdown` file sealed into
    /// `.md.age` would not come back as itself. Only `.md` notes are encrypted.
    func testOnlyMarkdownNotesInAnMdFileAreEncrypted() async throws {
        for (path, text) in ["Work/Tasks.base": "views:\n  - type: table\n", "Work/Old.markdown": "# Old\n\nKept as it is.\n"] {
            try Data(text.utf8).write(to: root.appendingPathComponent(path))
            try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 1_000)], ofItemAtPath: root.appendingPathComponent(path).path)
        }
        await model.apply(FolderEvents(paths: ["Work/Tasks.base", "Work/Old.markdown"].map { root.appendingPathComponent($0).path }, rescan: false))
        await model.encryptFolder("Work")
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Work/Tasks.base"), encoding: .utf8), "views:\n  - type: table\n")
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Work/Old.markdown"), encoding: .utf8), "# Old\n\nKept as it is.\n")
        XCTAssertFalse(exists("Work/Tasks.md.age"))
        XCTAssertFalse(exists("Work/Old.md.age"))
        XCTAssertEqual(notices, ["Encrypted 2 notes in Work. Margin left Old.markdown and Tasks.base as they are, since it encrypts .md notes only."])
        await model.open(NoteID(relativePath: "Work/Old.markdown"))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Work/Old.markdown"), "a file that does not encrypt opens as it is")
        editor.sent = []
        await model.encryptOpenNote()
        XCTAssertFalse(exists("Work/Old.md.age"))
        XCTAssertEqual(notices, ["Margin encrypts .md notes only, so it left \"Old\" as it is."])
    }

    /// M42-P2-2: a plain note in an encrypted folder whose `.md.age` name is taken, as after a sync
    /// conflict, opens as it is, rather than never opening at all.
    func testAPlainNoteThatCannotBeSealedOpensAsItIsAndSaysWhy() async throws {
        await model.encryptFolder("Work")
        try Data("# Plan\n\nA copy from the other Mac.\n".utf8).write(to: root.appendingPathComponent("Work/Plan.md"))
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 1_000)], ofItemAtPath: root.appendingPathComponent("Work/Plan.md").path)
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Work/Plan.md").path], rescan: false))
        editor.sent = []
        await model.open(NoteID(relativePath: "Work/Plan.md"))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Work/Plan.md"))
        let shown = editor.sent.compactMap { if case .openDocument(let open) = $0 { open } else { nil } }.last
        XCTAssertEqual(shown?.text, "# Plan\n\nA copy from the other Mac.\n")
        XCTAssertEqual(notices, ["\"Plan\" stays plain, since a note named Plan.md.age is already here. Rename one of them to encrypt this one."])
        XCTAssertTrue(exists("Work/Plan.md.age"), "the encrypted note is left alone")
    }

    func testTheNoteMenuEncryptsAFolder() throws {
        let note = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "Note" }?.submenu)
        XCTAssertEqual(note.items.first { $0.action == #selector(AppDelegate.encryptFolder(_:)) }?.title, "Encrypt Folder…")
    }
}
