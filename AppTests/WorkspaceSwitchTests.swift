import AppKit
import KeyboardShortcuts
import XCTest
@testable import Margin

/// M34.3: switching workspaces saves the open note, opens the folder and the note last open there.
@MainActor
final class WorkspaceSwitchTests: XCTestCase {
    private var base: URL!
    private var editor: FakeEditor!
    private var settings: AppSettings!
    private var notes: URL { base.appendingPathComponent("Notes") }
    private var work: URL { base.appendingPathComponent("Work") }

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("WorkspaceSwitchTests-\(UUID().uuidString)")
        try write("Notes/A.md", "alpha\n", at: 1_000)
        try write("Notes/B.md", "beta\n", at: 2_000)
        try write("Work/C.md", "gamma\n", at: 1_000)
        try write("Work/D.md", "delta\n", at: 2_000)
        editor = FakeEditor()
        settings = AppSettings(defaults: MemorySettings())
    }

    override func tearDown() async throws {
        try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: work.path)
        try? FileManager.default.removeItem(at: base)
    }

    private func write(_ path: String, _ text: String, at seconds: TimeInterval) throws {
        let file = base.appendingPathComponent(path)
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(text.utf8).write(to: file)
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: seconds)], ofItemAtPath: file.path)
    }

    private func model() async throws -> AppModel {
        let model = AppModel(editor: editor, settings: settings)
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("snapshots")
        model.backupsBase = base.appendingPathComponent("backups")
        model.retrievalFolder = base.appendingPathComponent("Retrieval")
        try await model.choose(notes, remember: false)
        try await model.choose(work, remember: false)
        return model
    }

    private func path(_ folder: URL) -> String { WorkspaceStore.path(of: folder) }

    func testSwitchingOpensTheFolderAndTheNoteLastOpenThere() async throws {
        let model = try await model()
        try await model.choose(notes, remember: false)
        XCTAssertEqual(model.openNote, NoteID(relativePath: "B.md"), "the newest note, before any was chosen")
        await model.open(NoteID(relativePath: "A.md"))
        let switched1 = await model.switchWorkspace(path(work))
        XCTAssertNil(switched1)
        XCTAssertEqual(model.openNote, NoteID(relativePath: "D.md"))
        let switched2 = await model.switchWorkspace(path(notes))
        XCTAssertNil(switched2)
        await model.stopWatching()
        XCTAssertEqual(model.folder.map(WorkspaceStore.path), path(notes))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "A.md"), "the note last open there, not the newest")
        XCTAssertEqual(settings.notesRootPath, notes.path, "the next launch opens it")
    }

    func testANoteLastOpenThatIsGoneGivesTheNewest() async throws {
        let model = try await model()
        await model.open(NoteID(relativePath: "C.md"))
        let switched3 = await model.switchWorkspace(path(notes))
        XCTAssertNil(switched3)
        try FileManager.default.removeItem(at: work.appendingPathComponent("C.md"))
        let switched4 = await model.switchWorkspace(path(work))
        XCTAssertNil(switched4)
        await model.stopWatching()
        XCTAssertEqual(model.openNote, NoteID(relativePath: "D.md"))
    }

    func testTheNoteLastOpenIsKeptInTheFile() async throws {
        let file = base.appendingPathComponent("Support/workspaces.json")
        let store = WorkspaceStore(file: file)
        store.opened(notes)
        store.noted(NoteID(relativePath: "Trip/Plan.md"), in: notes)
        XCTAssertEqual(WorkspaceStore(file: file).lastNote(in: notes), NoteID(relativePath: "Trip/Plan.md"))
        XCTAssertNil(WorkspaceStore(file: file).lastNote(in: work))
    }

    func testTheSwitchSavesTheOpenNoteFirst() async throws {
        let model = try await model()
        editor.flushReply = FlushResult(id: NoteID(relativePath: "D.md"), epoch: model.epoch, version: 1, text: "delta typed\n")
        let switched5 = await model.switchWorkspace(path(notes))
        XCTAssertNil(switched5)
        await model.stopWatching()
        XCTAssertEqual(try String(contentsOf: work.appendingPathComponent("D.md"), encoding: .utf8), "delta typed\n")
    }

    func testAnUnsavedNoteKeepsTheCurrentWorkspace() async throws {
        let model = try await model()
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: work.path)
        editor.flushReply = FlushResult(id: NoteID(relativePath: "D.md"), epoch: model.epoch, version: 1, text: "delta typed\n")
        let problem = await model.switchWorkspace(path(notes))
        await model.stopWatching()
        XCTAssertEqual(problem, "The open note's changes could not be saved, so Margin stayed in Work.")
        XCTAssertEqual(model.folder.map(WorkspaceStore.path), path(work))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "D.md"))
    }

    func testAMissingFolderSaysSoAndIsNotMadeAgain() async throws {
        let model = try await model()
        XCTAssertTrue(model.renameWorkspace(path(notes), to: "Personal"))
        try FileManager.default.removeItem(at: notes)
        let problem = await model.switchWorkspace(path(notes))
        await model.stopWatching()
        XCTAssertEqual(problem, "Margin can't find Personal. Connect its drive, or remove it in Settings.", "M34.F2: short enough for the one-line toast")
        XCTAssertEqual(model.folder.map(WorkspaceStore.path), path(work))
        XCTAssertFalse(FileManager.default.fileExists(atPath: notes.path), "the switch did not make an empty folder in its place")
    }

    /// M34.F1: a switch asked for while another is saving the open note waits for it, so two quick
    /// presses end in the workspace pressed last.
    func testASecondSwitchWaitsForTheFirstAndEndsLast() async throws {
        let model = try await model()
        var second: Task<String?, Never>?
        editor.whileFlushing = { [self] in
            second = Task { await model.switchWorkspace(self.path(self.work)) }
        }
        let first = await model.switchWorkspace(path(notes))
        let then = await second?.value
        await model.stopWatching()
        XCTAssertEqual([first, then], [nil, nil])
        XCTAssertEqual(model.folder.map(WorkspaceStore.path), path(work), "the workspace asked for last")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "D.md"))
    }

    /// M34.F2: one callback tells Settings, the folder menu and the hotkeys about each change, and
    /// only about a change.
    func testEachChangeToTheListTellsTheListenersOnce() async throws {
        try FileManager.default.createDirectory(at: base.appendingPathComponent("Stick"), withIntermediateDirectories: true)
        let model = try await model()
        try await model.choose(base.appendingPathComponent("Stick"), remember: false)
        try await model.choose(work, remember: false)
        await model.stopWatching()
        try await Task.sleep(for: .milliseconds(200))
        var told = 0
        model.onWorkspacesChanged = { told += 1 }
        XCTAssertFalse(model.renameWorkspace(path(notes), to: " "))
        XCTAssertTrue(model.renameWorkspace(path(notes), to: "Personal"))
        XCTAssertNil(model.setWorkspaceHotkey(KeyboardShortcuts.Shortcut(.one, modifiers: [.control, .option]), for: path(notes)))
        XCTAssertNotNil(model.setWorkspaceHotkey(KeyboardShortcuts.Shortcut(.n, modifiers: [.control, .option]), for: path(notes)), "the panel's hotkey")
        XCTAssertTrue(model.removeWorkspace(path(notes)))
        XCTAssertFalse(model.removeWorkspace(path(work)), "the open one stays")
        XCTAssertEqual(told, 3)
        try FileManager.default.removeItem(at: base.appendingPathComponent("Stick"))
        await model.refreshWorkspaces()
        XCTAssertEqual(told, 4, "a folder that went")
        await model.refreshWorkspaces()
        XCTAssertEqual(told, 4, "and nothing more when nothing changed")
        XCTAssertEqual(model.workspaceRows.map(\.missing), [false, true])
    }

    func testTheOpenWorkspaceSwitchesToNothing() async throws {
        let model = try await model()
        editor.sent = []
        let switched6 = await model.switchWorkspace(path(work))
        XCTAssertNil(switched6)
        await model.stopWatching()
        XCTAssertEqual(editor.sent.filter { if case .openDocument = $0 { true } else { false } }.count, 0)
    }
}

