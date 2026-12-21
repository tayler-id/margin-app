import Foundation
import WebKit
import XCTest
@testable import Margin

// M24.395: what earlier reviews found in how Margin keeps notes, attachments and snapshots.

final class NoteSafetyStoreTests: XCTestCase {
    private var root: URL!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteSafetyStoreTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        if let found = FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil) {
            for case let url as URL in found { try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: url.path) }
        }
        try? FileManager.default.removeItem(at: root)
    }

    /// M3-P2-2: a file another app wrote after the name was chosen was replaced by the new, empty note.
    func testCreateNeverReplacesAFileThatAppearsAfterItsNameWasChosen() async throws {
        let store = NoteStore(root: root, named: { url in
            guard url.lastPathComponent == "Groceries.md" else { return }
            try? Data("theirs\n".utf8).write(to: url)
        })
        let id = try await store.create(title: "Groceries")
        XCTAssertEqual(id, NoteID(relativePath: "Groceries 2.md"))
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Groceries.md"), encoding: .utf8), "theirs\n")
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Groceries 2.md")), Data())
    }

    /// M3-P2-2: a pasted image took the same path and replaced an image written there meanwhile.
    func testAnAttachmentNeverReplacesAnImageThatAppearsAfterItsNameWasChosen() async throws {
        let store = NoteStore(root: root, named: { url in
            guard url.lastPathComponent == "2026-11-01 09.05.07.png" else { return }
            try? FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try? Data("theirs".utf8).write(to: url)
        })
        let at = try XCTUnwrap(Calendar.current.date(from: DateComponents(year: 2026, month: 11, day: 1, hour: 9, minute: 5, second: 7)))
        let path = try await store.writeAttachment(Data("mine".utf8), mime: "image/png", at: at)
        XCTAssertEqual(path, "attachments/2026-11-01 09.05.07 2.png")
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("attachments/2026-11-01 09.05.07.png")), Data("theirs".utf8))
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent(path)), Data("mine".utf8))
    }

    /// M3-P2-6: link updates read every note on the store's actor, which also serves saves.
    func testLinkUpdatesReadOnlyTheNotesTheyAreGiven() async throws {
        let notes = ["A.md": "a\n", "One.md": "see [[A]]\n", "Two.md": "and [[A]]\n"]
        for (name, text) in notes { try Data(text.utf8).write(to: root.appendingPathComponent(name)) }
        let store = NoteStore(root: root)
        let meta = { (path: String) in NoteMeta(id: NoteID(relativePath: path), title: (path as NSString).deletingPathExtension, folder: "", modified: Date(timeIntervalSince1970: 0), size: 1, created: nil) }
        let before = ["A.md", "One.md", "Two.md"].map(meta)
        let after = ["Alpha.md", "One.md", "Two.md"].map(meta)
        let updates = await store.linkUpdates(from: NoteID(relativePath: "A.md"), to: NoteID(relativePath: "Alpha.md"), before: before, after: after, among: [NoteID(relativePath: "One.md")])
        XCTAssertEqual(updates.map(\.note), [NoteID(relativePath: "One.md")])
    }

    /// M12-P3-1: a note that starts with its own title showed the title twice, once as the row's
    /// title and again at the start of its preview.
    func testARowsPreviewLeavesOutAFirstLineThatSaysTheTitle() async throws {
        try Data("# Groceries\n\noat milk\n".utf8).write(to: root.appendingPathComponent("Groceries.md"))
        try Data("Ideas\nA pocket notebook\n".utf8).write(to: root.appendingPathComponent("Ideas.md"))
        try Data("# Plan\n\nShip the panel.\n".utf8).write(to: root.appendingPathComponent("Week.md"))
        let store = NoteStore(root: root)
        let groceries = await store.snippet(NoteID(relativePath: "Groceries.md"), query: "")
        let ideas = await store.snippet(NoteID(relativePath: "Ideas.md"), query: "")
        let week = await store.snippet(NoteID(relativePath: "Week.md"), query: "")
        XCTAssertEqual([groceries?.text, ideas?.text, week?.text], ["oat milk", "A pocket notebook", "Plan Ship the panel."])
        XCTAssertEqual(plainPreview("# GROCERIES\n\noat milk\n", limit: 160, title: "Groceries"), "oat milk", "in any case")
        XCTAssertEqual(plainPreview("# Groceries\n", limit: 160, title: "Groceries"), "", "a note that is its title alone shows no preview")
    }

    /// M10-P3-1: one snapshot that could not be deleted stopped the prune, so the 7 day limit
    /// stopped for every file after it, and no emptied folder went.
    func testPruneGoesOnPastASnapshotItCannotDelete() throws {
        let clock = TestClock(Date(timeIntervalSince1970: 1_761_400_000))
        let snapshots = SnapshotStore(root: root.appendingPathComponent("Snapshots"), now: { clock.now() })
        for number in 0..<12 { try snapshots.snapshotIfDue(NoteID(relativePath: "Note \(number).md"), previous: Data("x".utf8)) }
        clock.advance(days: 8)
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: root.appendingPathComponent("Snapshots/Note 5.md").path)
        XCTAssertThrowsError(try snapshots.prune())
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.appendingPathComponent("Snapshots").path), ["Note 5.md"])
    }

    /// M8-P2-5: snapshots from before M8.10, kept under each note's path and named in local time,
    /// were never pruned, since the prune walks one notes folder's own folder.
    func testSnapshotsFromBeforeEachFolderHadItsOwnAreHeldToTheSameSevenDays() throws {
        let base = root.appendingPathComponent("Snapshots")
        let now = Date(timeIntervalSince1970: 1_761_400_000)
        let local = DateFormatter()
        local.locale = Locale(identifier: "en_US_POSIX")
        local.timeZone = .current
        local.dateFormat = "yyyy-MM-dd HH.mm.ss"
        let old = local.string(from: now - 8 * 86_400) + ".md"
        let recent = local.string(from: now - 86_400) + ".md"
        let filed = SnapshotStore.root(for: URL(fileURLWithPath: "/Users/someone/Notes"), in: base)
        for url in [base.appendingPathComponent("Groceries.md/\(old)"), base.appendingPathComponent("Groceries.md/\(recent)"), base.appendingPathComponent("Projects/Plan.md/\(old)"), filed.appendingPathComponent("A.md/\(old)")] {
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data("x".utf8).write(to: url)
        }
        XCTAssertEqual(try SnapshotStore.pruneEarlierLayout(in: base, now: now), 1)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: base.appendingPathComponent("Groceries.md").path), [recent])
        XCTAssertFalse(FileManager.default.fileExists(atPath: base.appendingPathComponent("Projects").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: filed.appendingPathComponent("A.md/\(old)").path), "a notes folder's own snapshots are its own prune's")
    }

    /// M8-P2-2: an attachments folder named like a folder of notes hid those notes from the list
    /// and the search, and nothing said why.
    @MainActor func testAnAttachmentsFolderNamedLikeAFolderOfNotesIsRefused() {
        let model = SettingsModel()
        var told: [AppSettings.FileSetting] = []
        model.onFileChange = { told.append($0) }
        model.holdsNotes = { $0.lowercased() == "projects" }
        model.show(attachmentsFolder: "attachments", extraExtensions: [])
        model.submit(attachmentsFolder: "Projects")
        XCTAssertEqual(model.attachmentsFolder, "attachments")
        XCTAssertEqual(model.attachmentsProblem, "Projects holds notes, which the list would hide. Pick another name.")
        model.submit(attachmentsFolder: "Pictures")
        XCTAssertEqual(model.attachmentsFolder, "Pictures")
        XCTAssertNil(model.attachmentsProblem)
        XCTAssertEqual(told, [.attachmentsFolder("Pictures")])
    }
}

