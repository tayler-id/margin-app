import AppKit
import Foundation
import os
import XCTest
@testable import Margin

@MainActor
final class FakeEditor: EditorChannel {
    var sent: [NativeToWeb] = []
    /// The page's answer to renderHTML.
    var renderReply: RenderedHTML?
    /// The page's answer to renderNote, for the HTML export of the notes folder.
    var renderNoteReply: ((RenderNote) -> RenderedHTML)?
    /// The page's answer to renderDiagram. Nil is a page with no diagram to give.
    var diagramReply: RenderedDiagram?
    var bundleReply: MarkdownBundle?
    var taggedReply: ((TaggedDocumentRequest) -> TaggedDocument)?
    /// What the page answers to the next flushes, in order. Nil once the list runs out.
    var flushReplies: [FlushResult?] = []
    /// What the page answers to the next flush.
    var flushReply: FlushResult? {
        get { flushReplies.first ?? nil }
        set { flushReplies = [newValue] }
    }
    /// Each page reload native asked for, with whether remote images were allowed.
    var reloads: [Bool] = []
    /// What the page answers to closeDocument: the unsaved text it held, or nil.
    var closeReply: FlushResult?
    /// What the page answers an openDocument with: text typed in the note before it, since the last flush.
    var openReply: FlushResult?
    /// A close the page never answers.
    var hangOnClose = false
    /// Runs once when native asks for a flush, so a test can act as the user then.
    var whileFlushing: (@MainActor () async -> Void)?
    /// Makes flush never answer, like a stuck web view.
    var hangOnFlush = false
    /// What the page answers to applyExternalText, and why when it refuses.
    var applies = true
    var refusal = ApplyResult.Refusal.unsaved
    /// Runs while applyExternalText is in flight, like a user who opens another note just then.
    var whileApplying: (@MainActor () async -> Void)?
    /// What the page answers to bindings.
    var bindingsReply: ResolvedKeys?
    /// What the page answers to readBaseFilter, by the base's text.
    var baseFilterReply: ((String) -> BaseFilterReply)?
    /// Runs while openDocument is in flight, like a page that saves the moment it shows a note.
    var whileOpening: (@MainActor () async -> Void)?
    /// What the page answers to planSchemaRename. Nil is a page that does not answer.
    var renamePlan: SchemaRenamePlan?

    func reload(remoteImages: Bool) {
        reloads.append(remoteImages)
    }

    func send(_ message: NativeToWeb) async throws -> Any? {
        sent.append(message)
        if case .openDocument = message, let whileOpening {
            self.whileOpening = nil
            await whileOpening()
        }
        if case .openDocument = message, let openReply {
            self.openReply = nil
            return try JSONSerialization.jsonObject(with: JSONEncoder().encode(openReply))
        }
        if case .closeDocument = message, hangOnClose { try await Task.sleep(for: .seconds(30)) }
        if case .applyExternalText = message {
            if let whileApplying {
                self.whileApplying = nil
                await whileApplying()
            }
            return try JSONSerialization.jsonObject(with: JSONEncoder().encode(ApplyResult(applied: applies, reason: applies ? nil : refusal)))
        }
        if case .bindings = message, let bindingsReply { return try JSONSerialization.jsonObject(with: JSONEncoder().encode(bindingsReply)) }
        if message == .renderHTML, let renderReply { return try JSONSerialization.jsonObject(with: JSONEncoder().encode(renderReply)) }
        if case .renderNote(let request) = message, let renderNoteReply { return try JSONSerialization.jsonObject(with: JSONEncoder().encode(renderNoteReply(request))) }
        if message == .renderDiagram, let diagramReply { return try JSONSerialization.jsonObject(with: JSONEncoder().encode(diagramReply)) }
        if message == .markdownBundle, let bundleReply { return try JSONSerialization.jsonObject(with: JSONEncoder().encode(bundleReply)) }
        if case .taggedDocument(let request) = message, let taggedReply { return try JSONSerialization.jsonObject(with: JSONEncoder().encode(taggedReply(request))) }
        if case .readBaseFilter(let read) = message, let baseFilterReply { return try JSONSerialization.jsonObject(with: JSONEncoder().encode(baseFilterReply(read.text))) }
        if case .planSchemaRename = message, let renamePlan { return try JSONSerialization.jsonObject(with: JSONEncoder().encode(renamePlan)) }
        if case .closeDocument = message, let closeReply {
            self.closeReply = nil
            return try JSONSerialization.jsonObject(with: JSONEncoder().encode(closeReply))
        }
        if message == .flush, let whileFlushing {
            self.whileFlushing = nil
            await whileFlushing()
        }
        if message == .flush && hangOnFlush { try await Task.sleep(for: .seconds(30)) }
        guard message == .flush, !flushReplies.isEmpty, let reply = flushReplies.removeFirst() else { return nil }
        return try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply))
    }
}

/// Holds a save at its write, for the quit test.
@MainActor
final class SaveGate {
    var held = false
    var release: CheckedContinuation<Void, Never>?
    var decided = false
}