/// M34.3: the status item's menu and the folder menu list the workspaces.
@MainActor
final class WorkspaceMenuTests: XCTestCase {
    private let rows = [
        WorkspaceRow(path: "/Users/someone/Notes", name: "Notes", missing: false, current: true),
        WorkspaceRow(path: "/Users/someone/Work", name: "Work", missing: false, current: false),
        WorkspaceRow(path: "/Volumes/Stick/Notes", name: "Stick", missing: true, current: false),
    ]

    func testTheMenuListsEachWorkspaceTheOpenOneCheckedAndThenAddWorkspace() {
        let items = WorkspaceMenu.items(rows, target: nil)
        XCTAssertEqual(items.map(\.title), ["Notes", "Work", "Stick", "", "Add Workspace…"])
        XCTAssertEqual(items.map(\.state), [.on, .off, .off, .off, .off])
        XCTAssertEqual(items.map { $0.representedObject as? String }, ["/Users/someone/Notes", "/Users/someone/Work", "/Volumes/Stick/Notes", nil, nil])
        XCTAssertEqual(items.map(\.subtitle), [nil, nil, "Missing", nil, nil])
        XCTAssertEqual(items.map(\.action), [#selector(AppDelegate.switchWorkspace(_:)), #selector(AppDelegate.switchWorkspace(_:)), #selector(AppDelegate.switchWorkspace(_:)), nil, #selector(AppDelegate.addWorkspace(_:))])
    }

    func testTheStatusMenuHasAWorkspaceSubmenuThatFillsAsItOpens() throws {
        let menu = StatusMenu.make(target: nil)
        let item = try XCTUnwrap(menu.items.first { $0.title == "Workspace" })
        let submenu = try XCTUnwrap(item.submenu)
        var shown: [WorkspaceRow] = rows
        let filler = WorkspaceMenu.Filler { shown }
        submenu.delegate = filler
        filler.menuNeedsUpdate(submenu)
        XCTAssertEqual(submenu.items.map(\.title), ["Notes", "Work", "Stick", "", "Add Workspace…"])
        shown = [rows[1]]
        filler.menuNeedsUpdate(submenu)
        XCTAssertEqual(submenu.items.map(\.title), ["Work", "", "Add Workspace…"])
    }

    func testTheFolderMenuListsTheWorkspacesAndAChoiceSwitchesAndKeepsTheScope() throws {
        let list = NoteListController()
        var chosen: [String?] = []
        var added = 0
        list.onWorkspace = { chosen.append($0) }
        list.onAddWorkspace = { added += 1 }
        list.showFolders(["Trip"], scope: "Trip", root: URL(fileURLWithPath: "/Users/someone/Notes"), workspaces: rows)
        let titles = list.scopeButton.itemArray.map(\.title)
        XCTAssertEqual(titles, ["All Notes", "Trip", "", "Workspaces", "Notes", "Work", "Stick", "Add Workspace…", "", "Show Notes Folder in Finder"])
        let state = { list.scopeButton.itemArray.first { $0.representedObject as? String == "/Users/someone/Notes" }?.state }
        XCTAssertEqual(state(), .on)
        list.scopeButton.selectItem(at: 5)
        list.scopeChosen(list.scopeButton)
        list.scopeButton.selectItem(at: 7)
        list.scopeChosen(list.scopeButton)
        XCTAssertEqual(chosen, ["/Users/someone/Work"])
        XCTAssertEqual(added, 1)
        XCTAssertEqual(list.scopeButton.titleOfSelectedItem, "Trip", "the menu shows the scope again")
        XCTAssertEqual(state(), .on, "the open workspace keeps its check")
        list.scopeButton.selectItem(at: 4)
        list.scopeChosen(list.scopeButton)
        XCTAssertEqual(chosen, ["/Users/someone/Work", "/Users/someone/Notes"])
        XCTAssertEqual(state(), .on, "choosing the open workspace keeps its check")
    }
}