@MainActor
final class NoteSafetyModelTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteSafetyModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Projects"), withIntermediateDirectories: true)
        try Data("alpha\n".utf8).write(to: root.appendingPathComponent("A.md"))
        try Data("beta\n".utf8).write(to: root.appendingPathComponent("B.md"))
        try Data("plan\n".utf8).write(to: root.appendingPathComponent("Projects/Plan.md"))
        try Data("see [[A]]\n".utf8).write(to: root.appendingPathComponent("Links.md"))
        try Data("other\n".utf8).write(to: root.appendingPathComponent("Other.markdown"))
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Pictures"), withIntermediateDirectories: true)
        try Data("png".utf8).write(to: root.appendingPathComponent("Pictures/a.png"))
        for (name, seconds) in [("A.md", 1_000.0), ("B.md", 3_000), ("Projects/Plan.md", 2_000), ("Links.md", 500), ("Other.markdown", 400)] {
            try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: seconds)], ofItemAtPath: root.appendingPathComponent(name).path)
        }
        editor = FakeEditor()
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "NoteSafetyModelTests-\(UUID().uuidString)"))
        model = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.trashItem = NoteStoreTests.trash(into: root.appendingPathExtension("trash"))
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        editor.sent = []
    }

    override func tearDown() async throws {
        model.whileDelivering = nil
        try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: root.path)
        try? FileManager.default.removeItem(at: root)
    }

    private var notices: [String] {
        editor.sent.compactMap { message in
            if case .notice(let notice) = message { notice.text } else { nil }
        }
    }

    private func folder(_ name: String, holding note: String) throws -> URL {
        let url = root.appendingPathExtension(name)
        try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
        try Data("\(note)\n".utf8).write(to: url.appendingPathComponent(note))
        return url
    }

    /// M24.395's run: four test classes opened folders with the model's own snapshot and backup
    /// folders, the user's, so a test wrote snapshots there and ran the prune over them.
    func testAModelATestBuildsKeepsSnapshotsAndBackupsInATemporaryFolder() {
        let fresh = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        let temporary = FileManager.default.temporaryDirectory.standardizedFileURL.path
        XCTAssertTrue(fresh.snapshotsBase.standardizedFileURL.path.hasPrefix(temporary), fresh.snapshotsBase.path)
        XCTAssertTrue(fresh.backupsBase.standardizedFileURL.path.hasPrefix(temporary), fresh.backupsBase.path)
    }

    /// M10-P3-5: a paste of any size was decoded and written.
    func testAPastedImageOver20MBIsRefusedAndNothingIsWritten() async throws {
        let big = Data(count: 20_000_001).base64EncodedString()
        do {
            _ = try await model.pasteImage(PasteImage(mime: "image/png", base64: big))
            XCTFail("a paste past 20 MB was written")
        } catch {
            XCTAssertEqual(error.localizedDescription, "Margin pastes images up to 20 MB.")
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("attachments").path))
        let small = try await model.pasteImage(PasteImage(mime: "image/png", base64: Data(count: 20_000_000).base64EncodedString()))
        XCTAssertTrue(small.relativePath.hasPrefix("attachments/"))
    }

    /// M8-P2-2: what Settings asks before it takes an attachments folder's name.
    func testAFolderHoldsNotesWhenANoteSitsInItInAnyCase() {
        XCTAssertTrue(model.holdsNotes(in: "Projects"))
        XCTAssertTrue(model.holdsNotes(in: "projects"))
        XCTAssertFalse(model.holdsNotes(in: "Pictures"), "a folder of images holds no notes")
        XCTAssertFalse(model.holdsNotes(in: "Proj"))
    }

    /// M10-P3-3: a link to a .markdown note, which Margin always lists, or to a .txt one Settings
    /// adds, went nowhere.
    func testALinkInThePreviewOpensANoteOfAnyKindTheFolderLists() async throws {
        await model.openLink("Other.markdown")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Other.markdown"))
        try Data("plain\n".utf8).write(to: root.appendingPathComponent("Plain.txt"))
        await model.change(.extraExtension("txt", true))
        await model.openLink("Plain.txt")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Plain.txt"))
    }

    /// M22-P3.7: the index offered only notes it had read, so one it had not was never read at all.
    func testTheIndexOffersANoteItHasNotReadYetAsOneThatMayHoldTheWords() async throws {
        // A folder delivery that arrived after the remove read Plan.md again, so the test failed on a busy Mac (M24.F43).
        await model.stopWatching()
        await model.index.remove(NoteID(relativePath: "Projects/Plan.md"))
        let held = await model.index.notes(holding: ["beta"], among: model.notes.map(\.id))
        XCTAssertEqual(held, [NoteID(relativePath: "B.md"), NoteID(relativePath: "Projects/Plan.md")])
        let indexedOnly = await model.index.notes(holding: ["beta"])
        XCTAssertEqual(indexedOnly, [NoteID(relativePath: "B.md")])
    }

    /// M3-P2-6: a rename read every note to count its links. It reads the notes that hold the title,
    /// and a note the index has not read yet is still among them.
    func testARenameCountsTheLinksOfANoteTheIndexHasNotReadYet() async throws {
        await model.index.remove(NoteID(relativePath: "Links.md"))
        let result = await model.rename(NoteID(relativePath: "A.md"), to: "Alpha")
        let renamed = try XCTUnwrap(result)
        XCTAssertEqual([renamed.links, renamed.notes], [1, 1])
    }

    /// M12-P2-4: a search of spaces alone went to the index and showed every note in its order,
    /// without the pinned and date sections an empty search gives.
    func testASearchOfSpacesAloneListsTheNotesAsAnEmptySearchDoes() async throws {
        await model.search("")
        let all = model.results.map(\.id)
        await model.search("   ")
        XCTAssertEqual(model.results.map(\.id), all)
        let shown = model.results
        let now = Date(timeIntervalSince1970: 10_000)
        XCTAssertEqual(listSnapshot(shown, query: "   ", pinned: [], now: now, calendar: .current), listSnapshot(shown, query: "", pinned: [], now: now, calendar: .current))
    }

    /// M10-P2-2: text typed into a note between the last flush and the page taking the next note
    /// was in the page alone, and the next note replaced it.
    func testTextTypedAfterTheLastFlushIsWrittenToTheNoteItWasTypedIn() async throws {
        let b = NoteID(relativePath: "B.md")
        XCTAssertEqual(model.openNote, b)
        editor.openReply = FlushResult(id: b, epoch: model.epoch, version: 9, text: "beta typed late\n")
        await model.open(NoteID(relativePath: "A.md"))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "A.md"))
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("B.md"), encoding: .utf8), "beta typed late\n")
    }

    /// M10-P2-3: a close the page did not answer read as nothing to save, and the folder changed
    /// under text the page still held.
    func testAFolderSwitchWhoseCloseGetsNoAnswerKeepsTheFolder() async throws {
        let other = try folder("other", holding: "C.md")
        editor.hangOnClose = true
        do {
            try await model.choose(other, remember: false)
            XCTFail("the folder changed under a close that got no answer")
        } catch {
            XCTAssertEqual(error.localizedDescription, "The open note's changes could not be saved, so Margin kept the current folder.")
        }
        XCTAssertEqual(model.folder, root)
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"))
    }

    /// M10-P2-1: a folder chosen while another was being scanned got the other's list and note.
    func testAFolderChosenWhileAnotherIsBeingScannedKeepsItsOwnListAndNote() async throws {
        let first = try folder("first", holding: "F.md")
        let second = try folder("second", holding: "S.md")
        var once = true
        model.whileDelivering = { [weak model] step in
            guard step == .folderScanned, once, let model else { return }
            once = false
            try? await model.choose(second, remember: false)
        }
        try await model.choose(first, remember: false)
        XCTAssertEqual(model.folder, second)
        XCTAssertEqual(model.notes.map(\.id.relativePath), ["S.md"])
        XCTAssertEqual(model.openNote, NoteID(relativePath: "S.md"))
    }

    /// M3-P2-4: a note that changed before its links could be updated kept the old name, and
    /// nothing said so, though the question had counted its links.
    func testANoteThatChangedBeforeItsLinksCouldBeUpdatedIsToldOf() async throws {
        let result = await model.rename(NoteID(relativePath: "A.md"), to: "Alpha")
        let renamed = try XCTUnwrap(result)
        XCTAssertEqual([renamed.links, renamed.notes], [1, 1])
        let links = root.appendingPathComponent("Links.md")
        model.whileDelivering = { step in
            guard step == .linksRead else { return }
            try? Data("see [[A]] again\n".utf8).write(to: links)
        }
        await model.updateLinks(renamed)
        XCTAssertEqual(try String(contentsOf: links, encoding: .utf8), "see [[A]] again\n")
        XCTAssertEqual(notices, ["1 note changed on disk meanwhile and still links to \"A\"."])
    }

    /// M3-P2-3: a create, rename, trash or restore that failed was only logged, so nothing on
    /// screen told it from one that had not drawn yet.
    func testACreateRenameTrashOrRestoreThatFailsSaysWhy() async throws {
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: root.path)
        let trashed = await model.trash(NoteID(relativePath: "A.md"))
        XCTAssertNil(trashed)
        await model.restore(AppModel.Trashed(id: NoteID(relativePath: "Gone.md"), title: "Gone", location: root.appendingPathExtension("trash").appendingPathComponent("Gone.md")))
        await model.create(title: "New")
        let renamed = await model.rename(NoteID(relativePath: "Links.md"), to: "Linked")
        XCTAssertNil(renamed)
        XCTAssertEqual(notices.map { String($0.prefix(while: { $0 != "." })) }, [
            "Margin could not move \"A\" to the Trash",
            "Margin could not bring back \"Gone\"",
            "Margin could not create \"New\"",
            "Margin could not rename \"Links\"",
        ])
    }
}