@MainActor
final class AppModelTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!

    @MainActor final class FakeSharePicker: SharePicking {
        var shown: [Any] = []
        func show(_ items: [Any], relativeTo rect: NSRect, of view: NSView) { shown = items }
    }

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AppModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("alpha\n".utf8).write(to: root.appendingPathComponent("A.md"))
        try Data("beta\n".utf8).write(to: root.appendingPathComponent("B.md"))
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 1_000)], ofItemAtPath: root.appendingPathComponent("A.md").path)
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 2_000)], ofItemAtPath: root.appendingPathComponent("B.md").path)
        editor = FakeEditor()
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "AppModelTests-\(UUID().uuidString)"))
        model = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.trashItem = NoteStoreTests.trash(into: root.appendingPathExtension("trash"))
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        XCTAssertEqual(shownKinds, ["openDocument B.md"], "the most recent note opens first")
        editor.sent = []
    }

    override func tearDown() async throws {
        try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: root.path)
    }

    /// Choosing another notes folder in Settings saves the open note first, then lists the new
    /// folder and opens its newest note.
    func testChoosingAnotherFolderSavesTheOpenNoteFirst() async throws {
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        try Data("gamma\n".utf8).write(to: other.appendingPathComponent("C.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 1, text: "beta typed\n")
        try await model.choose(other, remember: false)
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("B.md"), encoding: .utf8), "beta typed\n")
        XCTAssertEqual(model.notes.map(\.id.relativePath), ["C.md"])
        XCTAssertEqual(model.openNote, NoteID(relativePath: "C.md"))
    }

    /// Each notes folder writes its snapshots to a folder of its own.
    func testEachNotesFolderKeepsItsOwnSnapshotFolder() async throws {
        let base = root.appendingPathExtension("snapshots")
        XCTAssertEqual(model.snapshotsRoot, SnapshotStore.root(for: root, in: base))
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        try await model.choose(other, remember: false)
        XCTAssertEqual(model.snapshotsRoot, SnapshotStore.root(for: other, in: base))
        XCTAssertNotEqual(SnapshotStore.root(for: root, in: base), SnapshotStore.root(for: other, in: base))
    }

    /// Turning on .txt in Settings lists text notes at once and keeps the open note open.
    func testTurningOnTxtListsTextNotesAndKeepsTheOpenNote() async throws {
        try Data("todo\n".utf8).write(to: root.appendingPathComponent("Todo.txt"))
        await model.open(NoteID(relativePath: "A.md"))
        await model.change(.extraExtension("txt", true))
        XCTAssertEqual(model.notes.map(\.id.relativePath).sorted(), ["A.md", "B.md", "Todo.txt"])
        XCTAssertEqual(model.openNote, NoteID(relativePath: "A.md"), "the open note stays open, though B.md is newer")
        await model.change(.extraExtension("txt", false))
        XCTAssertEqual(model.notes.map(\.id.relativePath).sorted(), ["A.md", "B.md"])
    }

    func testOpenNotesFolderShowsTheFolderInFinder() {
        var opened: [URL] = []
        model.openInFinder = { opened.append($0) }
        model.openNotesFolder()
        XCTAssertEqual(opened.map(\.standardizedFileURL), [root.standardizedFileURL])
    }

    /// Text typed while a file setting rescans still reaches the file, and the page keeps its text,
    /// since the note never closes (M8-P1-1).
    func testASaveDuringARescanLandsAndThePageKeepsTheNote() async throws {
        let epoch = model.epoch
        var posted: SaveResult?
        model.whileDelivering = { [model] step in
            guard step == .rescanned, posted == nil, let model else { return }
            posted = await model.save(Save(id: NoteID(relativePath: "B.md"), epoch: epoch, version: 2, text: "typed during the rescan\n"))
        }
        editor.sent = []
        await model.change(.extraExtension("txt", true))
        XCTAssertEqual(posted?.outcome, .written)
        XCTAssertEqual(try text("B.md"), "typed during the rescan\n")
        XCTAssertFalse(editor.sent.contains { if case .openDocument = $0 { true } else { false } }, "the page was not reopened from disk")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"))
    }

    /// A second file setting during the first one's scan wins (M8-P2-1).
    func testTheLaterOfTwoQuickFileSettingsWins() async throws {
        try Data("todo\n".utf8).write(to: root.appendingPathComponent("Todo.txt"))
        try Data("idea\n".utf8).write(to: root.appendingPathComponent("Idea.mdx"))
        var second = false
        model.whileDelivering = { [model] step in
            guard step == .rescanned, !second, let model else { return }
            second = true
            await model.change(.extraExtension("mdx", true))
        }
        await model.change(.extraExtension("txt", true))
        XCTAssertEqual(model.notes.map(\.id.relativePath).sorted(), ["A.md", "B.md", "Idea.mdx", "Todo.txt"])
    }

    /// A folder switch closes the open note in one step that returns what was typed after the
    /// flush, and writes it to the old folder (M8-P1-1).
    func testAFolderSwitchWritesTextTypedAfterTheFlush() async throws {
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        editor.flushReply = FlushResult(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 1, text: "beta typed\n")
        editor.closeReply = FlushResult(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 2, text: "beta typed, then more\n")
        try await model.choose(other, remember: false)
        XCTAssertEqual(try text("B.md"), "beta typed, then more\n")
        XCTAssertFalse(FileManager.default.fileExists(atPath: other.appendingPathComponent("B.md").path), "nothing landed in the new folder")
    }

    /// When the text the close returns cannot be written, Margin keeps the folder and reopens the note.
    func testAFolderSwitchWhoseCloseCannotBeSavedKeepsTheFolder() async throws {
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        try lockFolder()
        editor.closeReply = FlushResult(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 2, text: "beta typed late\n")
        editor.sent = []
        do {
            try await model.choose(other, remember: false)
            XCTFail("the switch went ahead")
        } catch {}
        let current = await model.store?.root
        XCTAssertEqual(current?.standardizedFileURL, root.standardizedFileURL)
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"))
        XCTAssertTrue(editor.sent.contains { if case .openDocument = $0 { true } else { false } }, "the page shows the note again")
    }

    /// The rescan saves the open note first.
    func testAFileSettingChangeSavesTheOpenNoteFirst() async throws {
        editor.flushReply = FlushResult(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 1, text: "beta typed\n")
        await model.change(.extraExtension("mdx", true))
        XCTAssertEqual(try text("B.md"), "beta typed\n")
    }

    /// When the open note's text cannot be saved, a file setting changes nothing and the page keeps
    /// the text, since a rescan would reopen the note from disk.
    func testAFileSettingWaitsWhenTheOpenNoteCannotBeSaved() async throws {
        try lockFolder()
        editor.flushReply = FlushResult(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 1, text: "beta typed\n")
        editor.sent = []
        await model.change(.extraExtension("txt", true))
        XCTAssertFalse(editor.sent.contains { if case .openDocument = $0 { true } else { false } }, "the note was not reopened from disk")
        XCTAssertEqual(model.notes.map(\.id.relativePath).sorted(), ["A.md", "B.md"])
    }

    /// The same holds for remote images, which reload the page.
    func testRemoteImagesWaitWhenTheOpenNoteCannotBeSaved() async throws {
        try lockFolder()
        editor.flushReply = FlushResult(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 1, text: "beta typed\n")
        await model.change(.remoteImages(false))
        XCTAssertEqual(editor.reloads, [], "the page did not reload over unsaved text")
    }

    /// A renamed attachments folder takes the next pasted image.
    func testARenamedAttachmentsFolderTakesTheNextImage() async throws {
        await model.change(.attachmentsFolder("images"))
        let result = try await model.pasteImage(PasteImage(mime: "image/png", base64: "iVBORw0KGgo="))
        XCTAssertTrue(result.relativePath.hasPrefix("images/"), result.relativePath)
    }

    /// When the open note's text cannot be saved, Margin keeps the folder it has and says why.
    func testAFolderSwitchThatWouldLoseTextKeepsTheCurrentFolder() async throws {
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        try lockFolder()
        editor.flushReply = FlushResult(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 1, text: "beta typed\n")
        do {
            try await model.choose(other, remember: false)
            XCTFail("the switch went ahead")
        } catch {
            XCTAssertEqual(NotesFolderProblem.sentence(for: error, folder: other), #"Margin can't use "\#(other.lastPathComponent)". The open note's changes could not be saved, so Margin kept the current folder."#)
        }
        let current = await model.store?.root
        XCTAssertEqual(current?.standardizedFileURL, root.standardizedFileURL)
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"))
    }

    /// Makes the notes folder unwritable, so the temporary file for the next write cannot be made.
    private func lockFolder() throws {
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: root.path)
    }

    private func text(_ name: String) throws -> String {
        try String(contentsOf: root.appendingPathComponent(name), encoding: .utf8)
    }

    func testChoosingAFolderBuildsTheSearchIndex() async {
        let count = await model.index.count
        XCTAssertEqual(count, 2)
        let found = await model.index.search("beta")
        XCTAssertEqual(found.map(\.id.relativePath), ["B.md"])
    }

    func testSearchFiltersTheResultsAndAnEmptySearchListsEveryNoteNewestFirst() async {
        XCTAssertEqual(model.results.map(\.id.relativePath), ["B.md", "A.md"], "the scan fills the list before any search")
        await model.search("alph")
        XCTAssertEqual(model.results.map(\.id.relativePath), ["A.md"])
        XCTAssertEqual(model.query, "alph")
        await model.search("")
        XCTAssertEqual(model.results.map(\.id.relativePath), ["B.md", "A.md"])
    }

    func testTheSearchFieldFiltersTheListAndSelectingARowOpensItsNote() async throws {
        let field = NSSearchField()
        let list = NoteListController()
        connectSearch(model: model, field: field, list: list)
        XCTAssertEqual(list.rows.map(\.relativePath), ["B.md", "A.md"])
        XCTAssertEqual(list.selectedNote?.relativePath, "B.md", "the list shows the open note")
        field.stringValue = "alph"
        field.sendAction(field.action, to: field.target)
        await waitUntil { list.rows.map(\.relativePath) == ["A.md"] }
        XCTAssertEqual(list.selectedNote?.relativePath, "A.md", "the first result is highlighted, since the open note did not match")
        XCTAssertEqual(model.openNote?.relativePath, "B.md", "and the highlight opens nothing")
        list.clicked(row: 0)
        await waitUntil { model.openNote == NoteID(relativePath: "A.md") }
    }

    /// M18.4 through the panel's wiring: the template chosen for a new note reaches the page after
    /// the note it names is open, and the editor then takes the keyboard.
    func testATitleEnteredAfterATemplateWasChosenCreatesTheNoteAndSendsItsTemplate() async throws {
        let field = NSSearchField()
        let list = NoteListController()
        var focused = 0
        connectSearch(model: model, field: field, list: list, focusEditor: { focused += 1 })
        list.beginNewNote(in: field, template: "Spec")
        field.stringValue = "Roadmap"
        XCTAssertTrue(list.control(field, textView: NSTextView(), doCommandBy: #selector(NSResponder.insertNewline(_:))))
        await waitUntil { focused == 1 }
        XCTAssertEqual(model.openNote?.relativePath, "Roadmap.md")
        XCTAssertEqual(Array(shownKinds.suffix(2)), ["openDocument Roadmap.md", "other"], "after the open note was flushed")
        // The note list's notesChanged can land after it, so it is left out, as in shownKinds.
        XCTAssertEqual(pageMessages.last, .runCommand(RunCommand(name: "insertTemplate", text: "Spec")))
    }

    /// U6 and U7 through the panel's wiring: the footer counts matches out of the notes, and the
    /// folder menu's last item shows the notes folder.
    func testTheListFooterCountsMatchesAndTheFolderMenuShowsTheNotesFolder() async throws {
        let field = NSSearchField()
        let list = NoteListController()
        var opened: [URL] = []
        model.openInFinder = { opened.append($0) }
        connectSearch(model: model, field: field, list: list)
        XCTAssertEqual(list.footer.count.stringValue, "2 notes")
        field.stringValue = "alph"
        field.sendAction(field.action, to: field.target)
        await waitUntil { list.footer.count.stringValue == "1 of 2 notes" }
        list.scopeButton.selectItem(withTitle: "Show Notes Folder in Finder")
        list.scopeChosen(list.scopeButton)
        XCTAssertEqual(opened.map(\.standardizedFileURL), [root.standardizedFileURL])
    }

    /// U8 through the panel's wiring: the row menu pins, reveals and copies the clicked note while
    /// another note stays open.
    func testTheRowMenuPinsRevealsAndCopiesTheClickedNoteNotTheOpenOne() async throws {
        let field = NSSearchField()
        let list = NoteListController()
        var revealed: [URL] = []
        var copied: [String] = []
        model.reveal = { revealed.append($0) }
        model.copyText = { copied.append($0) }
        connectSearch(model: model, field: field, list: list)
        let a = NoteID(relativePath: "A.md")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"))
        list.fillRowMenu(list.rowMenu, row: try XCTUnwrap(list.tableRow(of: a)))
        for title in ["Reveal in Finder", "Copy Wikilink", "Pin Note"] {
            list.rowMenu.performActionForItem(at: list.rowMenu.indexOfItem(withTitle: title))
        }
        XCTAssertEqual(revealed.map(\.standardizedFileURL), [root.appendingPathComponent("A.md").standardizedFileURL])
        XCTAssertEqual(copied, ["[[A]]"])
        await waitUntil { model.pinned == [a] }
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"), "the open note stays open")
    }

    /// U12: "No notes yet" must not flash at launch, so the list reports an empty folder only once
    /// the scan has read it.
    func testAnEmptyFolderIsReportedAfterItsScanAndNotBefore() async throws {
        let empty = root.appendingPathExtension("empty")
        try FileManager.default.createDirectory(at: empty, withIntermediateDirectories: true)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "AppModelTests-\(UUID().uuidString)"))
        let next = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: defaults))
        next.startDownload = { _ in }
        next.snapshotsBase = root.appendingPathExtension("snapshots")
        let list = NoteListController()
        var reports: [Bool] = []
        list.onEmptyFolder = { reports.append($0) }
        connectSearch(model: next, field: NSSearchField(), list: list)
        XCTAssertEqual(reports, [], "nothing is known before the scan")
        try await next.choose(empty, remember: false)
        XCTAssertEqual(reports, [true])
        await next.create(title: "First")
        await waitUntil { reports == [true, false] }
        var listedAtStart: [Bool] = []
        next.onFolderReady = { [weak next] in listedAtStart.append(next?.notesListed ?? true) }
        try await next.choose(root, remember: false)
        XCTAssertEqual(listedAtStart, [false], "another folder starts unknown again")
    }

    /// U11 through the panel's wiring: the header follows the open note and the mode, and its menu
    /// acts on the open note even with another row selected.
    func testTheEditorHeaderFollowsTheOpenNoteAndTheModeAndActsOnTheOpenNote() async throws {
        let field = NSSearchField()
        let list = NoteListController()
        list.searchField = field
        let panel = PanelController(editor: NSView(), list: list.view)
        var revealed: [URL] = []
        var passedOn: [EditorHeader.Action] = []
        model.reveal = { revealed.append($0) }
        connectSearch(model: model, field: field, list: list, noteChanged: { [model] in showOpenNote(model!, in: panel) })
        connectHeader(model: model, panel: panel, list: list, field: field, run: { passedOn.append($0) })
        let header = panel.editorHeader
        XCTAssertEqual(header.title.title, "B", "the open note")
        await model.open(NoteID(relativePath: "A.md"))
        await waitUntil { header.title.title == "A" }
        for (mode, active) in [(EditorMode.split, [false, true, false]), (.preview, [false, false, true]), (.edit, [true, false, false])] {
            await model.setMode(mode)
            XCTAssertEqual(header.modes.map(\.isActive), active, "⌘1, ⌘2 and ⌘3 reach the header")
        }
        editor.sent = []
        header.onMode?(.split)
        await waitUntil { model.mode == .split }
        list.select(NoteID(relativePath: "B.md"))
        XCTAssertEqual(list.selectedNote?.relativePath, "B.md", "another row is selected")
        header.onAction?(.reveal)
        XCTAssertEqual(revealed.map(\.standardizedFileURL), [root.appendingPathComponent("A.md").standardizedFileURL], "the header's Reveal shows the open note")
        header.onAction?(.pin)
        await waitUntil { model.pinned == [NoteID(relativePath: "A.md")] }
        await waitUntil { header.noteMenu.itemArray[1].title == "Unpin Note" }
        header.onAction?(.rename)
        XCTAssertEqual(field.stringValue, "A", "the header's Rename edits the open note's title")
        for action in [EditorHeader.Action.copyHTML, .export, .print, .trash] { header.onAction?(action) }
        XCTAssertEqual(passedOn, [.copyHTML, .export, .print, .trash], "the rest go to the app delegate")
        await model.change(.maxLineWidth(72))
        panel.screenFrame = { _ in NSRect(x: 0, y: 0, width: 1440, height: 875) }
        header.onAction?(.fullScreen)
        XCTAssertTrue(panel.isExpanded, "Enter Full Screen in the note menu grows the panel")
        let lastWidth = { [editor] () -> Int?? in
            editor.sent.reversed().compactMap { message -> Int?? in
                if case .setSettings(let settings) = message { .some(settings.settings.maxLineWidth) } else { nil }
            }.first
        }
        await waitUntil { lastWidth() == .some(nil) }
        XCTAssertEqual(lastWidth(), .some(nil), "the page's text fills the width")
        header.onAction?(.fullScreen)
        await waitUntil { lastWidth() == .some(72) }
        XCTAssertEqual(lastWidth(), .some(72), "and goes back to the kept line width")
    }

    private func changed(_ name: String) async {
        await model.apply(FolderEvents(paths: [root.appendingPathComponent(name).path], rescan: false))
    }

    private var backlinksSent: [Backlinks] { editor.sent.compactMap { if case .backlinks(let sent) = $0 { sent } else { nil } } }

    /// M16.2: the open note's backlinks reach the page after it opens, when it has any, and again
    /// whenever a delivery changes them; a note with none sends nothing.
    func testTheOpenNotesBacklinksReachThePageAndFollowEdits() async throws {
        await model.stopWatching()
        let a = NoteID(relativePath: "A.md"), b = NoteID(relativePath: "B.md"), c = NoteID(relativePath: "Folder/C.md")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Folder"), withIntermediateDirectories: true)
        try Data("see [[A]]\n".utf8).write(to: root.appendingPathComponent(c.relativePath))
        await changed(c.relativePath)
        editor.sent = []
        await model.open(a)
        XCTAssertEqual(backlinksSent, [Backlinks(id: a, notes: [BacklinkNote(id: c, title: "C", folder: "Folder")])])
        try Data("no link now\n".utf8).write(to: root.appendingPathComponent(c.relativePath))
        await changed(c.relativePath)
        XCTAssertEqual(backlinksSent.last, Backlinks(id: a, notes: []))
        let before = backlinksSent.count
        await model.open(b)
        XCTAssertEqual(backlinksSent.count, before, "a note no other links to sends nothing")
        try Data("about [[B]]\n".utf8).write(to: root.appendingPathComponent(c.relativePath))
        await changed(c.relativePath)
        XCTAssertEqual(backlinksSent.last, Backlinks(id: b, notes: [BacklinkNote(id: c, title: "C", folder: "Folder")]))
        await changed(c.relativePath)
        XCTAssertEqual(backlinksSent.count, before + 1, "an unchanged list is not sent again")
    }

    /// M16.3: Note Health reads the open note as saved, with its last keystrokes, and finds a
    /// missing note, a missing image and a heading the linked note no longer has.
    /// M16.F5: one delivery of many notes resolves the link graph once, as they come and as they go.
    func testOneDeliveryOfManyNotesResolvesTheLinksOnce() async throws {
        await model.stopWatching()
        let paths = (0..<50).map { root.appendingPathComponent("New \($0).md").path }
        for path in paths { try Data("[[A]]\n".utf8).write(to: URL(fileURLWithPath: path)) }
        var counts = [await model.index.links.resolutions]
        await model.apply(FolderEvents(paths: paths, rescan: false))
        counts.append(await model.index.links.resolutions)
        let linking = await model.index.backlinks(to: NoteID(relativePath: "A.md")).count
        for path in paths { try FileManager.default.removeItem(atPath: path) }
        await model.apply(FolderEvents(paths: paths, rescan: false))
        counts.append(await model.index.links.resolutions)
        XCTAssertEqual([counts[1] - counts[0], counts[2] - counts[1], linking], [1, 1, 50])
    }

    func testNoteHealthFindsTheOpenNotesLinksThatLeadNowhere() async throws {
        await model.stopWatching()
        try FileManager.default.createDirectory(at: root.appendingPathComponent("attachments"), withIntermediateDirectories: true)
        try Data([0x89, 0x50, 0x4E, 0x47]).write(to: root.appendingPathComponent("attachments/here.png"))
        try Data("# Real\n\nbeta\n".utf8).write(to: root.appendingPathComponent("B.md"))
        await changed("B.md")
        await model.open(NoteID(relativePath: "A.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "[[B#Real]] [[B#Nope]]\n[[Ghost]] ![a](attachments/here.png) ![b](attachments/gone.png)\n")
        let report = try await model.noteHealth()
        XCTAssertEqual(report, NoteHealthReport(id: NoteID(relativePath: "A.md"), issues: [
            HealthIssue(kind: .missingHeading, line: 0, target: "B#Nope"),
            HealthIssue(kind: .missingNote, line: 1, target: "Ghost"),
            HealthIssue(kind: .missingFile, line: 1, target: "attachments/gone.png"),
        ]))
    }

    /// M16.F3: Note Health takes a linked note's headings from the index, and finds one of several
    /// words as written and by the id the preview gives it, numbered for a repeat.
    func testNoteHealthFindsAHeadingAsWrittenAndByThePreviewsID() async throws {
        await model.stopWatching()
        try Data("# Launch dates\n\n## Intro\n\ntext\n\n## Intro\n".utf8).write(to: root.appendingPathComponent("B.md"))
        await changed("B.md")
        let a = NoteID(relativePath: "A.md")
        await model.open(a)
        editor.flushReply = FlushResult(id: a, epoch: model.epoch, version: 1, text: "[[B#Launch dates]] [x](B.md#launch-dates) [y](B.md#intro-1) [z](B.md#intro-2)\n")
        let report = try await model.noteHealth()
        XCTAssertEqual(report.issues, [HealthIssue(kind: .missingHeading, line: 0, target: "B.md#intro-2")])
    }

    /// M16.F4: Note Health and a # search see a Setext heading and one with closing marks, through
    /// the real index.
    func testNoteHealthAndAHeadingSearchSeeSetextAndClosedHeadings() async throws {
        await model.stopWatching()
        let text = "intro\n\nAims\n----\n\n## Goals ##\n"
        try Data(text.utf8).write(to: root.appendingPathComponent("B.md"))
        await changed("B.md")
        let a = NoteID(relativePath: "A.md")
        await model.open(a)
        editor.flushReply = FlushResult(id: a, epoch: model.epoch, version: 1, text: "[[B#Aims]] [[B#Goals]] [x](B.md#goals) [[B#Nope]]\n")
        let report = try await model.noteHealth()
        XCTAssertEqual(report.issues, [HealthIssue(kind: .missingHeading, line: 0, target: "B#Nope")])
        await model.search("#aims")
        editor.sent = []
        await model.open(NoteID(relativePath: "B.md"))
        let at = (text as NSString).range(of: "Aims").location
        XCTAssertEqual(documentsOpened.last?.selection, TextSelection(anchor: at, head: at))
    }

    /// M16.F3: when the open note's text cannot be saved, the file holds older text, so Note Health
    /// says so and checks nothing.
    func testNoteHealthSaysSoWhenTheNoteCannotBeSaved() async throws {
        await model.stopWatching()
        let a = NoteID(relativePath: "A.md")
        await model.open(a)
        editor.flushReply = FlushResult(id: a, epoch: model.epoch, version: 1, text: "[[Ghost]]\n")
        try lockFolder()
        do {
            let report = try await model.noteHealth()
            XCTFail("Note Health checked text it could not save and found \(report.issues.count) issues")
        } catch {
            XCTAssertEqual(error.localizedDescription, "Margin could not save this note, so its links were not checked.")
        }
    }

    /// M16.4: with a search that starts with #, opening a note puts the caret at the first heading
    /// that holds every word, and without one it opens as before.
    func testAHeadingSearchOpensTheNoteAtTheHeading() async throws {
        await model.stopWatching()
        let text = "beta\n\n# Intro\n\n## Pricing tiers\n\nmore\n"
        try Data(text.utf8).write(to: root.appendingPathComponent("B.md"))
        await changed("B.md")
        await model.search("#pricing")
        editor.sent = []
        await model.open(NoteID(relativePath: "B.md"))
        let at = (text as NSString).range(of: "Pricing tiers").location
        XCTAssertEqual(documentsOpened.last?.selection, TextSelection(anchor: at, head: at))
        await model.search("pricing")
        editor.sent = []
        await model.open(NoteID(relativePath: "B.md"))
        XCTAssertNotNil(documentsOpened.last)
        XCTAssertNil(documentsOpened.last?.selection)
    }

    private var documentsOpened: [OpenDocument] {
        editor.sent.compactMap { message -> OpenDocument? in
            if case .openDocument(let open) = message { return open }
            return nil
        }
    }

    /// M16.5: ⌘[ and ⌘] go back and forward through the notes opened this session, a rename keeps a
    /// note's place, and a deleted note drops out.
    func testBackAndForwardGoThroughTheNotesOpenedThisSession() async throws {
        await model.stopWatching()
        let a = NoteID(relativePath: "A.md"), b = NoteID(relativePath: "B.md")
        await model.open(a)
        await model.goBack()
        XCTAssertEqual(model.openNote, b)
        await model.goForward()
        XCTAssertEqual(model.openNote, a)
        await model.goBack()
        try Data("gamma\n".utf8).write(to: root.appendingPathComponent("C.md"))
        await changed("C.md")
        await model.open(NoteID(relativePath: "C.md"))
        await model.goForward()
        XCTAssertEqual(model.openNote, NoteID(relativePath: "C.md"), "opening a note dropped the forward stack")
        _ = await model.rename(b, to: "Beta")
        await model.goBack()
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Beta.md"), "the renamed note kept its place")
        try FileManager.default.removeItem(at: root.appendingPathComponent("C.md"))
        await changed("C.md")
        XCTAssertEqual(model.history.forward, [], "the deleted note left the forward stack")
        await model.goForward()
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Beta.md"), "the deleted note left the forward stack")
    }

    /// M16.F1: ⌘[ that does not open its note leaves the stacks as they were.
    func testBackChangesNothingWhenUnsavedTextKeepsTheNoteOpen() async throws {
        await model.stopWatching()
        let a = NoteID(relativePath: "A.md"), b = NoteID(relativePath: "B.md")
        await model.open(a)
        editor.flushReply = FlushResult(id: a, epoch: model.epoch, version: 1, text: "alpha typed\n")
        try lockFolder()
        await model.goBack()
        XCTAssertEqual(model.openNote, a, "the unsaved text kept A open")
        XCTAssertEqual([model.history.back, model.history.forward], [[b], []])
    }

    func testBackToANoteThatIsGoneDropsItAndStaysPut() async throws {
        await model.stopWatching()
        let a = NoteID(relativePath: "A.md")
        await model.open(a)
        try FileManager.default.removeItem(at: root.appendingPathComponent("B.md"))
        await model.goBack()
        XCTAssertEqual(model.openNote, a)
        XCTAssertEqual([model.history.back, model.history.forward], [[], []])
    }

    /// M16.F6: a delivery that finishes inside a rescan's awaits read its note after the scan did,
    /// so the rescan keeps that note's later modified time and size.
    func testARescanKeepsWhatAnUpdateReadAfterTheScan() async throws {
        await model.stopWatching()
        let file = root.appendingPathComponent("B.md")
        // New.md is on disk before the rescan and not yet in the list, so the scan is first to read it.
        let fresh = root.appendingPathComponent("New.md")
        try Data("new\n".utf8).write(to: fresh)
        let later = Date(timeIntervalSince1970: 1_900_000_000)
        model.whileDelivering = { step in
            guard step == .indexed else { return }
            self.model.whileDelivering = nil
            try? Data("beta grew to thirty-one bytes.\n".utf8).write(to: file)
            try? Data("new grew to ten\n".utf8).write(to: fresh)
            for path in [file.path, fresh.path] { try? FileManager.default.setAttributes([.modificationDate: later], ofItemAtPath: path) }
            await self.model.apply(FolderEvents(paths: [file.path, fresh.path], rescan: false))
        }
        await model.apply(FolderEvents(paths: [], rescan: true))
        let note = try XCTUnwrap(model.notes.first { $0.id == NoteID(relativePath: "B.md") })
        XCTAssertEqual([Double(note.size), note.modified.timeIntervalSince1970], [31, 1_900_000_000])
        let new = try XCTUnwrap(model.notes.first { $0.id == NoteID(relativePath: "New.md") })
        XCTAssertEqual([Double(new.size), new.modified.timeIntervalSince1970], [16, 1_900_000_000])
        XCTAssertEqual(model.notes.filter { $0.id.relativePath == "New.md" }.count, 1)
        // A rescan with no update inside it takes the scan's reading, an older date included.
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 1_000_000_000)], ofItemAtPath: file.path)
        await model.apply(FolderEvents(paths: [], rescan: true))
        XCTAssertEqual(model.notes.first { $0.id == NoteID(relativePath: "B.md") }?.modified.timeIntervalSince1970, 1_000_000_000)
    }

    func testARescanForgetsTheNotesItFindsGone() async throws {
        await model.stopWatching()
        await model.open(NoteID(relativePath: "A.md"))
        try FileManager.default.removeItem(at: root.appendingPathComponent("B.md"))
        await model.apply(FolderEvents(paths: [], rescan: true))
        XCTAssertEqual(model.history.back, [])
    }

    /// M16.F2: a note at the same path in another folder is another note.
    func testAnotherNotesFolderStartsWithEmptyStacks() async throws {
        await model.stopWatching()
        await model.open(NoteID(relativePath: "A.md"))
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: other) }
        try Data("other b\n".utf8).write(to: other.appendingPathComponent("B.md"))
        try await model.choose(other, remember: false)
        await model.stopWatching()
        XCTAssertEqual(model.history, History())
    }

    private var definitionsSent: [String] { editor.sent.compactMap { if case .calcDefinitions(let sent) = $0 { sent.text } else { nil } } }

    /// On 2026-11-09 iCloud Drive stalled ~/Documents, and FSEventStreamCreate, which opens every
    /// parent of the notes folder, waited in open() on the main thread, so Margin froze and could
    /// not even quit. The watcher is made off the main thread.
    func testTheFolderWatcherIsMadeOffTheMainThread() async throws {
        let onMain = OSAllocatedUnfairLock(initialState: [Bool]())
        model.makeWatcher = { root in
            onMain.withLock { $0.append(Thread.isMainThread) }
            return FolderWatcher(root: root)
        }
        try await model.choose(root, remember: false)
        XCTAssertEqual(onMain.withLock { $0 }, [false])
    }

    /// M14.13: Settings takes a note inside the notes folder as the definitions note, and nothing else.
    func testTheDefinitionsNoteMustBeANoteInTheNotesFolder() async throws {
        let outside = FileManager.default.temporaryDirectory.appendingPathComponent("Elsewhere-\(UUID().uuidString).md")
        try Data("x = 1\n".utf8).write(to: outside)
        defer { try? FileManager.default.removeItem(at: outside) }
        try Data("not a note".utf8).write(to: root.appendingPathComponent("picture.png"))
        let problem = "Choose a note inside the notes folder."
        let outsideProblem = await model.pickDefinitions(outside)
        XCTAssertEqual(outsideProblem, problem)
        let pictureProblem = await model.pickDefinitions(root.appendingPathComponent("picture.png"))
        XCTAssertEqual(pictureProblem, problem)
        XCTAssertNil(model.definitionsNote)
        let taken = await model.pickDefinitions(root.appendingPathComponent("A.md"))
        XCTAssertNil(taken)
        XCTAssertEqual(model.definitionsNote, "A.md")
        XCTAssertEqual(definitionsSent, ["alpha\n"])
    }

    /// M14.13: the definitions note's text reaches the page when it is picked and after an edit outside Margin, and only then.
    func testTheDefinitionsNoteReachesThePageWhenPickedAndAfterAnOutsideEdit() async throws {
        await model.stopWatching()
        try Data("discount = 10%\n".utf8).write(to: root.appendingPathComponent("Defs.md"))
        await changed("Defs.md")
        editor.sent = []
        await model.setDefinitions("Defs.md")
        XCTAssertEqual(definitionsSent, ["discount = 10%\n"])
        try Data("discount = 15%\n".utf8).write(to: root.appendingPathComponent("Defs.md"))
        await changed("Defs.md")
        XCTAssertEqual(definitionsSent, ["discount = 10%\n", "discount = 15%\n"])
        try Data("alpha, changed\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await changed("A.md")
        XCTAssertEqual(definitionsSent.count, 2, "another note's change sends nothing")
        try FileManager.default.removeItem(at: root.appendingPathComponent("Defs.md"))
        await changed("Defs.md")
        XCTAssertEqual(definitionsSent.last, "", "a definitions note that is gone holds nothing")
        await model.setDefinitions(nil)
        XCTAssertEqual(definitionsSent.count, 4)
        XCTAssertNil(model.definitionsNote)
    }

    /// M15.1 (D16): Share shows exactly two items, the note rendered as rich text and its Markdown file, and no PDF.
    func testShareShowsTheRenderedNoteAndItsMarkdownFile() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.renderReply = RenderedHTML(title: "A", html: "<h1>Trip</h1><p>Rent $5</p>", text: "")
        let picker = FakeSharePicker()
        try await ShareAction(model: model, picker: picker).run(over: NSView(frame: NSRect(x: 0, y: 0, width: 20, height: 20)))
        XCTAssertEqual(picker.shown.count, 2)
        XCTAssertEqual((picker.shown.first as? NSAttributedString)?.string, "Trip\nRent $5\n")
        XCTAssertEqual(picker.shown.last as? URL, root.appendingPathComponent("A.md"))
    }

    /// M15.2: the rich text Share sends reads as the preview does, each calc line with its answer
    /// after a tab, the note's image as one attachment and the link kept, and the file item is the
    /// note's own bytes. The documents are the page's, from bridge/fixtures/documents.
    func testSharedRichTextCarriesWhatThePreviewShows() async throws {
        let documents = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("bridge/fixtures/documents")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("attachments"), withIntermediateDirectories: true)
        let png = try XCTUnwrap(Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="))
        try png.write(to: root.appendingPathComponent("attachments/map.png"))
        let cases: [(name: String, text: String, attachments: Int)] = [
            ("share-note", "Trip\n\t•\tFlights\n\t•\tHotel\nSee the plan.\n\u{FFFC}\nrent = $1,850\t$1,850\nrent * 2\t$3,700.00\n", 1),
            ("share-calc-note", "Trip Costs\nAirfares $420 × 2 flights\t$840.00\nHotel $150 × 4 nights\t$600.00\n\t•\tMeals $65 × 4 days\t$260.00\n\t•\tFees $5 × 3\t$15.00\n\t◦\tTip $1 × 2\t$2.00\nJust words\n", 0),
        ]
        for (name, text, attachments) in cases {
            let note = try Data(contentsOf: documents.appendingPathComponent("\(name).md"))
            try note.write(to: root.appendingPathComponent("\(name).md"))
            await changed("\(name).md")
            await model.open(NoteID(relativePath: "\(name).md"))
            editor.renderReply = RenderedHTML(title: "Trip", html: try String(contentsOf: documents.appendingPathComponent("\(name).html"), encoding: .utf8), text: "")
            let items = try await model.shareItems()
            XCTAssertEqual(items.count, 2, name)
            guard case .renderedNote(let rich) = items[0], case .markdownFile(let file) = items[1] else { return XCTFail("\(name): items out of order") }
            XCTAssertEqual(rich.string, text, name)
            var found = 0
            rich.enumerateAttribute(.attachment, in: NSRange(location: 0, length: rich.length)) { value, _, _ in if value != nil { found += 1 } }
            XCTAssertEqual(found, attachments, "\(name) attachments")
            XCTAssertEqual(try Data(contentsOf: file), note, "\(name): the file item is the note's bytes")
            let plan = (rich.string as NSString).range(of: "the plan")
            if plan.location != NSNotFound {
                XCTAssertEqual(rich.attribute(.link, at: plan.location, effectiveRange: nil) as? URL, URL(string: "https://example.com/plan"))
            } else {
                XCTAssertEqual(name, "share-calc-note", "only the calc note has no link")
            }
        }
    }

    /// M15.4: Copy as Markdown copies the open note's source as saved, after the editor's last keystrokes.
    func testCopyAsMarkdownCopiesTheNoteAsSavedWithTheLatestEdit() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha **typed**\n")
        let source = try await model.markdownSource()
        XCTAssertEqual(source, "alpha **typed**\n")
    }

    /// M15.1: Share saves the open note first, so the file it sends holds what the editor shows.
    func testShareSavesTheOpenNoteBeforeItSendsTheFile() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.renderReply = RenderedHTML(title: "A", html: "<p>alpha typed</p>", text: "")
        editor.flushReply = FlushResult(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha typed\n")
        let items = try await model.shareItems()
        guard case .markdownFile(let file) = try XCTUnwrap(items.last) else { return XCTFail("no file item") }
        XCTAssertEqual(try String(contentsOf: file, encoding: .utf8), "alpha typed\n")
    }

    /// M15.1: Mail, Messages and AirDrop each take the two items, as AppKit answers for them.
    func testMailMessagesAndAirDropEachTakeTheSharedItems() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.renderReply = RenderedHTML(title: "A", html: "<p>Rent $5</p>", text: "")
        let items = try await model.shareItems().map(\.object)
        XCTAssertEqual(items.count, 2)
        for name: NSSharingService.Name in [.composeEmail, .composeMessage, .sendViaAirDrop] {
            XCTAssertTrue(try XCTUnwrap(NSSharingService(named: name)).canPerform(withItems: items), name.rawValue)
        }
    }

    /// M15.1: with no note open, Share says why and shows nothing.
    func testShareWithNoNoteOpenSaysWhy() async throws {
        let empty = root.appendingPathExtension("empty")
        try FileManager.default.createDirectory(at: empty, withIntermediateDirectories: true)
        try await model.choose(empty, remember: false)
        let picker = FakeSharePicker()
        do {
            try await ShareAction(model: model, picker: picker).run(over: NSView())
            XCTFail("Share ran with no note open")
        } catch {
            XCTAssertEqual(error.localizedDescription, "Open a note to copy, share, export or print it.")
        }
        XCTAssertTrue(picker.shown.isEmpty)
    }

    /// M14.F4: the definitions note belongs to the folder it was picked in, so another folder's
    /// note at the same path never applies, and coming back brings it back.
    func testTheDefinitionsNoteBelongsToTheFolderItWasPickedIn() async throws {
        // A late delivery of setUp's own write of A.md would send its text a second time.
        await model.stopWatching()
        await model.setDefinitions("A.md")
        XCTAssertEqual(definitionsSent, ["alpha\n"])
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        try Data("tax = 99%\n".utf8).write(to: other.appendingPathComponent("A.md"))
        try await model.choose(other, remember: false)
        XCTAssertNil(model.definitionsNote)
        XCTAssertEqual(definitionsSent, ["alpha\n", ""], "the page drops the other folder's definitions")
        let third = root.appendingPathExtension("third")
        try FileManager.default.createDirectory(at: third, withIntermediateDirectories: true)
        try await model.choose(third, remember: false)
        XCTAssertEqual(definitionsSent, ["alpha\n", ""], "a page with no definitions gets no second clear")
        try await model.choose(root, remember: false)
        XCTAssertEqual(model.definitionsNote, "A.md")
        XCTAssertEqual(definitionsSent.last, "alpha\n")
    }

    /// M14.F4: renaming the definitions note in Margin keeps it the definitions note under its new name.
    func testRenamingTheDefinitionsNoteInMarginKeepsIt() async throws {
        await model.setDefinitions("A.md")
        let renamed = await model.rename(NoteID(relativePath: "A.md"), to: "Rates")
        XCTAssertEqual(renamed?.to, NoteID(relativePath: "Rates.md"))
        XCTAssertEqual(model.definitionsNote, "Rates.md")
        await model.stopWatching()
        try Data("rate = 5%\n".utf8).write(to: root.appendingPathComponent("Rates.md"))
        await changed("Rates.md")
        XCTAssertEqual(definitionsSent.last, "rate = 5%\n")
    }

    /// M14.F4: a definitions note saved before M14.F4 recorded no folder, and belongs to the first folder opened.
    func testADefinitionsNoteSavedWithoutAFolderBelongsToTheFirstFolderOpened() async throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "AppModelTests-\(UUID().uuidString)"))
        defaults.set("A.md", forKey: "calcDefinitions")
        let earlier = FakeEditor()
        let opened = AppModel(editor: earlier, settings: AppSettings(defaults: defaults))
        opened.startDownload = { _ in }
        opened.snapshotsBase = root.appendingPathExtension("snapshots")
        try await opened.choose(root, remember: false)
        XCTAssertEqual(opened.definitionsNote, "A.md")
        let sentEarlier = earlier.sent.compactMap { message -> String? in
            if case .calcDefinitions(let sent) = message { return sent.text }
            return nil
        }
        XCTAssertEqual(sentEarlier.last, "alpha\n")
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        try await opened.choose(other, remember: false)
        XCTAssertNil(opened.definitionsNote)
    }

    func testAnOutsideEditReloadsTheOpenNoteInPlace() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        editor.sent = []
        try Data("alpha from vim\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await changed("A.md")
        XCTAssertEqual(pageMessages, [.applyExternalText(ApplyExternalText(id: NoteID(relativePath: "A.md"), text: "alpha from vim\n"))])
    }

    func testMarginsOwnWriteIsNotReloaded() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        await model.save(Save(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha edited\n"))
        editor.sent = []
        await changed("A.md")
        XCTAssertEqual(pageMessages, [])
    }

    func testAnOutsideEditToAnotherNoteLeavesTheEditorAlone() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        editor.sent = []
        try Data("beta from vim\n".utf8).write(to: root.appendingPathComponent("B.md"))
        await changed("B.md")
        XCTAssertEqual(pageMessages, [])
    }

    /// After a reload, a save starts from the outside text and writes it back in its shape.
    func testANoteReloadedWithNewLineEndingsSavesInThem() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        try Data("x\r\ny\r\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await changed("A.md")
        await model.save(Save(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "x\ny\nz\n"))
        XCTAssertEqual(try text("A.md"), "x\r\ny\r\nz\r\n")
    }

    private var conflictTime: Date {
        Calendar.current.date(from: DateComponents(year: 2026, month: 10, day: 26, hour: 17, minute: 16)) ?? Date()
    }

    func testAnOutsideEditOverUnsavedTextKeepsBothVersions() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        let time = conflictTime
        model.now = { time }
        editor.applies = false
        editor.flushReply = FlushResult(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha typed here\n")
        editor.sent = []
        try Data("alpha from vim\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await changed("A.md")
        XCTAssertEqual(try text("A.md"), "alpha typed here\n", "the editor's text is saved to the note")
        XCTAssertEqual(try text("A (conflict 2026-10-26 1716).md"), "alpha from vim\n", "the disk version is kept next to it")
        XCTAssertEqual(pageMessages.last, .notice(Notice(text: "Kept the disk version as A (conflict 2026-10-26 1716).md")))
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("A (conflict 2026-10-26 1716 2).md").path), "the save after the copy makes no second copy")
    }

    /// FSEvents holds an event for 100 ms and the delivery waits behind the main actor, so a
    /// save can reach the store before the model hears of the outside edit.
    func testASaveThatRacesAnOutsideEditKeepsTheDiskVersion() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        let time = conflictTime
        model.now = { time }
        try Data("alpha from vim\n".utf8).write(to: root.appendingPathComponent("A.md"))
        editor.sent = []
        let result = await model.save(Save(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha typed here\n"))
        XCTAssertEqual(try text("A (conflict 2026-10-26 1716).md"), "alpha from vim\n", "the outside edit is kept")
        XCTAssertEqual(try text("A.md"), "alpha typed here\n")
        XCTAssertEqual(result, SaveResult(outcome: .written))
        XCTAssertEqual(pageMessages, [.notice(Notice(text: "Kept the disk version as A (conflict 2026-10-26 1716).md"))])
    }

    /// When the copy cannot be written, the outside edit is not taken as the note's base, so the
    /// next save still finds it on disk and copies it.
    func testAnOutsideEditWhoseConflictCopyFailedIsKeptByTheNextSave() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        let time = conflictTime
        model.now = { time }
        editor.applies = false
        try lockFolder()
        try Data("alpha from vim\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await changed("A.md")
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("A (conflict 2026-10-26 1716).md").path), "the locked folder took no copy")
        try FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: root.path)
        await model.save(Save(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha typed here\n"))
        XCTAssertEqual(try text("A (conflict 2026-10-26 1716).md"), "alpha from vim\n", "the outside edit is kept")
        XCTAssertEqual(try text("A.md"), "alpha typed here\n")
    }

    func testANoteDeletedWhileOpenKeepsItsTextAndComesBackOnTheNextEdit() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        editor.sent = []
        try FileManager.default.removeItem(at: root.appendingPathComponent("A.md"))
        await changed("A.md")
        XCTAssertEqual(pageMessages, [.markDeleted(MarkDeleted(id: NoteID(relativePath: "A.md")))])
        XCTAssertEqual(model.openNote, NoteID(relativePath: "A.md"))
        let result = await model.save(Save(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha kept\n"))
        XCTAssertEqual(result, SaveResult(outcome: .written))
        XCTAssertEqual(try text("A.md"), "alpha kept\n")
    }

    func testAFolderDeletedUnderTheOpenNoteMarksItDeleted() async throws {
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Sub"), withIntermediateDirectories: true)
        try Data("gamma\n".utf8).write(to: root.appendingPathComponent("Sub/C.md"))
        await model.open(NoteID(relativePath: "Sub/C.md"))
        await model.stopWatching()
        editor.sent = []
        try FileManager.default.removeItem(at: root.appendingPathComponent("Sub"))
        await changed("Sub")
        XCTAssertEqual(pageMessages, [.markDeleted(MarkDeleted(id: NoteID(relativePath: "Sub/C.md")))])
    }

    func testANoteRenamedOutsideIsFollowed() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        editor.sent = []
        try FileManager.default.moveItem(at: root.appendingPathComponent("A.md"), to: root.appendingPathComponent("Renamed.md"))
        await model.apply(FolderEvents(paths: ["A.md", "Renamed.md"].map { root.appendingPathComponent($0).path }, rescan: false))
        XCTAssertEqual(pageMessages, [.noteMoved(NoteMoved(from: NoteID(relativePath: "A.md"), to: NoteID(relativePath: "Renamed.md")))])
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Renamed.md"))
        await model.save(Save(id: NoteID(relativePath: "Renamed.md"), epoch: model.epoch, version: 1, text: "alpha renamed\n"))
        XCTAssertEqual(try text("Renamed.md"), "alpha renamed\n")
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("A.md").path))
    }

    /// A save replaces the file, which gives it a new inode, so the store must track that one.
    func testARenameAfterASaveIsFollowed() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        await model.save(Save(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha saved\n"))
        editor.sent = []
        try FileManager.default.moveItem(at: root.appendingPathComponent("A.md"), to: root.appendingPathComponent("Renamed.md"))
        await model.apply(FolderEvents(paths: ["A.md", "Renamed.md"].map { root.appendingPathComponent($0).path }, rescan: false))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Renamed.md"))
    }

    func testARescanNoticesTheOpenNoteIsGone() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        editor.sent = []
        try FileManager.default.removeItem(at: root.appendingPathComponent("A.md"))
        await model.apply(FolderEvents(paths: [], rescan: true))
        XCTAssertEqual(pageMessages, [.markDeleted(MarkDeleted(id: NoteID(relativePath: "A.md")))])
    }

    func testARenameSplitAcrossDeliveriesIsFollowed() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        editor.sent = []
        try FileManager.default.moveItem(at: root.appendingPathComponent("A.md"), to: root.appendingPathComponent("Renamed.md"))
        await changed("A.md")
        await changed("Renamed.md")
        XCTAssertEqual(pageMessages, [
            .markDeleted(MarkDeleted(id: NoteID(relativePath: "A.md"))),
            .noteMoved(NoteMoved(from: NoteID(relativePath: "A.md"), to: NoteID(relativePath: "Renamed.md"))),
        ])
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Renamed.md"))
    }

    /// M4-P0-2: the user can open another note while a delivery waits on the store.
    func testOpeningAnotherNoteWhileARenameIsFollowedKeepsThatNote() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        try FileManager.default.moveItem(at: root.appendingPathComponent("A.md"), to: root.appendingPathComponent("Renamed.md"))
        model.whileDelivering = { step in
            guard step == .lookedForRename else { return }
            self.model.whileDelivering = nil
            await self.model.open(NoteID(relativePath: "B.md"))
        }
        await model.apply(FolderEvents(paths: ["A.md", "Renamed.md"].map { root.appendingPathComponent($0).path }, rescan: false))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"), "the note the user opened stays open")
        let result = await model.save(Save(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 1, text: "beta typed\n"))
        XCTAssertEqual(result, SaveResult(outcome: .written))
        XCTAssertEqual(try text("B.md"), "beta typed\n")
    }

    func testOpeningAnotherNoteWhileADeleteIsHandledLeavesThatNoteUnmarked() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        try FileManager.default.removeItem(at: root.appendingPathComponent("A.md"))
        model.whileDelivering = { step in
            guard step == .lookedForRename else { return }
            self.model.whileDelivering = nil
            await self.model.open(NoteID(relativePath: "B.md"))
        }
        editor.sent = []
        await changed("A.md")
        XCTAssertEqual(shownKinds.last, "openDocument B.md", "nothing marks B deleted after it opened")
    }

    func testOpeningAnotherNoteWhileAnOutsideEditIsReadLeavesTheEditorOnIt() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        try Data("alpha from vim\n".utf8).write(to: root.appendingPathComponent("A.md"))
        model.whileDelivering = { step in
            guard step == .readOutsideEdit else { return }
            self.model.whileDelivering = nil
            await self.model.open(NoteID(relativePath: "B.md"))
        }
        editor.sent = []
        await changed("A.md")
        XCTAssertEqual(shownKinds.last, "openDocument B.md", "A's outside edit is not sent over B")
    }

    /// Putting a note back from the Trash keeps its inode, so the old path is not a rename target.
    func testANoteMovedAwayAndBackKeepsItsNameAndBase() async throws {
        let time = conflictTime
        model.now = { time }
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        editor.sent = []
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".Trash"), withIntermediateDirectories: true)
        try FileManager.default.moveItem(at: root.appendingPathComponent("A.md"), to: root.appendingPathComponent(".Trash/A.md"))
        await changed("A.md")
        try FileManager.default.moveItem(at: root.appendingPathComponent(".Trash/A.md"), to: root.appendingPathComponent("A.md"))
        await model.apply(FolderEvents(paths: [], rescan: true))
        let a = NoteID(relativePath: "A.md")
        XCTAssertEqual(pageMessages, [.markDeleted(MarkDeleted(id: a)), .markRestored(MarkRestored(id: a))])
        await model.save(Save(id: a, epoch: model.epoch, version: 1, text: "alpha typed\n"))
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("A (conflict 2026-10-26 1716).md").path), "the base survived, so the save makes no copy")
    }

    /// M4-P1-3: a page that shows another note gets no copy of a note it never held.
    func testAnOutsideEditRefusedForAnotherNoteMakesNoCopy() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        let time = conflictTime
        model.now = { time }
        editor.applies = false
        editor.refusal = .otherNote
        editor.sent = []
        try Data("alpha from vim\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await changed("A.md")
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("A (conflict 2026-10-26 1716).md").path), "no copy")
        XCTAssertEqual(pageMessages, [.applyExternalText(ApplyExternalText(id: NoteID(relativePath: "A.md"), text: "alpha from vim\n"))])
    }

    func testOpeningAnotherNoteWhileAnOutsideEditIsSentMakesOneCopy() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        let time = conflictTime
        model.now = { time }
        editor.applies = false
        editor.flushReply = FlushResult(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha typed here\n")
        editor.whileApplying = { await self.model.open(NoteID(relativePath: "B.md")) }
        try Data("alpha from vim\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await changed("A.md")
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("A (conflict 2026-10-26 1716 2).md").path), "the save that left A already kept the outside edit")
        XCTAssertEqual(try text("A (conflict 2026-10-26 1716).md"), "alpha from vim\n")
        XCTAssertEqual(try text("A.md"), "alpha typed here\n")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"))
        XCTAssertEqual(shownKinds.last, "openDocument B.md")
    }

    /// M4-P2-3: the page posts a save under the old name just before it hears of the rename.
    func testASaveUnderTheOldNameAfterAFollowedRenameIsWrittenUnderTheNewName() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        try FileManager.default.moveItem(at: root.appendingPathComponent("A.md"), to: root.appendingPathComponent("Renamed.md"))
        await model.apply(FolderEvents(paths: ["A.md", "Renamed.md"].map { root.appendingPathComponent($0).path }, rescan: false))
        let result = await model.save(Save(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha typed\n"))
        XCTAssertEqual(result, SaveResult(outcome: .written))
        XCTAssertEqual(try text("Renamed.md"), "alpha typed\n")
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("A.md").path), "the old name stays gone")
    }

    /// M4-P2-1: a rescan that finds the deleted note again clears the deleted state.
    func testARescanThatFindsTheDeletedNoteClearsDeletedOnDisk() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        editor.sent = []
        try FileManager.default.removeItem(at: root.appendingPathComponent("A.md"))
        await changed("A.md")
        try Data("alpha\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await model.apply(FolderEvents(paths: [], rescan: true))
        try FileManager.default.removeItem(at: root.appendingPathComponent("A.md"))
        await changed("A.md")
        let a = NoteID(relativePath: "A.md")
        XCTAssertEqual(pageMessages, [.markDeleted(MarkDeleted(id: a)), .markRestored(MarkRestored(id: a)), .markDeleted(MarkDeleted(id: a))])
    }

    func testANoteThatComesBackWithTheSameBytesClearsDeletedOnDisk() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.stopWatching()
        editor.sent = []
        try FileManager.default.removeItem(at: root.appendingPathComponent("A.md"))
        await changed("A.md")
        try Data("alpha\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await changed("A.md")
        let a = NoteID(relativePath: "A.md")
        XCTAssertEqual(pageMessages, [.markDeleted(MarkDeleted(id: a)), .markRestored(MarkRestored(id: a))])
    }

    /// M4-P3-2: a delivery that finishes after a folder switch leaves the new folder alone.
    private func deliverWhileSwitchingFolders(rescan: Bool) async throws {
        await model.stopWatching()
        let other = FileManager.default.temporaryDirectory.appendingPathComponent("AppModelTests-other-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        try Data("other\n".utf8).write(to: other.appendingPathComponent("Other.md"))
        try Data("gamma\n".utf8).write(to: root.appendingPathComponent("C.md"))
        model.whileDelivering = { step in
            guard step == .indexed else { return }
            self.model.whileDelivering = nil
            try? await self.model.choose(other, remember: false)
            await self.model.stopWatching()
            self.editor.sent = []
        }
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("C.md").path], rescan: rescan))
        XCTAssertEqual(model.notes.map(\.id.relativePath), ["Other.md"], "the list holds the new folder's notes")
        XCTAssertEqual(shownKinds.filter { $0.hasPrefix("markDeleted") }, [], "the new folder's open note is not marked deleted")
    }

    func testADeltaThatFinishesAfterAFolderSwitchLeavesTheNewFolderAlone() async throws {
        try await deliverWhileSwitchingFolders(rescan: false)
    }

    func testARescanThatFinishesAfterAFolderSwitchLeavesTheNewFolderAlone() async throws {
        try await deliverWhileSwitchingFolders(rescan: true)
    }

    /// A note still in iCloud shows as loading, read-only, and opens with its text once the file lands.
    func testAnICloudNoteOpensAsLoadingThenWithItsTextOnceItArrives() async throws {
        await model.stopWatching()
        let plist = try PropertyListSerialization.data(fromPropertyList: ["NSURLNameKey": "Plan.md", "NSURLFileSizeKey": 10], format: .binary, options: 0)
        try plist.write(to: root.appendingPathComponent(".Plan.md.icloud"))
        await changed(".Plan.md.icloud")
        XCTAssertTrue(model.results.contains { $0.id == NoteID(relativePath: "Plan.md") && $0.isPlaceholder })
        editor.sent = []
        await model.open(NoteID(relativePath: "Plan.md"))
        XCTAssertEqual(pageMessages.last, .openDocument(OpenDocument(id: NoteID(relativePath: "Plan.md"), epoch: model.epoch, text: "", profile: .all, readOnly: "Margin is downloading this note from iCloud.")))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Plan.md"))

        try Data("plan text\n".utf8).write(to: root.appendingPathComponent("Plan.md"))
        try FileManager.default.removeItem(at: root.appendingPathComponent(".Plan.md.icloud"))
        await model.apply(FolderEvents(paths: [".Plan.md.icloud", "Plan.md"].map { root.appendingPathComponent($0).path }, rescan: false))
        XCTAssertEqual(pageMessages.last, .openDocument(OpenDocument(id: NoteID(relativePath: "Plan.md"), epoch: model.epoch, text: "plan text\n", profile: .all)))
        XCTAssertFalse(model.results.contains { $0.isPlaceholder })
    }

    /// M4-P2-4: a download iCloud refused never arrives, so the banner must not promise it.
    func testAnICloudNoteWhoseDownloadIsRefusedSaysSo() async throws {
        await model.stopWatching()
        model.startDownload = { _ in throw CocoaError(.fileWriteUnknown) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        let plist = try PropertyListSerialization.data(fromPropertyList: ["NSURLNameKey": "Plan.md", "NSURLFileSizeKey": 10], format: .binary, options: 0)
        try plist.write(to: root.appendingPathComponent(".Plan.md.icloud"))
        await changed(".Plan.md.icloud")
        editor.sent = []
        await model.open(NoteID(relativePath: "Plan.md"))
        XCTAssertEqual(pageMessages.last, .openDocument(OpenDocument(id: NoteID(relativePath: "Plan.md"), epoch: model.epoch, text: "", profile: .all, readOnly: "iCloud would not download this note.")))
    }

    /// M41.F4: a dataless note fills in where it is, which may bring no folder event, so Margin
    /// looks for it while the banner shows. The watcher is stopped, so only that look can open it.
    func testADatalessNoteOpensOnceItsFileIsHereWithNoFolderEvent() async throws {
        await model.stopWatching()
        let cloud = Held(true)
        model.isDataless = { cloud.value && $0.lastPathComponent == "A.md" }
        model.downloadCheck = .milliseconds(20)
        try await model.choose(root, remember: false)
        await model.stopWatching()
        editor.sent = []
        await model.open(NoteID(relativePath: "A.md"))
        XCTAssertEqual(pageMessages.last, .openDocument(OpenDocument(id: NoteID(relativePath: "A.md"), epoch: model.epoch, text: "", profile: .all, readOnly: "Margin is downloading this note from iCloud.")))
        // Five looks, and another note's change, while the file is still in iCloud open nothing again.
        try await Task.sleep(for: .milliseconds(100))
        await changed("B.md")
        XCTAssertEqual(pageMessages.filter { if case .openDocument = $0 { true } else { false } }.count, 1)
        cloud.value = false
        await waitUntil { self.pageMessages.last == .openDocument(OpenDocument(id: NoteID(relativePath: "A.md"), epoch: self.model.epoch, text: "alpha\n", profile: .all)) }
        XCTAssertEqual(model.openNote, NoteID(relativePath: "A.md"))
    }

    /// iCloud taking a note back changes its file, so the watcher reports it. Search still finds its words.
    func testANoteICloudTakesBackIsStillFoundByItsWords() async throws {
        await model.stopWatching()
        let cloud = Held(false)
        model.isDataless = { cloud.value && $0.lastPathComponent == "A.md" }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        cloud.value = true
        await changed("A.md")
        await model.search("alpha")
        XCTAssertEqual(model.results.map(\.id.relativePath), ["A.md"])
    }

    /// A note made on another Mac can come in dataless. It is listed and found by its title until it is here.
    func testANoteThatComesInDatalessIsListedByItsTitle() async throws {
        await model.stopWatching()
        model.isDataless = { $0.lastPathComponent == "Gamma.md" }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        try Data("delta\n".utf8).write(to: root.appendingPathComponent("Gamma.md"))
        await changed("Gamma.md")
        await model.search("gamma")
        XCTAssertEqual(model.results.map(\.id.relativePath), ["Gamma.md"])
        await model.search("delta")
        XCTAssertEqual(model.results.map(\.id.relativePath), [], "its text is not read until it is here")
    }

    /// M41.4: each note a chat's list names goes as the folder's rules let it. A note kept out stays,
    /// a protected passage goes as a placeholder, and a folder is each note in it.
    func testAChatsListSendsWhatTheRulesLetThrough() async throws {
        await model.stopWatching()
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Harbour"), withIntermediateDirectories: true)
        try Data("Forty metres.\n<!-- margin:protect -->Gate code 4411<!-- /margin:protect -->\n".utf8).write(to: root.appendingPathComponent("Harbour/Pier.md"))
        try Data("---\nai: false\n---\nThe key is under the mat.\n".utf8).write(to: root.appendingPathComponent("Harbour/Keys.md"))
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Shut"), withIntermediateDirectories: true)
        try Data("---\nai: false\n---\nDiary.\n".utf8).write(to: root.appendingPathComponent("Shut/Diary.md"))
        try Data("---\nai: false\n---\nPIN 1234.\n".utf8).write(to: root.appendingPathComponent("Private.md"))
        try await model.choose(root, remember: false)
        await model.stopWatching()
        let (rows, notes) = await model.chatAdditions(["Harbour/", "Private.md", "A.md", "Shut/", "Gone.md", "Empty/"])
        XCTAssertEqual(rows, [
            ChatAddition(path: "Harbour/", words: 3, notes: 1, keptOut: 1),
            ChatAddition(path: "Private.md", words: 0, notes: 0, keptOut: 1, problem: "This note says ai: false, so it stays out of AI."),
            ChatAddition(path: "A.md", words: 1, notes: 1, keptOut: 0),
            ChatAddition(path: "Shut/", words: 0, notes: 0, keptOut: 1, problem: "Each note in Shut/ is kept out of AI."),
            ChatAddition(path: "Gone.md", words: 0, notes: 0, keptOut: 0, problem: "Margin has no such note."),
            ChatAddition(path: "Empty/", words: 0, notes: 0, keptOut: 0, problem: "No notes are in Empty/."),
        ])
        XCTAssertEqual(notes, [AIContextNote(title: "Harbour/Pier.md", text: "Forty metres.\n(protected)\n", note: NoteID(relativePath: "Harbour/Pier.md")), AIContextNote(title: "A.md", text: "alpha\n", note: NoteID(relativePath: "A.md"))])
    }

    /// M41.4: with the open note taken off the list, a kept-out open note does not stop the turn,
    /// and the folder's instructions still go first.
    func testAChatTurnWithoutTheOpenNoteSendsTheInstructionsAndTheList() async throws {
        await model.stopWatching()
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        try Data("Use metres.\n".utf8).write(to: root.appendingPathComponent(".margin/ai.md"))
        try Data("---\nai: false\n---\nbeta\n".utf8).write(to: root.appendingPathComponent("B.md"))
        let open = model.openNote
        let withNote = await model.chatPreparation(note: open, adds: ["A.md"])
        let without = await model.chatPreparation(note: nil, adds: ["A.md"])
        XCTAssertEqual(open, NoteID(relativePath: "B.md"))
        XCTAssertEqual(withNote, .refused("This note says ai: false, so it stays out of AI."))
        XCTAssertEqual(without, .ready([AIContextNote(title: "Project instructions", text: "Use metres.\n"), AIContextNote(title: "A.md", text: "alpha\n", note: NoteID(relativePath: "A.md"))]))
    }

    /// M41.6: an image of a sentence drawn as a scan shows it, saved as a PNG under the notes folder.
    private func drawnScan(_ path: String, _ words: String) throws {
        let context = try XCTUnwrap(CGContext(data: nil, width: 1400, height: 300, bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue))
        context.setFillColor(CGColor(gray: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: 1400, height: 300))
        NSGraphicsContext.current = NSGraphicsContext(cgContext: context, flipped: false)
        (words as NSString).draw(at: NSPoint(x: 60, y: 200), withAttributes: [.font: NSFont.systemFont(ofSize: 30), .foregroundColor: NSColor.black])
        (words as NSString).draw(at: NSPoint(x: 60, y: 120), withAttributes: [.font: NSFont.systemFont(ofSize: 30), .foregroundColor: NSColor.black])
        NSGraphicsContext.current = nil
        let file = root.appendingPathComponent(path)
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try XCTUnwrap(NSBitmapImageRep(cgImage: try XCTUnwrap(context.makeImage())).representation(using: .png, properties: [:])).write(to: file)
    }

    func testRecognizeTextReadsTheImageANoteLinksBesideIt() async throws {
        await model.stopWatching()
        try drawnScan("attachments/Pier scan.png", "The pier runs forty metres from the wall.")
        let read = await model.recognizeText(note: NoteID(relativePath: "A.md"), path: "attachments/Pier%20scan.png")
        // Vision reads the first of the two lines as the title, which Recognize Text writes in bold.
        XCTAssertEqual(read, TextRecognized(markdown: "**The pier runs forty metres from the wall.**\n\nThe pier runs forty metres from the wall."))
    }

    func testRecognizeTextReadsOnlyImagesAndPDFsInTheNotesFolderThatAreHere() async throws {
        await model.stopWatching()
        try drawnScan("Pier.png", "The pier runs forty metres from the wall.")
        let outside = await model.recognizeText(note: NoteID(relativePath: "A.md"), path: "../Pier.png")
        let note = await model.recognizeText(note: NoteID(relativePath: "A.md"), path: "B.md")
        let missing = await model.recognizeText(note: NoteID(relativePath: "A.md"), path: "attachments/Gone.png")
        XCTAssertEqual(outside, TextRecognized(problem: "Recognize Text reads only files in the notes folder."))
        XCTAssertEqual(note, TextRecognized(problem: "Recognize Text reads images and PDFs."))
        XCTAssertEqual(missing, TextRecognized(problem: "Margin has no file at attachments/Gone.png."))
        let held = root.appendingPathComponent("Pier.png").standardizedFileURL.path
        model.isDataless = { $0.standardizedFileURL.path == held }
        let asked = LockedList<String>()
        model.startDownload = { asked.append($0.lastPathComponent) }
        let downloading = await model.recognizeText(note: NoteID(relativePath: "A.md"), path: "Pier.png")
        XCTAssertEqual(downloading, TextRecognized(problem: "Pier.png is still downloading from iCloud."))
        XCTAssertEqual(asked.items, ["Pier.png"])
    }

    /// M24.52 and M24.521: Format Code Blocks gets the .editorconfig files and the nearest Prettier config for a listed note, and none for another.
    func testFormatConfigsCarryTheNearestPrettierConfig() async throws {
        await model.stopWatching()
        try Data("[*]\nindent_size = 2\n".utf8).write(to: root.appendingPathComponent(".editorconfig"))
        try Data("semi: false\n".utf8).write(to: root.appendingPathComponent(".prettierrc"))
        let found = model.editorConfigs(for: NoteID(relativePath: "A.md"))
        XCTAssertEqual(found.files.first, FoundEditorConfig(text: "[*]\nindent_size = 2\n", folder: ""))
        XCTAssertEqual(found.prettier, FoundPrettierConfig(name: ".prettierrc", text: "semi: false\n", folder: ""))
        XCTAssertEqual(model.editorConfigs(for: NoteID(relativePath: "Gone.md")), EditorConfigs(files: []))
    }

    /// M41.5: Save Chat as Note writes the chat into the notes folder turn by turn, under its title,
    /// and leaves the open note open.
    func testSavingAChatWritesItAsANoteTurnByTurn() async throws {
        await model.stopWatching()
        let chat = Chat(id: UUID(), title: "How deep is the pier?", updated: Date(timeIntervalSince1970: 5_000), turns: [
            ChatTurn(role: .user, text: "How deep is the pier?"),
            ChatTurn(role: .assistant, text: "Four metres [[Pier#Depth]] \"four metres at the end\".\n\n- three at low tide", notes: ["Pier.md"]),
        ])
        let first = await model.saveChat(chat)
        let second = await model.saveChat(chat)
        XCTAssertEqual(first, ChatSaved(title: "How deep is the pier?"))
        XCTAssertEqual(second, ChatSaved(title: "How deep is the pier? 2"))
        XCTAssertEqual(try text("How deep is the pier?.md"), "# How deep is the pier?\n\n**You:**\n\nHow deep is the pier?\n\n**Margin:**\n\nFour metres [[Pier#Depth]] \"four metres at the end\".\n\n- three at low tide\n")
        XCTAssertEqual(model.openNote?.relativePath, "B.md", "the open note stays open")
        XCTAssertEqual(model.notes.map(\.id.relativePath).sorted(), ["A.md", "B.md", "How deep is the pier? 2.md", "How deep is the pier?.md"])
    }

    func testAChatWithNoTurnsOrNoChatAtAllIsNotSaved() async throws {
        await model.stopWatching()
        let empty = await model.saveChat(Chat(id: UUID(), title: "Empty", updated: Date(), turns: []))
        let missing = await model.saveChat(nil)
        XCTAssertEqual(empty, ChatSaved(problem: "This chat has no turns to save yet."))
        XCTAssertEqual(missing, ChatSaved(problem: "Margin could not find that chat."))
        XCTAssertEqual(model.notes.map(\.id.relativePath).sorted(), ["A.md", "B.md"])
    }

    /// M41.F5: a PDF template still in iCloud waits on its download, so an export reads it off the main actor.
    func testAnExportReadsItsTemplateOffTheMainActor() async throws {
        try Data("---\ntemplate: Report\n---\nbody\n".utf8).write(to: root.appendingPathComponent("Report.md"))
        let onMain = Held<Bool?>(nil)
        model.readExportTemplate = { name, _ in
            onMain.value = Thread.isMainThread
            return name == "Report" ? "h1 { color: black; }" : ""
        }
        let marks = await model.pageMarks(for: NoteID(relativePath: "Report.md"), title: "Report")
        XCTAssertEqual(marks.css, "h1 { color: black; }")
        XCTAssertEqual(onMain.value, false)
    }

    func testOpeningANoteFromASearchHighlightsTheSearchTerms() async throws {
        await model.search("alph \"Be ta\"")
        editor.sent = []
        await model.open(NoteID(relativePath: "A.md"))
        XCTAssertEqual(pageMessages.last, .openDocument(OpenDocument(id: NoteID(relativePath: "A.md"), epoch: model.epoch, text: "alpha\n", profile: .all, highlightTerms: ["alph", "be ta"])))
    }

    /// M24.191: the page highlights words, so a pattern stays out of the terms it gets.
    func testOpeningANoteFromAPatternSearchHighlightsItsWordsAlone() async throws {
        await model.search("/alp+/ alph")
        editor.sent = []
        await model.open(NoteID(relativePath: "A.md"))
        XCTAssertEqual(pageMessages.last, .openDocument(OpenDocument(id: NoteID(relativePath: "A.md"), epoch: model.epoch, text: "alpha\n", profile: .all, highlightTerms: ["alph"])))
    }

    func testAPatternThatDoesNotCompileLeavesNoResultsAndAProblemForTheList() async throws {
        await model.search("/(/")
        XCTAssertEqual(model.results, [])
        XCTAssertEqual(model.searchProblem, .invalidPattern)
        await model.search("/alp+/")
        XCTAssertEqual(model.results.map(\.id.relativePath), ["A.md"])
        XCTAssertNil(model.searchProblem)
    }

    func testTheListSaysWhenTheSearchsPatternDoesNotCompile() async throws {
        let field = NSSearchField()
        let list = NoteListController()
        connectSearch(model: model, field: field, list: list)
        field.stringValue = "/(/"
        field.sendAction(field.action, to: field.target)
        await waitUntil { list.items == [.noMatch("Invalid pattern"), .create("/(/")] }
        XCTAssertEqual(list.items, [.noMatch("Invalid pattern"), .create("/(/")])
    }

    func testCreatingANoteWritesItEmptyAndOpensIt() async throws {
        editor.sent = []
        await model.create(title: "Plans")
        XCTAssertEqual(try text("Plans.md"), "")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Plans.md"))
        XCTAssertEqual(pageMessages.last, .openDocument(OpenDocument(id: NoteID(relativePath: "Plans.md"), epoch: model.epoch, text: "", profile: .all)))
    }

    /// M24.17: a tab can hold a note that is not open, so the page hears of every rename Margin makes.
    func testRenamingANoteThatIsNotOpenTellsThePageAndLeavesTheOpenNote() async throws {
        try Data("alpha\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await model.stopWatching()
        let open = model.openNote
        let renamed = await model.rename(NoteID(relativePath: "A.md"), to: "Alpha")
        XCTAssertEqual(renamed?.to, NoteID(relativePath: "Alpha.md"))
        XCTAssertEqual(model.openNote, open)
        XCTAssertNotEqual(open, NoteID(relativePath: "A.md"))
        XCTAssertEqual(pageMessages.filter { $0 != .flush }, [.noteMoved(NoteMoved(from: NoteID(relativePath: "A.md"), to: NoteID(relativePath: "Alpha.md")))])
    }

    func testRenamingTheOpenNoteFollowsItAndCountsLinksWithoutChangingThem() async throws {
        try Data("[[B]] and [b](B.md)\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await model.stopWatching()
        let renamed = await model.rename(NoteID(relativePath: "B.md"), to: "Beta")
        XCTAssertEqual(renamed, AppModel.Renamed(from: NoteID(relativePath: "B.md"), to: NoteID(relativePath: "Beta.md"), links: 2, notes: 1))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Beta.md"))
        XCTAssertEqual(pageMessages.filter { $0 != .flush }, [.noteMoved(NoteMoved(from: NoteID(relativePath: "B.md"), to: NoteID(relativePath: "Beta.md")))])
        XCTAssertEqual(model.notes.map(\.id.relativePath).sorted(), ["A.md", "Beta.md"])
        XCTAssertEqual(try text("Beta.md"), "beta\n")
        XCTAssertEqual(try text("A.md"), "[[B]] and [b](B.md)\n", "links change only when the user says so")
        let unchanged = await model.rename(NoteID(relativePath: "A.md"), to: " A ")
        XCTAssertNil(unchanged, "a title that makes the same name renames nothing")
    }

    /// B.md, the open note, as the page holds it, with the heading's "Goals" between offsets 17 and
    /// 22. It mentions its own title, so the store would read it if it did not skip the open note.
    private let headingPage = "see [[#Goals]]\n# Goals\nby B\n"

    func testRenamingAHeadingAsksWithItsLinksThenRewritesThemAndAnswersTheOpenNotesEdits() async throws {
        await model.stopWatching()
        try Data("[[B#Goals]] and [g](B.md#goals) and [[B#Other]]\n".utf8).write(to: root.appendingPathComponent("A.md"))
        try Data(headingPage.utf8).write(to: root.appendingPathComponent("B.md"))
        var asked: [AppModel.HeadingQuestion] = []
        let reply = await model.renameHeading(RenameHeading(id: NoteID(relativePath: "B.md"), epoch: model.epoch, text: headingPage, from: 17, to: 22)) { question in
            asked.append(question)
            return AppModel.HeadingAnswer(name: " Aims ", updateLinks: true)
        }
        XCTAssertEqual(asked, [AppModel.HeadingQuestion(heading: "Goals", links: 3, notes: 2)])
        XCTAssertEqual(reply, HeadingRenamed(edits: [HeadingRewrite.Edit(from: 7, to: 12, insert: "Aims"), HeadingRewrite.Edit(from: 17, to: 22, insert: "Aims")]), "in order, as the page makes them")
        XCTAssertEqual(try text("A.md"), "[[B#Aims]] and [g](B.md#aims) and [[B#Other]]\n")
        XCTAssertEqual(try text("B.md"), headingPage, "the open note changes through the page, which saves it")
    }

    func testRenamingOnlyTheHeadingLeavesItsLinksAlone() async throws {
        try Data("[[B#Goals]]\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await model.stopWatching()
        let reply = await model.renameHeading(RenameHeading(id: NoteID(relativePath: "B.md"), epoch: model.epoch, text: headingPage, from: 17, to: 22)) { _ in
            AppModel.HeadingAnswer(name: "Aims", updateLinks: false)
        }
        XCTAssertEqual(reply, HeadingRenamed(edits: [HeadingRewrite.Edit(from: 17, to: 22, insert: "Aims")]))
        XCTAssertEqual(try text("A.md"), "[[B#Goals]]\n")
    }

    /// M16.F2: a wikilink cannot hold | or brackets, so such a name renames the heading alone.
    func testAHeadingNameALinkCannotHoldRenamesTheHeadingAlone() async throws {
        await model.stopWatching()
        try Data("[[B#Goals]] and [g](B.md#goals)\n".utf8).write(to: root.appendingPathComponent("A.md"))
        for name in ["Q | A", "Notes [draft]"] {
            editor.sent = []
            let reply = await model.renameHeading(RenameHeading(id: NoteID(relativePath: "B.md"), epoch: model.epoch, text: headingPage, from: 17, to: 22)) { _ in
                AppModel.HeadingAnswer(name: name, updateLinks: true)
            }
            XCTAssertEqual(reply, HeadingRenamed(edits: [HeadingRewrite.Edit(from: 17, to: 22, insert: name)]), name)
            XCTAssertEqual(try text("A.md"), "[[B#Goals]] and [g](B.md#goals)\n", name)
            XCTAssertEqual(editor.sent, [.notice(Notice(text: "Renamed the heading only, since a link cannot hold | or brackets."))], name)
        }
    }

    func testALinkingNoteChangedBeforeTheWriteKeepsItsLinksAndIsReported() async throws {
        await model.stopWatching()
        try Data("[[B#Goals]]\n".utf8).write(to: root.appendingPathComponent("A.md"))
        model.whileDelivering = { [self] step in
            guard step == .headingLinksRead else { return }
            try? Data("[[B#Goals]] edited\n".utf8).write(to: root.appendingPathComponent("A.md"))
        }
        editor.sent = []
        _ = await model.renameHeading(RenameHeading(id: NoteID(relativePath: "B.md"), epoch: model.epoch, text: headingPage, from: 17, to: 22)) { _ in
            AppModel.HeadingAnswer(name: "Aims", updateLinks: true)
        }
        XCTAssertEqual(try text("A.md"), "[[B#Goals]] edited\n", "the newer text stays")
        let notices = editor.sent.filter { if case .notice = $0 { true } else { false } }
        XCTAssertEqual(notices, [.notice(Notice(text: "1 note changed on disk meanwhile and still links to \"Goals\"."))])
    }

    func testAHeadingRenameThatIsCancelledUnchangedOrStaleChangesNothing() async throws {
        try Data("[[B#Goals]]\n".utf8).write(to: root.appendingPathComponent("A.md"))
        await model.stopWatching()
        let request = RenameHeading(id: NoteID(relativePath: "B.md"), epoch: model.epoch, text: headingPage, from: 17, to: 22)
        let cancelled = await model.renameHeading(request) { _ in nil }
        let same = await model.renameHeading(request) { _ in AppModel.HeadingAnswer(name: "Goals", updateLinks: true) }
        let blank = await model.renameHeading(request) { _ in AppModel.HeadingAnswer(name: "  ", updateLinks: true) }
        let lines = await model.renameHeading(request) { _ in AppModel.HeadingAnswer(name: "Ai\nms", updateLinks: true) }
        var asked = 0
        var stale = request
        stale.epoch += 1
        let old = await model.renameHeading(stale) { _ in
            asked += 1
            return AppModel.HeadingAnswer(name: "Aims", updateLinks: true)
        }
        var other = request
        other.id = NoteID(relativePath: "A.md")
        let elsewhere = await model.renameHeading(other) { _ in
            asked += 1
            return AppModel.HeadingAnswer(name: "Aims", updateLinks: true)
        }
        XCTAssertEqual([cancelled, same, blank, lines, old, elsewhere], Array(repeating: HeadingRenamed(edits: []), count: 6))
        XCTAssertEqual(asked, 0, "a request for another opening asks nothing")
        XCTAssertEqual(try text("A.md"), "[[B#Goals]]\n")
    }

    /// B.md, the open note, as the page holds it, with the table's name between offsets 20 and 25.
    private let schemaPage = "```sql\nCREATE TABLE users (id uuid);\n```\n"
    /// A note that names the table between offsets 52 and 57.
    private let ordersNote = "```sql\nCREATE TABLE orders (user_id uuid REFERENCES users (id));\n```\n"
    private let inOpenNote = NoteRenameEdits(id: NoteID(relativePath: "B.md"), changes: [HeadingRewrite.Edit(from: 20, to: 25, insert: "people")], count: 1)
    private let inOrders = NoteRenameEdits(id: NoteID(relativePath: "A.md"), changes: [HeadingRewrite.Edit(from: 52, to: 57, insert: "people")], count: 1)
    /// A note that names the table twice, between offsets 19 and 24 and between 61 and 66.
    private let indexNote = "```sql\nALTER TABLE users ADD COLUMN x int;\nCREATE INDEX i ON users (x);\n```\n"

    private func tableRename(to name: String = "people") -> RenameSchemaName {
        RenameSchemaName(id: NoteID(relativePath: "B.md"), epoch: model.epoch, text: schemaPage, kind: .table, table: "users", from: "users", to: name)
    }

    /// Writes notes and delivers the change, so the index holds them as it does after the watcher's delivery.
    private func write(_ notes: [String: String]) async throws {
        for (name, text) in notes { try Data(text.utf8).write(to: root.appendingPathComponent(name)) }
        await model.apply(FolderEvents(paths: notes.keys.sorted().map { root.appendingPathComponent($0).path }, rescan: false))
    }

    private var plansAsked: [PlanSchemaRename] { editor.sent.compactMap { if case .planSchemaRename(let asked) = $0 { asked } else { nil } } }

    func testRenamingATableShowsTheCountInOtherNotesThenWritesThemAndAnswersTheOpenNotesEdits() async throws {
        await model.stopWatching()
        // The open note is on disk with the name too, as a saved note is, and an older text than the page's.
        try await write(["A.md": ordersNote, "B.md": "users, saved\n", "C.md": "I met some Users today.\n", "D.md": "nothing to rename\n", "E.md": indexNote])
        let inIndexNote = NoteRenameEdits(id: NoteID(relativePath: "E.md"), changes: [HeadingRewrite.Edit(from: 19, to: 24, insert: "people"), HeadingRewrite.Edit(from: 61, to: 66, insert: "people")], count: 2)
        editor.renamePlan = SchemaRenamePlan(edits: [inOpenNote, inOrders, inIndexNote])
        editor.sent = []
        var asked: [AppModel.SchemaRenameQuestion] = []
        let reply = await model.renameSchemaName(tableRename(to: " people ")) { question in
            asked.append(question)
            return .update
        }
        XCTAssertEqual(plansAsked, [PlanSchemaRename(kind: .table, table: "users", from: "users", to: "people", notes: [
            RenameNote(id: NoteID(relativePath: "B.md"), text: schemaPage),
            RenameNote(id: NoteID(relativePath: "A.md"), text: ordersNote),
            RenameNote(id: NoteID(relativePath: "C.md"), text: "I met some Users today.\n"),
            RenameNote(id: NoteID(relativePath: "E.md"), text: indexNote),
        ])], "the open note once, as the page holds it, then each other note that holds the word, by path, and no note without it")
        XCTAssertEqual(asked, [AppModel.SchemaRenameQuestion(kind: .table, from: "users", to: "people", references: 3, notes: 2)])
        XCTAssertEqual(reply, SchemaNameRenamed(edits: [HeadingRewrite.Edit(from: 20, to: 25, insert: "people")]))
        XCTAssertEqual(try text("A.md"), "```sql\nCREATE TABLE orders (user_id uuid REFERENCES people (id));\n```\n")
        XCTAssertEqual(try text("E.md"), "```sql\nALTER TABLE people ADD COLUMN x int;\nCREATE INDEX i ON people (x);\n```\n")
        XCTAssertEqual(try text("C.md"), "I met some Users today.\n", "a note the plan leaves out stays")
        XCTAssertEqual(try text("B.md"), "users, saved\n", "the open note changes through the page, which saves it")
        let indexed = await model.index.notes(holding: ["people"])
        XCTAssertEqual(indexed, [NoteID(relativePath: "A.md"), NoteID(relativePath: "E.md")], "the index reads the written notes again")
    }

    /// M22-P2.7: a note whose schema already had a table of the new name got a second one.
    func testANoteThatAlreadyHasTheNewNameIsLeftAsItIsAndTheQuestionSaysSo() async throws {
        await model.stopWatching()
        // The table's name is between offsets 82 and 87, after a people table of its own.
        let peopleNote = "```sql\nCREATE TABLE people (id int);\nCREATE TABLE orders (user_id uuid REFERENCES users (id));\n```\n"
        try await write(["A.md": ordersNote, "C.md": peopleNote])
        let clashing = NoteRenameEdits(id: NoteID(relativePath: "C.md"), changes: [HeadingRewrite.Edit(from: 82, to: 87, insert: "people")], count: 1, clash: true)
        editor.renamePlan = SchemaRenamePlan(edits: [inOpenNote, inOrders, clashing])
        var asked: [AppModel.SchemaRenameQuestion] = []
        _ = await model.renameSchemaName(tableRename()) { question in
            asked.append(question)
            return .update
        }
        XCTAssertEqual(asked, [AppModel.SchemaRenameQuestion(kind: .table, from: "users", to: "people", references: 1, notes: 1, clashes: 1)])
        XCTAssertEqual(try text("C.md"), peopleNote)
        XCTAssertEqual(try text("A.md"), "```sql\nCREATE TABLE orders (user_id uuid REFERENCES people (id));\n```\n")
        XCTAssertEqual(LinkUpdateAlert.text(asked[0]).detail, "1 reference in 1 other note names this table. 1 other note already has a table named \"people\" and stays as it is.")
    }

    /// M22-P2.7: when every other note already has the new name, nothing is asked and a notice says why.
    func testWhenEachOtherNoteAlreadyHasTheNewNameANoticeSaysSo() async throws {
        await model.stopWatching()
        let peopleNote = "```sql\nCREATE TABLE people (id int);\nCREATE TABLE orders (user_id uuid REFERENCES users (id));\n```\n"
        try await write(["C.md": peopleNote])
        editor.renamePlan = SchemaRenamePlan(edits: [inOpenNote, NoteRenameEdits(id: NoteID(relativePath: "C.md"), changes: [HeadingRewrite.Edit(from: 82, to: 87, insert: "people")], count: 1, clash: true)])
        editor.sent = []
        var asked = 0
        let reply = await model.renameSchemaName(tableRename()) { _ in
            asked += 1
            return .update
        }
        XCTAssertEqual(asked, 0)
        XCTAssertEqual(reply, SchemaNameRenamed(edits: [HeadingRewrite.Edit(from: 20, to: 25, insert: "people")]))
        XCTAssertEqual(try text("C.md"), peopleNote)
        XCTAssertEqual(editor.sent.compactMap { if case .notice(let notice) = $0 { notice.text } else { nil } }, ["1 other note already has a table named \"people\", so Margin left it as it was."])
    }

    /// M22-P3.7: a note the index had not read yet was never offered, so it kept the old name.
    func testARenameAcrossNotesReadsANoteTheIndexHasNotReadYet() async throws {
        await model.stopWatching()
        try await write(["A.md": ordersNote])
        await model.index.remove(NoteID(relativePath: "A.md"))
        editor.renamePlan = SchemaRenamePlan(edits: [inOpenNote, inOrders])
        editor.sent = []
        _ = await model.renameSchemaName(tableRename()) { _ in .update }
        XCTAssertEqual(plansAsked.map { $0.notes.map(\.id.relativePath) }, [["B.md", "A.md"]])
        XCTAssertEqual(try text("A.md"), "```sql\nCREATE TABLE orders (user_id uuid REFERENCES people (id));\n```\n")
    }

    func testAColumnRenameReadsOnlyNotesThatHoldBothTheTableAndTheColumn() async throws {
        await model.stopWatching()
        try await write(["A.md": ordersNote, "C.md": "users sign in\n", "D.md": "an id alone\n"])
        editor.renamePlan = SchemaRenamePlan(edits: [NoteRenameEdits(id: NoteID(relativePath: "B.md"), changes: [HeadingRewrite.Edit(from: 27, to: 29, insert: "user_key")], count: 1)])
        editor.sent = []
        let request = RenameSchemaName(id: NoteID(relativePath: "B.md"), epoch: model.epoch, text: schemaPage, kind: .column, table: "public.users", from: "\"ID\"", to: "user_key")
        _ = await model.renameSchemaName(request) { _ in .update }
        XCTAssertEqual(plansAsked.map { $0.notes.map(\.id.relativePath) }, [["B.md", "A.md"]], "a schema before the name and quotes around it do not narrow the search")
    }

    func testDecliningTheReferencesRenamesInTheOpenNoteAlone() async throws {
        await model.stopWatching()
        try await write(["A.md": ordersNote])
        editor.renamePlan = SchemaRenamePlan(edits: [inOpenNote, inOrders])
        let reply = await model.renameSchemaName(tableRename()) { _ in .keep }
        XCTAssertEqual(reply, SchemaNameRenamed(edits: [HeadingRewrite.Edit(from: 20, to: 25, insert: "people")]))
        XCTAssertEqual(try text("A.md"), ordersNote)
    }

    func testARenameWithNoReferencesInOtherNotesAsksNothing() async throws {
        await model.stopWatching()
        try await write(["A.md": "users in prose\n"])
        editor.renamePlan = SchemaRenamePlan(edits: [inOpenNote])
        var asked = 0
        let reply = await model.renameSchemaName(tableRename()) { _ in
            asked += 1
            return .update
        }
        XCTAssertEqual(reply, SchemaNameRenamed(edits: [HeadingRewrite.Edit(from: 20, to: 25, insert: "people")]))
        XCTAssertEqual(asked, 0)
        XCTAssertEqual(try text("A.md"), "users in prose\n")
    }

    func testAReferencingNoteChangedBeforeTheWriteKeepsItsTextAndIsReported() async throws {
        await model.stopWatching()
        try await write(["A.md": ordersNote])
        editor.renamePlan = SchemaRenamePlan(edits: [inOpenNote, inOrders])
        editor.sent = []
        // The table's name as a note that writes it in quotes sends it. The toast shows the name alone.
        var request = tableRename()
        request.table = "\"users\""
        request.from = "\"users\""
        let reply = await model.renameSchemaName(request) { [self] _ in
            try? Data((ordersNote + "edited\n").utf8).write(to: root.appendingPathComponent("A.md"))
            return .update
        }
        XCTAssertEqual(reply, SchemaNameRenamed(edits: [HeadingRewrite.Edit(from: 20, to: 25, insert: "people")]))
        XCTAssertEqual(try text("A.md"), ordersNote + "edited\n", "the newer text stays")
        let notices = editor.sent.filter { if case .notice = $0 { true } else { false } }
        XCTAssertEqual(notices, [.notice(Notice(text: "1 note changed on disk meanwhile and still names \"users\"."))])
    }

    func testAPlanThatDoesNotFitItsNoteOrNamesAnotherIsLeftOut() async throws {
        await model.stopWatching()
        try await write(["A.md": ordersNote])
        let pastTheEnd = NoteRenameEdits(id: NoteID(relativePath: "A.md"), changes: [HeadingRewrite.Edit(from: 52, to: 570, insert: "people")], count: 1)
        let neverSent = NoteRenameEdits(id: NoteID(relativePath: "Elsewhere.md"), changes: [HeadingRewrite.Edit(from: 0, to: 1, insert: "people")], count: 1)
        editor.renamePlan = SchemaRenamePlan(edits: [inOpenNote, pastTheEnd, neverSent])
        var asked = 0
        let reply = await model.renameSchemaName(tableRename()) { _ in
            asked += 1
            return .update
        }
        XCTAssertEqual(reply, SchemaNameRenamed(edits: [HeadingRewrite.Edit(from: 20, to: 25, insert: "people")]))
        XCTAssertEqual(asked, 0, "no other note has edits that can be made")
        XCTAssertEqual(try text("A.md"), ordersNote)
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Elsewhere.md").path))
        // The open note's own edits must fit too, or nothing changes anywhere.
        editor.renamePlan = SchemaRenamePlan(edits: [NoteRenameEdits(id: NoteID(relativePath: "B.md"), changes: [HeadingRewrite.Edit(from: 20, to: 250, insert: "people")], count: 1), inOrders])
        let unfit = await model.renameSchemaName(tableRename()) { _ in
            asked += 1
            return .update
        }
        XCTAssertEqual(unfit, SchemaNameRenamed(edits: []))
        XCTAssertEqual(asked, 0)
        XCTAssertEqual(try text("A.md"), ordersNote)
    }

    /// M24.10: a page that does not answer the conversion leaves the folder as it was.
    func testAnImportThePageDoesNotConvertWritesNothing() async throws {
        let source = root.appendingPathExtension("outside.html")
        try Data("<h1>Trip</h1>".utf8).write(to: source)
        defer { try? FileManager.default.removeItem(at: source) }
        let before = try FileManager.default.contentsOfDirectory(atPath: root.path).sorted()
        do {
            try await model.importDocument(source)
            XCTFail("the import went through with no answer")
        } catch {
            XCTAssertEqual(error.localizedDescription, "The editor did not answer, so nothing was imported.")
        }
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.path).sorted(), before)
        XCTAssertEqual(editor.sent, [.convertDocument(ConvertDocument(html: "<h1>Trip</h1>"))])
    }

    /// M24.111: an Evernote export the page does not convert leaves the folder as it was.
    func testAnEvernoteExportThePageDoesNotConvertWritesNothing() async throws {
        let source = root.appendingPathExtension("outside.enex")
        try Data("<en-export><note><title>T</title><content><![CDATA[<en-note><div>x</div></en-note>]]></content><resource><data encoding=\"base64\">aGVsbG8=</data><mime>image/png</mime></resource></note></en-export>".utf8).write(to: source)
        defer { try? FileManager.default.removeItem(at: source) }
        let before = try FileManager.default.contentsOfDirectory(atPath: root.path).sorted()
        let opened = try? await model.importDocument(source)
        XCTAssertNil(opened)
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.path).sorted(), before)
        XCTAssertEqual(editor.sent, [.convertDocument(ConvertDocument(html: "<en-note><div>x</div></en-note><p><img src=\"margin-import:0\" alt=\"\"></p>"))])
        // What is no export is refused, and so is one with no notes.
        try Data("<en-export></en-export>".utf8).write(to: source)
        do {
            _ = try await model.importDocument(source)
            XCTFail("an export with no notes was imported")
        } catch {
            XCTAssertEqual(error.localizedDescription, "Margin found no note in it to bring in.")
        }
    }

    func testASchemaRenameThatIsUnchangedBlankStaleOrUnansweredChangesNothing() async throws {
        await model.stopWatching()
        try await write(["A.md": ordersNote])
        var asked = 0
        let yes = { (_: AppModel.SchemaRenameQuestion) async -> AppModel.SchemaRenameAnswer in
            asked += 1
            return .update
        }
        editor.renamePlan = SchemaRenamePlan(edits: [inOpenNote, inOrders])
        editor.sent = []
        let same = await model.renameSchemaName(tableRename(to: "users"), ask: yes)
        let blank = await model.renameSchemaName(tableRename(to: "  "), ask: yes)
        let lines = await model.renameSchemaName(tableRename(to: "peo\nple"), ask: yes)
        var stale = tableRename()
        stale.epoch += 1
        let old = await model.renameSchemaName(stale, ask: yes)
        var other = tableRename()
        other.id = NoteID(relativePath: "A.md")
        let elsewhere = await model.renameSchemaName(other, ask: yes)
        XCTAssertEqual(plansAsked, [], "none of these reaches the page")
        editor.renamePlan = nil
        let unanswered = await model.renameSchemaName(tableRename(), ask: yes)
        editor.renamePlan = SchemaRenamePlan(edits: [inOrders])
        let notInTheOpenNote = await model.renameSchemaName(tableRename(), ask: yes)
        XCTAssertEqual([same, blank, lines, old, elsewhere, unanswered, notInTheOpenNote], Array(repeating: SchemaNameRenamed(edits: []), count: 7))
        XCTAssertEqual(asked, 0)
        XCTAssertEqual(try text("A.md"), ordersNote)
    }

    func testCancellingTheSheetChangesNoNoteNotEvenTheOpenOne() async throws {
        await model.stopWatching()
        try await write(["A.md": ordersNote])
        editor.renamePlan = SchemaRenamePlan(edits: [inOpenNote, inOrders])
        let reply = await model.renameSchemaName(tableRename()) { _ in .cancel }
        XCTAssertEqual(reply, SchemaNameRenamed(edits: []))
        XCTAssertEqual(try text("A.md"), ordersNote)
    }

    /// Native has both names, so a plan must be that rename and nothing else before a file is written.
    func testAPlanThatIsNotTheRenameAskedForIsLeftOut() async throws {
        await model.stopWatching()
        try await write(["A.md": ordersNote, "E.md": indexNote, "F.md": ordersNote])
        var asked: [AppModel.SchemaRenameQuestion] = []
        let ask = { (question: AppModel.SchemaRenameQuestion) async -> AppModel.SchemaRenameAnswer in
            asked.append(question)
            return .update
        }
        // In A.md the edit is over "orders", which is not the old name. In E.md it puts in another text.
        // In F.md it starts at the old name and runs on over the line's end.
        let pastTheLine = NoteRenameEdits(id: NoteID(relativePath: "F.md"), changes: [HeadingRewrite.Edit(from: 52, to: 66, insert: "people")], count: 1)
        let elsewhere = NoteRenameEdits(id: NoteID(relativePath: "A.md"), changes: [HeadingRewrite.Edit(from: 20, to: 26, insert: "people")], count: 1)
        let otherText = NoteRenameEdits(id: NoteID(relativePath: "E.md"), changes: [HeadingRewrite.Edit(from: 19, to: 24, insert: "people"), HeadingRewrite.Edit(from: 61, to: 66, insert: "x; DROP TABLE people")], count: 2)
        editor.renamePlan = SchemaRenamePlan(edits: [inOpenNote, elsewhere, otherText, pastTheLine])
        let reply = await model.renameSchemaName(tableRename(), ask: ask)
        XCTAssertEqual(reply, SchemaNameRenamed(edits: [HeadingRewrite.Edit(from: 20, to: 25, insert: "people")]))
        XCTAssertEqual(asked, [], "no note's plan is the rename, so there is nothing to ask about")
        XCTAssertEqual(try text("A.md"), ordersNote)
        XCTAssertEqual(try text("E.md"), indexNote)
        XCTAssertEqual(try text("F.md"), ordersNote)
        // The new name is one line, and it is the name that was typed.
        let twoLines = NoteRenameEdits(id: NoteID(relativePath: "B.md"), changes: [HeadingRewrite.Edit(from: 20, to: 25, insert: "people\n")], count: 1)
        let anotherName = NoteRenameEdits(id: NoteID(relativePath: "B.md"), changes: [HeadingRewrite.Edit(from: 20, to: 25, insert: "staff")], count: 1)
        let wrongPlace = NoteRenameEdits(id: NoteID(relativePath: "B.md"), changes: [HeadingRewrite.Edit(from: 7, to: 13, insert: "people")], count: 1)
        for own in [twoLines, anotherName, wrongPlace] {
            editor.renamePlan = SchemaRenamePlan(edits: [own, inOrders])
            let refused = await model.renameSchemaName(tableRename(), ask: ask)
            XCTAssertEqual(refused, SchemaNameRenamed(edits: []), own.changes[0].insert)
        }
        XCTAssertEqual(asked, [])
        XCTAssertEqual(try text("A.md"), ordersNote)
        // A new name with no letter in it has no word to look for, and still cannot be nothing.
        editor.renamePlan = SchemaRenamePlan(edits: [NoteRenameEdits(id: NoteID(relativePath: "B.md"), changes: [HeadingRewrite.Edit(from: 20, to: 25, insert: "")], count: 1)])
        let emptied = await model.renameSchemaName(tableRename(to: "%%"), ask: ask)
        XCTAssertEqual(emptied, SchemaNameRenamed(edits: []))
        // A name typed with a blank comes back in quotes, and a name in quotes is found by its last word.
        editor.renamePlan = SchemaRenamePlan(edits: [
            NoteRenameEdits(id: NoteID(relativePath: "B.md"), changes: [HeadingRewrite.Edit(from: 20, to: 25, insert: "\"The People\"")], count: 1),
            NoteRenameEdits(id: NoteID(relativePath: "A.md"), changes: [HeadingRewrite.Edit(from: 52, to: 57, insert: "\"The People\"")], count: 1),
        ])
        let quoted = await model.renameSchemaName(tableRename(to: "The People"), ask: ask)
        XCTAssertEqual(quoted, SchemaNameRenamed(edits: [HeadingRewrite.Edit(from: 20, to: 25, insert: "\"The People\"")]))
        XCTAssertEqual(try text("A.md"), "```sql\nCREATE TABLE orders (user_id uuid REFERENCES \"The People\" (id));\n```\n")
    }

    func testUpdatingLinksRewritesTheLinkingNotesAndShowsTheOpenOneInPlace() async throws {
        try Data("[[A]] and [a](A.md)\n".utf8).write(to: root.appendingPathComponent("B.md"))
        await model.stopWatching()
        let result = await model.rename(NoteID(relativePath: "A.md"), to: "Alpha")
        let renamed = try XCTUnwrap(result)
        XCTAssertEqual([renamed.links, renamed.notes], [2, 1])
        editor.sent = []
        await model.updateLinks(renamed)
        XCTAssertEqual(try text("B.md"), "[[Alpha]] and [a](Alpha.md)\n")
        XCTAssertEqual(pageMessages.last, .applyExternalText(ApplyExternalText(id: NoteID(relativePath: "B.md"), text: "[[Alpha]] and [a](Alpha.md)\n")), "the open note shows the new links in place")
    }

    func testTrashingTheOpenNoteOpensTheNextOneAndRestoringReopensIt() async throws {
        await model.stopWatching()
        let result = await model.trash(NoteID(relativePath: "B.md"))
        let trashed = try XCTUnwrap(result)
        XCTAssertEqual(trashed.title, "B")
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("B.md").path))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "A.md"), "the next note in the list opens")
        XCTAssertEqual(model.notes.map(\.id.relativePath), ["A.md"])
        editor.sent = []
        await model.restore(trashed)
        XCTAssertEqual(try text("B.md"), "beta\n")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"))
        XCTAssertEqual(shownKinds.last, "openDocument B.md")
    }

    func testTrashingTheOpenNoteWritesItsUnsavedTextFirstAndDropsALateSave() async throws {
        await model.stopWatching()
        let epoch = model.epoch
        editor.flushReply = FlushResult(id: NoteID(relativePath: "B.md"), epoch: epoch, version: 1, text: "beta typed\n")
        let result = await model.trash(NoteID(relativePath: "B.md"))
        let trashed = try XCTUnwrap(result)
        XCTAssertEqual(try String(contentsOf: trashed.location, encoding: .utf8), "beta typed\n", "the Trash holds the text typed just before")
        let late = await model.save(Save(id: NoteID(relativePath: "B.md"), epoch: epoch, version: 2, text: "late\n"))
        XCTAssertEqual(late.outcome, .stale)
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("B.md").path), "a late save does not write the note back")
    }

    func testTrashingKeepsTheOpenNoteWhenItsUnsavedTextCannotBeWritten() async throws {
        let asked = LockedList<String>()
        model.trashItem = { url in
            asked.append(url.lastPathComponent)
            return url
        }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        try lockFolder()
        editor.flushReply = FlushResult(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 1, text: "beta typed\n")
        let result = await model.trash(NoteID(relativePath: "B.md"))
        XCTAssertNil(result)
        XCTAssertEqual(asked.items, [], "nothing went to the Trash")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"), "the note stays open with its text")
    }

    func testAMissingWikilinkMakesItsNoteAtTheTopOfTheNotesFolderWhateverTheScope() async throws {
        await model.stopWatching()
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Projects"), withIntermediateDirectories: true)
        try Data("spec\n".utf8).write(to: root.appendingPathComponent("Projects/Spec.md"))
        await model.apply(FolderEvents(paths: [], rescan: true))
        await model.setScope("Projects")
        await model.openWikiLink("Fresh", create: true)
        XCTAssertEqual(try text("Fresh.md"), "")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Fresh.md"))
    }

    func testRevealShowsTheOpenNoteInFinder() async throws {
        var revealed: [URL] = []
        model.reveal = { revealed.append($0) }
        model.revealOpenNote()
        XCTAssertEqual(revealed.map(\.lastPathComponent), ["B.md"])
        XCTAssertEqual(revealed.first?.deletingLastPathComponent().resolvingSymlinksInPath(), root.resolvingSymlinksInPath())
    }

    func testTrashingTheLastNoteLeavesTheEditorEmpty() async throws {
        await model.stopWatching()
        _ = await model.trash(NoteID(relativePath: "A.md"))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"), "trashing another note leaves the open one")
        editor.sent = []
        _ = await model.trash(NoteID(relativePath: "B.md"))
        XCTAssertNil(model.openNote)
        XCTAssertEqual(pageMessages.filter { $0 != .flush }, [.closeDocument(CloseDocument(id: NoteID(relativePath: "B.md")))])
    }

    /// The names of the files in the tests' Trash, without the prefix that keeps each one apart.
    private var trashed: [String] {
        let folder = root.appendingPathExtension("trash")
        let names = (try? FileManager.default.contentsOfDirectory(atPath: folder.path)) ?? []
        return names.map { String($0.drop { $0 != " " }.dropFirst()) }.sorted()
    }

    /// M41.F6, from the owner on 2026-11-20: New Tab is a blank note, the one ⌘N then Return makes.
    func testNewTabMakesABlankUntitledNoteAndOpensIt() async throws {
        await model.stopWatching()
        await model.newBlankNote()
        XCTAssertEqual(model.openNote?.relativePath, "Untitled.md")
        XCTAssertEqual(try text("Untitled.md"), "")
        XCTAssertEqual(shownKinds.last, "openDocument Untitled.md")
        XCTAssertEqual(model.notes.map(\.id.relativePath).sorted(), ["A.md", "B.md", "Untitled.md"])
    }

    /// A blank note left with nothing typed goes to the Trash, as Apple Notes drops an empty note, so New Tab leaves no empty files behind.
    func testABlankNoteLeftEmptyGoesToTheTrashWhenAnotherNoteOpens() async throws {
        await model.stopWatching()
        await model.newBlankNote()
        await model.open(NoteID(relativePath: "A.md"))
        XCTAssertEqual(model.openNote?.relativePath, "A.md")
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Untitled.md").path))
        XCTAssertEqual(trashed, ["Untitled.md"])
        XCTAssertEqual(model.notes.map(\.id.relativePath).sorted(), ["A.md", "B.md"])
    }

    func testABlankNoteWithTextStaysWhenAnotherNoteOpens() async throws {
        await model.stopWatching()
        await model.newBlankNote()
        editor.flushReply = FlushResult(id: NoteID(relativePath: "Untitled.md"), epoch: model.epoch, version: 1, text: "Groceries\n")
        await model.open(NoteID(relativePath: "A.md"))
        XCTAssertEqual(try text("Untitled.md"), "Groceries\n")
        XCTAssertEqual(trashed, [])
    }

    /// Text typed between the flush and the switch comes back with the next note's openDocument, and keeps the note too.
    func testTextTypedAsAnotherNoteOpensKeepsTheBlankNote() async throws {
        await model.stopWatching()
        await model.newBlankNote()
        editor.openReply = FlushResult(id: NoteID(relativePath: "Untitled.md"), epoch: model.epoch, version: 1, text: "typed late\n")
        await model.open(NoteID(relativePath: "A.md"))
        XCTAssertEqual(try text("Untitled.md"), "typed late\n")
        XCTAssertEqual(trashed, [])
    }

    /// Only a note New Tab made goes. An empty note from anywhere else is the user's.
    func testAnEmptyNoteNewTabDidNotMakeStaysWhenAnotherNoteOpens() async throws {
        await model.stopWatching()
        try Data().write(to: root.appendingPathComponent("Empty.md"))
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Empty.md").path], rescan: false))
        await model.open(NoteID(relativePath: "Empty.md"))
        await model.open(NoteID(relativePath: "A.md"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("Empty.md").path))
        XCTAssertEqual(trashed, [])
    }

    /// A blank note typed in and left stays the user's, so emptying it later and leaving again keeps it.
    func testABlankNoteKeptOnceIsNotDroppedLater() async throws {
        await model.stopWatching()
        await model.newBlankNote()
        editor.flushReply = FlushResult(id: NoteID(relativePath: "Untitled.md"), epoch: model.epoch, version: 1, text: "Groceries\n")
        await model.open(NoteID(relativePath: "A.md"))
        await model.open(NoteID(relativePath: "Untitled.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "Untitled.md"), epoch: model.epoch, version: 2, text: "")
        await model.open(NoteID(relativePath: "A.md"))
        XCTAssertEqual(try text("Untitled.md"), "")
        XCTAssertEqual(trashed, [])
    }

    func testAFolderScopeLimitsTheListAndSearchAndNewNotesGoIntoIt() async throws {
        await model.stopWatching()
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Projects/Deep"), withIntermediateDirectories: true)
        try Data("spec\n".utf8).write(to: root.appendingPathComponent("Projects/Spec.md"))
        try Data("idea\n".utf8).write(to: root.appendingPathComponent("Projects/Deep/Idea.md"))
        await model.apply(FolderEvents(paths: [], rescan: true))
        XCTAssertEqual(model.folders, ["Projects", "Projects/Deep"])
        await model.setScope("Projects")
        XCTAssertEqual(model.results.map(\.id.relativePath).sorted(), ["Projects/Deep/Idea.md", "Projects/Spec.md"], "the folder and the folders inside it")
        await model.search("beta")
        XCTAssertEqual(model.results.map(\.id.relativePath), [], "B.md matches but sits outside the folder")
        await model.search("")
        await model.create(title: "Brief")
        XCTAssertEqual(try text("Projects/Brief.md"), "")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Projects/Brief.md"))
        await model.setScope(nil)
        XCTAssertEqual(model.results.count, 5, "every note again")
    }

    /// After the web content process dies, the reloaded page shows the open note again, from disk.
    func testReopeningShowsTheOpenNoteAgainUnderANewOpening() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        let before = model.epoch
        try Data("alpha on disk\n".utf8).write(to: root.appendingPathComponent("A.md"))
        editor.sent = []
        await model.reopen()
        XCTAssertEqual(model.epoch, before + 1)
        XCTAssertEqual(pageMessages.last, .openDocument(OpenDocument(id: NoteID(relativePath: "A.md"), epoch: before + 1, text: "alpha on disk\n", profile: .all)))
    }

    /// M38.F1: a note open when the page stopped answering opens with its HTML blocks held, on the
    /// reload and every later time until Margin opens again, and another note opens as before.
    func testANoteOpenWhenThePageHungOpensWithItsScriptsHeld() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        model.holdScriptsOfOpenNote()
        editor.sent = []
        await model.reopen()
        guard case .openDocument(let reopened) = pageMessages.last else { return XCTFail("no openDocument") }
        XCTAssertEqual(reopened.holdScripts, true)
        await model.open(NoteID(relativePath: "B.md"))
        guard case .openDocument(let other) = pageMessages.last(where: { if case .openDocument = $0 { true } else { false } }) else { return XCTFail("no openDocument") }
        XCTAssertNil(other.holdScripts)
        await model.open(NoteID(relativePath: "A.md"))
        guard case .openDocument(let again) = pageMessages.last(where: { if case .openDocument = $0 { true } else { false } }) else { return XCTFail("no openDocument") }
        XCTAssertEqual(again.holdScripts, true)
    }

    func testSettingTheModeTellsThePageAndAReloadedPageGetsItBack() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.sent = []
        await model.setMode(.split)
        XCTAssertEqual(pageMessages, [.setMode(SetMode(mode: .split))])
        XCTAssertEqual(model.mode, .split)
        editor.sent = []
        await model.reopen()
        XCTAssertEqual(shownKinds, ["openDocument A.md", "other"])
        XCTAssertEqual(pageMessages.last, .setMode(SetMode(mode: .split)), "a reloaded page starts in edit mode, so the model sends the mode again")
    }

    func testASaveMessageWritesTheNote() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        let result = await model.save(Save(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha edited\n"))
        XCTAssertEqual(result, SaveResult(outcome: .written))
        XCTAssertEqual(try text("A.md"), "alpha edited\n")
    }

    func testAWriteThatFailsIsReportedAndLeavesTheFileAlone() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        try lockFolder()
        let result = await model.save(Save(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha into a locked folder\n"))
        XCTAssertEqual(result.outcome, .failed)
        XCTAssertEqual(result.reason?.isEmpty, false, "the page shows the reason")
        XCTAssertEqual(try text("A.md"), "alpha\n")
    }

    func testAFlushWhoseWriteFailsIsReportedToThePage() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha at close\n")
        try lockFolder()
        await model.flush()
        XCTAssertEqual(shownKinds, ["flush", "flush", "openDocument A.md", "flush", "saveReport 1 failed"])
        guard case .saveReport(let report) = pageMessages.last else { return XCTFail("no saveReport") }
        XCTAssertEqual(report.epoch, model.epoch)
        XCTAssertEqual(report.reason?.isEmpty, false, "the page shows the reason")
        XCTAssertEqual(try text("A.md"), "alpha\n")
    }

    func testANoteWhoseUnsavedTextCannotBeWrittenStaysOpen() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha typed\n")
        try lockFolder()
        await model.open(NoteID(relativePath: "B.md"))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "A.md"))
        XCTAssertEqual(shownKinds, ["flush", "flush", "openDocument A.md", "flush", "saveReport 1 failed"])
    }

    func testASaveForAReadOnlyNoteIsAnsweredReadOnly() async throws {
        try Data([0x63, 0x61, 0x66, 0xE9, 0x0A]).write(to: root.appendingPathComponent("Latin1.md"))
        await model.open(NoteID(relativePath: "Latin1.md"))
        let result = await model.save(Save(id: NoteID(relativePath: "Latin1.md"), epoch: model.epoch, version: 1, text: "café\n"))
        XCTAssertEqual(result, SaveResult(outcome: .readOnly, reason: "This note is open read-only, so Margin did not save it."))
    }

    func testASaveFromAnEarlierOpeningOfTheNoteIsDropped() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        let first = model.epoch
        await model.open(NoteID(relativePath: "B.md"))
        await model.open(NoteID(relativePath: "A.md"))
        let result = await model.save(Save(id: NoteID(relativePath: "A.md"), epoch: first, version: 3, text: "alpha from the first opening\n"))
        XCTAssertEqual(result, SaveResult(outcome: .stale))
        XCTAssertEqual(try text("A.md"), "alpha\n")
    }

    func testSwitchingNotesFlushesTheOpenNoteBeforeOpeningTheNext() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 2, text: "alpha unsaved\n")
        await model.open(NoteID(relativePath: "B.md"))
        XCTAssertEqual(try text("A.md"), "alpha unsaved\n")
        XCTAssertEqual(shownKinds, ["flush", "flush", "openDocument A.md", "flush", "saveReport 2 written", "flush", "openDocument B.md"])
    }

    func testTextTypedWhileTheNextNoteIsReadIsWrittenBeforeTheSwitch() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.flushReplies = [nil, FlushResult(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha typed during the read\n")]
        await model.open(NoteID(relativePath: "B.md"))
        XCTAssertEqual(try text("A.md"), "alpha typed during the read\n")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"))
    }

    func testFlushWritesUnsavedTextAndWritesNothingWhenThereIsNone() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha at quit\n")
        await model.flush()
        XCTAssertEqual(try text("A.md"), "alpha at quit\n")
        XCTAssertEqual(shownKinds.last, "saveReport 1 written")
        let before = try FileManager.default.attributesOfItem(atPath: root.appendingPathComponent("A.md").path)[.modificationDate] as? Date
        await model.flush()
        let after = try FileManager.default.attributesOfItem(atPath: root.appendingPathComponent("A.md").path)[.modificationDate] as? Date
        XCTAssertEqual(before, after)
    }

    func testReopeningANoteStartsItsVersionsOver() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.save(Save(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 5, text: "alpha v5\n"))
        await model.open(NoteID(relativePath: "B.md"))
        await model.open(NoteID(relativePath: "A.md"))
        await model.save(Save(id: NoteID(relativePath: "A.md"), epoch: model.epoch, version: 1, text: "alpha after reopen\n"))
        XCTAssertEqual(try text("A.md"), "alpha after reopen\n")
    }

    func testASaveForANoteThatIsNotOpenIsDropped() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        let result = await model.save(Save(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 1, text: "beta from a stale page\n"))
        XCTAssertEqual(result, SaveResult(outcome: .stale))
        XCTAssertEqual(try text("B.md"), "beta\n")
    }

    func testASaveForTheNoteBeingOpenedIsWrittenBeforeTheOpenReturns() async throws {
        editor.whileOpening = { [model] in
            await model?.save(Save(id: NoteID(relativePath: "A.md"), epoch: model?.epoch ?? -1, version: 1, text: "alpha typed at once\n"))
        }
        await model.open(NoteID(relativePath: "A.md"))
        XCTAssertEqual(try text("A.md"), "alpha typed at once\n")
    }

    func testFlushGivesUpOnAStuckEditorSoQuitCannotHang() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.hangOnFlush = true
        let started = ContinuousClock.now
        let result = await model.flush(timeout: .milliseconds(200))
        XCTAssertLessThan(ContinuousClock.now - started, .seconds(1))
        XCTAssertEqual(try text("A.md"), "alpha\n")
        XCTAssertEqual(result?.outcome, .failed, "a page that never answers may hold unsaved text, so the flush failed (M10-P2-3)")
    }

    /// After a folder switch, search finds only the new folder's notes (M10-P1-2).
    func testAfterAFolderSwitchSearchFindsOnlyTheNewFoldersNotes() async throws {
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        try Data("gamma\n".utf8).write(to: other.appendingPathComponent("C.md"))
        try await model.choose(other, remember: false)
        await model.search("alpha")
        XCTAssertEqual(model.results.map(\.id.relativePath), [])
        await model.search("gamma")
        XCTAssertEqual(model.results.map(\.id.relativePath), ["C.md"])
    }

    /// A folder switch that a later one overtook leaves the later one's list (M10-P2-1).
    func testTheLaterOfTwoFolderSwitchesWins() async throws {
        let second = root.appendingPathExtension("second")
        let third = root.appendingPathExtension("third")
        for (folder, note) in [(second, "S.md"), (third, "T.md")] {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            try Data("x\n".utf8).write(to: folder.appendingPathComponent(note))
        }
        var switched = false
        model.whileDelivering = { [model] step in
            guard step == .folderScanned, !switched, let model else { return }
            switched = true
            try? await model.choose(third, remember: false)
        }
        try await model.choose(second, remember: false)
        XCTAssertEqual(model.notes.map(\.id.relativePath), ["T.md"])
    }

    /// Quit waits for a save still on its way to disk (M10-P1-1). The save is held just before its
    /// write, so the test knows it is still on its way when quit starts.
    func testQuitWaitsForASaveStillOnItsWay() async throws {
        let gate = SaveGate()
        model.whileDelivering = { step in
            guard step == .saving, !gate.held else { return }
            gate.held = true
            await withCheckedContinuation { gate.release = $0 }
        }
        let epoch = model.epoch
        let pending = Task { await model.save(Save(id: NoteID(relativePath: "B.md"), epoch: epoch, version: 1, text: "beta at quit\n")) }
        while gate.release == nil { await Task.yield() }
        let quitting = Task { () -> AppModel.QuitDecision in
            let decision = await model.prepareToQuit()
            gate.decided = true
            return decision
        }
        try await Task.sleep(for: .milliseconds(150))
        XCTAssertFalse(gate.decided, "quit waits while the save is still on its way")
        gate.release?.resume()
        let decision = await quitting.value
        XCTAssertEqual(decision, .quit)
        XCTAssertEqual(try text("B.md"), "beta at quit\n", "the write landed before quit went ahead")
        _ = await pending.value
    }

    /// A save stuck past quit's two-second wait makes quit ask instead of cutting it off.
    func testQuitAsksWhenASaveIsStillWritingAfterTheWait() async throws {
        let gate = SaveGate()
        model.whileDelivering = { step in
            guard step == .saving, !gate.held else { return }
            gate.held = true
            await withCheckedContinuation { gate.release = $0 }
        }
        let epoch = model.epoch
        let pending = Task { await model.save(Save(id: NoteID(relativePath: "B.md"), epoch: epoch, version: 1, text: "beta stuck\n")) }
        while gate.release == nil { await Task.yield() }
        let decision = await model.prepareToQuit()
        XCTAssertEqual(decision, .ask("Margin is still writing B to disk."))
        gate.release?.resume()
        _ = await pending.value
    }

    /// When the last save failed, quit asks instead of losing the text (M10-P1-1).
    func testQuitAsksWhenTheLastSaveFailed() async throws {
        try lockFolder()
        editor.flushReply = FlushResult(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 1, text: "beta unsaved\n")
        let decision = await model.prepareToQuit()
        guard case .ask(let reason) = decision else { return XCTFail("quit went ahead: \(decision)") }
        XCTAssertTrue(reason.hasPrefix("Margin could not save B."), reason)
    }

    func testFirstRunAsksEvenWithAFolderOverrideAndSuggestsTheOverride() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "AppModelTests-\(UUID().uuidString)"))
        let fresh = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: defaults))
        var suggested: URL?
        fresh.onNeedsFolder = { suggested = $0 }
        fresh.start(override: root, askEvenIfSaved: true)
        XCTAssertEqual(suggested, root)
    }

    func testTextSizeStepsByOnePointBetween10And32ResetsTo15AndIsKept() async throws {
        let suite = "AppModelTests-size-\(UUID().uuidString)"
        let defaults = try XCTUnwrap(UserDefaults(suiteName: suite))
        let sized = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        editor.sent = []
        await sized.changeFontSize(.bigger)
        await sized.changeFontSize(.bigger)
        await sized.changeFontSize(.smaller)
        let sizes = { self.editor.sent.compactMap { message -> Double? in if case .setSettings(let set) = message { return set.settings.fontSize } else { return nil } } }
        XCTAssertEqual(sizes(), [16, 17, 16])
        XCTAssertEqual(AppSettings(defaults: defaults).fontSize, 16, "the size outlives the model")
        for _ in 0..<30 { await sized.changeFontSize(.bigger) }
        XCTAssertEqual(sizes().last, 32)
        for _ in 0..<30 { await sized.changeFontSize(.smaller) }
        XCTAssertEqual(sizes().last, 10)
        await sized.changeFontSize(.reset)
        XCTAssertEqual(sizes().last, 15)
        editor.sent = []
        await sized.sendSettings()
        XCTAssertEqual(pageMessages, [.setSettings(SetSettings(settings: EditorSettings(profile: .all, fontFamily: .system, fontSize: 15, maxLineWidth: nil, lineNumbers: false, spellCheck: true, remoteImages: true, hideSyntax: true, region: .current)))])
    }

    /// A panel that fills the screen drops the line width for the page alone, and the kept one comes back.
    func testFullScreenFillsTheWidthWithoutChangingTheKeptLineWidth() async {
        await model.change(.maxLineWidth(72))
        editor.sent = []
        let widths = { [editor] in
            editor.sent.compactMap { message -> Int?? in
                if case .setSettings(let settings) = message { .some(settings.settings.maxLineWidth) } else { nil }
            }
        }
        await model.setPanelExpanded(true)
        XCTAssertEqual(widths(), [nil], "the page gets no limit")
        await model.setPanelExpanded(false)
        XCTAssertEqual(widths(), [nil, 72], "the choice in Settings comes back")
    }

    /// While full, a setting changed in Settings keeps the page's text at the full width.
    func testASettingChangedWhileFullKeepsTheFullWidth() async {
        await model.change(.maxLineWidth(72))
        await model.setPanelExpanded(true)
        editor.sent = []
        await model.change(.lineNumbers(true))
        guard case .setSettings(let settings)? = pageMessages.last else { return XCTFail("no settings sent") }
        XCTAssertNil(settings.settings.maxLineWidth)
    }

    /// M17.2: ⌥⌘T flips typewriter scrolling and the page hears each flip, the second being false
    /// only because the first was kept. The menu holds it on ⌥⌘T.
    func testTypewriterScrollingFlipsAndReachesThePage() async throws {
        let items = MainMenu.make().items.flatMap { $0.submenu?.items ?? [] }
        let item = try XCTUnwrap(items.first { $0.title == "Typewriter Scrolling" })
        XCTAssertEqual([item.keyEquivalent, item.action.map(NSStringFromSelector) ?? ""], ["t", "toggleTypewriter:"])
        XCTAssertEqual(item.keyEquivalentModifierMask, [.command, .option])
        let flips = { [editor] in
            editor.sent.compactMap { message -> Bool? in
                if case .setSettings(let settings) = message { settings.settings.typewriter } else { nil }
            }
        }
        await model.toggleTypewriter()
        await model.toggleTypewriter()
        XCTAssertEqual(flips(), [true, false])
    }

    /// M17.1: ⌘D flips Focus Mode and the page hears each flip. The second flip sends false only
    /// because the first was kept, and AppSettingsTests reads the kept value.
    func testFocusModeFlipsReachesThePageAndIsKept() async {
        let flips = { [editor] in
            editor.sent.compactMap { message -> Bool? in
                if case .setSettings(let settings) = message { settings.settings.focusMode } else { nil }
            }
        }
        await model.toggleFocusMode()
        await model.toggleFocusMode()
        XCTAssertEqual(flips(), [true, false])
        XCTAssertEqual(editor.reloads, [], "the page keeps its place")
    }

    /// ⌘⇧M flips the setting, and the page hears each flip.
    func testHideSyntaxFlipsAndReachesThePage() async {
        let flips = { [editor] in
            editor.sent.compactMap { message -> Bool? in
                if case .setSettings(let settings) = message { settings.settings.hideSyntax } else { nil }
            }
        }
        await model.toggleHideSyntax()
        await model.toggleHideSyntax()
        XCTAssertEqual(flips(), [false, true])
        XCTAssertEqual(editor.reloads, [], "the page keeps its place")
    }

    /// M33.1: Edit Without Marks flips, is kept, and reaches the page without a reload.
    func testEditWithoutMarksFlipsAndReachesThePage() async {
        let flips = { [editor] in
            editor.sent.compactMap { message -> Bool? in
                if case .setSettings(let settings) = message { settings.settings.editWithoutMarks } else { nil }
            }
        }
        await model.toggleEditWithoutMarks()
        await model.toggleEditWithoutMarks()
        XCTAssertEqual(flips(), [true, false])
        XCTAssertEqual(editor.reloads, [], "the page keeps its place")
    }

    /// M14.22: each math default changed in Settings reaches the page at once.
    func testEachMathDefaultReachesThePage() async {
        let sent = { [editor] in editor!.sent.compactMap { message -> EditorSettings? in if case .setSettings(let set) = message { set.settings } else { nil } } }
        await model.change(.calcNotation(false))
        await model.change(.calcPlaces(3))
        await model.change(.calcPlaces(nil))
        XCTAssertEqual(sent().map(\.calcNotation), [false, false, false])
        XCTAssertEqual(sent().map(\.calcPlaces), [nil, 3, nil])
    }

    /// A setting changed in Settings reaches the open note at once.
    func testAnEditorSettingReachesThePageAtOnce() async {
        await model.change(.lineNumbers(true))
        XCTAssertEqual(pageMessages, [.setSettings(SetSettings(settings: EditorSettings(profile: .all, fontFamily: .system, fontSize: 15, maxLineWidth: nil, lineNumbers: true, spellCheck: true, remoteImages: true, hideSyntax: true, region: .current)))])
        XCTAssertEqual(editor.reloads, [])
    }

    /// The default flavor goes to the page, and notes open with it.
    func testTheDefaultFlavorReachesThePageAndOpenedNotes() async throws {
        await model.change(.profile(.github))
        editor.sent = []
        await model.open(NoteID(relativePath: "A.md"))
        guard case .openDocument(let opened)? = pageMessages.first(where: { if case .openDocument = $0 { true } else { false } }) else { return XCTFail("A.md did not open: \(editor.sent)") }
        XCTAssertEqual(opened.profile, .github)
    }

    /// The page's security policy decides whether remote images load, so turning them off or on
    /// saves the open note and loads the page again.
    func testTurningRemoteImagesOffSavesTheNoteAndReloadsThePage() async throws {
        editor.flushReply = FlushResult(id: NoteID(relativePath: "B.md"), epoch: model.epoch, version: 1, text: "beta typed\n")
        await model.change(.remoteImages(false))
        XCTAssertEqual(try text("B.md"), "beta typed\n", "the open note was saved first")
        XCTAssertEqual(editor.reloads, [false])
        await model.change(.remoteImages(false))
        XCTAssertEqual(editor.reloads, [false], "no reload when nothing changed")
    }

    func testAPastedImageIsWrittenToTheAttachmentsFolderAndItsPathReturned() async throws {
        model.now = { Calendar.current.date(from: DateComponents(year: 2026, month: 11, day: 1, hour: 9, minute: 5, second: 7)) ?? Date() }
        let result = try await model.pasteImage(PasteImage(mime: "image/png", base64: "iVBORw0KGgo="))
        XCTAssertEqual(result, PasteImageResult(relativePath: "attachments/2026-11-01 09.05.07.png"))
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent(result.relativePath)), Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))
    }

    func testAPasteThatIsNotBase64SaysSo() async throws {
        do {
            _ = try await model.pasteImage(PasteImage(mime: "image/png", base64: "not base64!"))
            XCTFail("a broken paste was written")
        } catch {
            XCTAssertEqual(error.localizedDescription, "The pasted image could not be read.")
        }
    }

    func testTheNoteIdsForWikilinkCompletionAreSortedByPath() async throws {
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Work"), withIntermediateDirectories: true)
        for name in ["Work/Plans.md", "Aardvark.md"] { try Data("x\n".utf8).write(to: root.appendingPathComponent(name)) }
        await model.apply(FolderEvents(paths: [], rescan: true))
        XCTAssertEqual(model.noteIDs.map(\.relativePath), ["A.md", "Aardvark.md", "B.md", "Work/Plans.md"])
    }

    func testALinkToANoteBesideTheOpenOneOpensIt() async throws {
        await model.openLink("A.md")
        XCTAssertEqual(shownKinds, ["flush", "flush", "openDocument A.md"], "B's text is flushed before A opens, as for any switch")
    }

    func testAWebLinkGoesToTheDefaultBrowserAndOpensNoNote() async throws {
        var opened: [URL] = []
        model.openExternally = { opened.append($0) }
        await model.openLink("https://example.com/a")
        XCTAssertEqual(opened, [try XCTUnwrap(URL(string: "https://example.com/a"))])
        XCTAssertEqual(shownKinds, [])
    }

    func testALinkThatLeavesTheFolderOrNamesNoNoteOpensNothing() async throws {
        var opened: [URL] = []
        model.openExternally = { opened.append($0) }
        for href in ["../A.md", "Missing.md", "file:///etc/hosts", "Doc.pdf"] { await model.openLink(href) }
        XCTAssertEqual(shownKinds, [])
        XCTAssertEqual(opened, [])
    }

    func testAWikilinkOpensTheNoteWithThatTitleIgnoringCase() async throws {
        await model.openWikiLink("a#Section", create: true)
        XCTAssertEqual(shownKinds, ["flush", "flush", "openDocument A.md"])
    }

    func testAWikilinkToAMissingNoteCreatesAndOpensItButAnEmbedDoesNot() async throws {
        await model.openWikiLink("Gone.pdf", create: false)
        XCTAssertEqual(shownKinds, [])
        await model.openWikiLink("New Idea#Part", create: true)
        XCTAssertEqual(shownKinds, ["flush", "flush", "openDocument New Idea.md"])
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("New Idea.md").path))
    }

    /// What the page was sent, by kind, apart from notesChanged, which follows every index change
    /// (M28.F2) and has its own test in NoteWriteModelTests.
    private var shownKinds: [String] { editor.sent.map(Self.kind).filter { $0 != "notesChanged" } }
    private var pageMessages: [NativeToWeb] { editor.sent.filter { if case .notesChanged = $0 { false } else { true } } }

    private static func kind(_ message: NativeToWeb) -> String {
        switch message {
        case .openDocument(let open): "openDocument \(open.id.relativePath)"
        case .flush: "flush"
        case .saveReport(let report): "saveReport \(report.version) \(report.outcome.rawValue)"
        case .markDeleted(let mark): "markDeleted \(mark.id.relativePath)"
        case .notice: "notice"
        case .notesChanged: "notesChanged"
        default: "other"
        }
    }
}