/// M3-P3-3: Undo in one note's toast took away the ⌘Z steps of every note trashed before it.
@MainActor
final class TrashUndoTests: XCTestCase {
    func testUndoInOneToastLeavesTheStepsForTheOtherTrashedNotes() {
        let manager = UndoManager()
        manager.groupsByEvent = false
        let undo = TrashUndo()
        var restored: [String] = []
        let notes = ["A", "B"].map { AppModel.Trashed(id: NoteID(relativePath: "\($0).md"), title: $0, location: URL(fileURLWithPath: "/tmp/\($0).md")) }
        for trashed in notes {
            manager.beginUndoGrouping()
            undo.register(trashed, on: manager) { restored.append($0.title) }
            manager.endUndoGrouping()
        }
        undo.drop(notes[1], from: manager)
        XCTAssertTrue(manager.canUndo)
        manager.undo()
        XCTAssertEqual(restored, ["A"])
    }
}

/// M10-P3-3: links and wikilinks reached only `.md` notes, though Margin lists `.markdown` always
/// and `.txt` and others on request.
final class NoteKindLinkTests: XCTestCase {
    private let from = NoteID(relativePath: "Folder/Tasks.md")
    private let notes = ["Ideas.md", "Projects/Ideas.markdown", "Notes.txt"].map { path in
        NoteMeta(id: NoteID(relativePath: path), title: ((path as NSString).lastPathComponent as NSString).deletingPathExtension, folder: (path as NSString).deletingLastPathComponent, modified: Date(timeIntervalSince1970: 0), size: 1, created: nil)
    }

    func testALinkOpensANoteOfEachKindTheFolderLists() {
        XCTAssertEqual(LinkRoute.decide("Other.markdown", from: from), .note(NoteID(relativePath: "Folder/Other.markdown")))
        XCTAssertEqual(LinkRoute.decide("../Notes.txt#part", from: from, extensions: ["md", "markdown", "txt"]), .note(NoteID(relativePath: "Notes.txt")))
        XCTAssertEqual(LinkRoute.decide("Notes.txt", from: from), .none, "txt is a note only when Settings lists it")
        XCTAssertEqual(LinkRoute.decide("photo.png", from: from), .none)
    }

    func testAWikilinkByPathFindsANoteOfAnotherKind() {
        XCTAssertEqual(LinkRoute.wikilink("Projects/Ideas", among: notes), NoteID(relativePath: "Projects/Ideas.markdown"))
        XCTAssertEqual(LinkRoute.wikilink("Notes.txt", among: notes), NoteID(relativePath: "Notes.txt"))
        XCTAssertEqual(LinkRoute.wikilink("Ideas", among: notes), NoteID(relativePath: "Ideas.md"), "a .md note keeps its place first")
    }

    func testAPageNavigationToANoteOfAListedKindOpensIt() throws {
        let page = try XCTUnwrap(URL(string: "\(WebResource.scheme)://\(WebResource.host)/index.html"))
        let note = try XCTUnwrap(URL(string: "\(WebResource.scheme)://\(WebResource.host)/Notes.txt"))
        XCTAssertEqual(NavigationDecision.decide(note, isMainFrame: true, page: page, noteExtensions: ["md", "markdown", "txt"]), .openNote("Notes.txt"))
        XCTAssertEqual(NavigationDecision.decide(note, isMainFrame: true, page: page), .cancel)
    }
}

/// A load the note file scheme answers, with what it was given. The scheme handler calls it on the main thread.
final class FakeSchemeTask: NSObject, WKURLSchemeTask {
    let request: URLRequest
    private(set) var status: Int?
    private(set) var body = Data()
    private(set) var failed = false
    private(set) var finished = false
    let ended = XCTestExpectation(description: "the load ended")

    init(_ url: URL) {
        request = URLRequest(url: url)
    }

    func didReceive(_ response: URLResponse) { status = (response as? HTTPURLResponse)?.statusCode }
    func didReceive(_ data: Data) { body.append(data) }
    func didFinish() {
        finished = true
        ended.fulfill()
    }
    func didFailWithError(_ error: any Error) {
        failed = true
        ended.fulfill()
    }
}

/// M10-P2-4: the note file scheme read any file under the notes folder on the main actor, with no
/// limit, so `![](Movie.mov)` froze the panel and a dotfile's bytes reached the page.
@MainActor
final class NoteFileSchemeTests: XCTestCase {
    private var root: URL!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteFileSchemeTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".git"), withIntermediateDirectories: true)
        try Data([0x89, 0x50, 0x4E, 0x47]).write(to: root.appendingPathComponent("a.png"))
        try Data("note\n".utf8).write(to: root.appendingPathComponent("Note.md"))
        try Data("[core]\n".utf8).write(to: root.appendingPathComponent(".git/config"))
        try Data(count: 20_000_001).write(to: root.appendingPathComponent("big.png"))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func load(_ path: String, stop: Bool = false) async throws -> FakeSchemeTask {
        let handler = NoteFileSchemeHandler(root: { [root] in root })
        let webView = WKWebView()
        let task = FakeSchemeTask(try XCTUnwrap(URL(string: "margin-file:///\(path)")))
        handler.webView(webView, start: task)
        if stop {
            handler.webView(webView, stop: task)
            try await Task.sleep(for: .milliseconds(300))
        } else {
            await fulfillment(of: [task.ended], timeout: 5)
        }
        return task
    }

    func testAnImageUpTo20MBIsServedAndNothingElseIs() async throws {
        let image = try await load("a.png")
        XCTAssertEqual([image.status, image.body.count], [200, 4])
        XCTAssertTrue(image.finished)
        for path in ["Note.md", ".git/config", "big.png"] {
            let refused = try await load(path)
            XCTAssertEqual([refused.failed, refused.body.isEmpty], [true, true], path)
        }
    }

    func testALoadStoppedBeforeItsReadEndsIsGivenNothing() async throws {
        let stopped = try await load("a.png", stop: true)
        XCTAssertEqual([stopped.status == nil, stopped.body.isEmpty, stopped.finished, stopped.failed], [true, true, false, false])
    }
}

/// Links that earlier reviews found reading as missing, or left pointing at an old name.
final class LinkReadingTests: XCTestCase {
    private func meta(_ path: String) -> NoteMeta {
        NoteMeta(id: NoteID(relativePath: path), title: ((path as NSString).lastPathComponent as NSString).deletingPathExtension, folder: (path as NSString).deletingLastPathComponent, modified: Date(timeIntervalSince1970: 0), size: 1, created: nil)
    }

    private struct SourceCases: Decodable {
        struct One: Decodable { let name: String; let sources: [String]; let ids: [String] }
        let cases: [One]
    }

    /// M16.F4: web/src/flavors/heading-ids.test.ts renders the same file through the preview.
    func testHeadingIDsFromAHeadingsMarkdownAreThePreviewsOnEveryFixture() throws {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("web/src/flavors/heading-sources-fixtures.json")
        let cases = try JSONDecoder().decode(SourceCases.self, from: Data(contentsOf: file)).cases
        XCTAssertEqual(cases.count, 7)
        for one in cases { XCTAssertEqual(HeadingID.ids(ofSources: one.sources), one.ids, one.name) }
    }

    /// M16.F4: a heading that holds a link got an id from its Markdown, so Note Health reported a
    /// fragment the preview finds, and missed one it does not.
    func testALinkToAHeadingThatHoldsALinkFindsItByThePreviewsID() {
        let open = meta("A.md"), plan = meta("Plan.md")
        let graph = LinkGraph(notes: [(open, LinkScan.links(in: "[a](Plan.md#see-docs) [b](Plan.md#start) [c](Plan.md#see-docsxmd)")), (plan, [])])
        let headings: [NoteID: [String]] = [plan.id: ["see [docs](x.md)", "intro {#start}"]]
        let issues = NoteHealth.issues(in: graph.resolved(of: open.id), fileExists: { _ in true }) { headings[$0] }
        XCTAssertEqual(issues, [HealthIssue(kind: .missingHeading, line: 0, target: "Plan.md#see-docsxmd")])
    }

    /// M16.F3: a link whose percent sign is not an escape read as no note, so `[x](100%.md)` stayed
    /// missing once "100%" existed. M10-P3-3: a link to a .markdown note read as a file.
    func testALinkWithABarePercentSignOrToAMarkdownNoteFindsItsNote() {
        let open = meta("A.md"), hundred = meta("100%.md"), ideas = meta("Ideas.markdown")
        XCTAssertEqual(LinkRoute.decide("100%.md", from: open.id), .note(hundred.id))
        let graph = LinkGraph(notes: [(open, LinkScan.links(in: "[x](100%.md) [y](Ideas.markdown) [z](photo.png)")), (hundred, []), (ideas, [])])
        XCTAssertEqual(graph.outgoing(of: open.id).map(\.target), [.note(hundred.id), .note(ideas.id), .file("photo.png")])
    }

    /// M3-P3-4: `[[Old\|alias]]` in a table cell split at the backslash, so its target named no
    /// note and it kept the old name, and a reference definition was never rewritten.
    func testARenameReachesAWikilinkInATableCellAndAReferenceDefinition() {
        let old = NoteID(relativePath: "Old.md"), new = NoteID(relativePath: "New.md"), here = NoteID(relativePath: "Here.md")
        let text = "| a | [[Old\\|alias]] |\n\n[x]: Old.md#part\n  [y]: <Old.md> \"Title\"\n\n```\n[z]: Old.md\n```\n"
        let result = LinkRewrite.rewrite(text, in: here, from: old, to: new, before: [meta("Old.md"), meta("Here.md")], after: [meta("New.md"), meta("Here.md")])
        XCTAssertEqual(result.text, "| a | [[New\\|alias]] |\n\n[x]: New.md#part\n  [y]: <New.md> \"Title\"\n\n```\n[z]: Old.md\n```\n")
        XCTAssertEqual(result.count, 3)
    }
}
