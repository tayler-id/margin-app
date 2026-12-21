import AppKit
import SwiftUI
import XCTest
@testable import Margin

/// M34.2: every folder chosen as the notes folder joins the list of workspaces.
@MainActor
final class WorkspaceStoreTests: XCTestCase {
    private var base: URL!
    private var file: URL { base.appendingPathComponent("Support/workspaces.json") }

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("WorkspaceStoreTests-\(UUID().uuidString)")
        for name in ["Notes", "Work", "Stick"] {
            try FileManager.default.createDirectory(at: base.appendingPathComponent(name), withIntermediateDirectories: true)
        }
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func folder(_ name: String) -> URL { base.appendingPathComponent(name) }
    private func path(_ name: String) -> String { folder(name).standardizedFileURL.path }

    func testEachFolderOpenedJoinsNewestFirstAndOnce() {
        let store = WorkspaceStore(file: file)
        store.opened(folder("Notes"))
        store.opened(folder("Work"))
        store.opened(folder("Notes").appendingPathComponent("Sub/..", isDirectory: true))
        XCTAssertEqual(store.workspaces, [Workspace(path: path("Notes"), name: "Notes"), Workspace(path: path("Work"), name: "Work")])
        XCTAssertEqual(WorkspaceStore(file: file).workspaces.map(\.name), ["Notes", "Work"], "read back from the file")
    }

    func testARenameIsKeptAndOpeningTheFolderAgainKeepsIt() {
        let store = WorkspaceStore(file: file)
        store.opened(folder("Notes"))
        store.opened(folder("Work"))
        XCTAssertTrue(store.rename(path("Notes"), to: "  Personal  "))
        store.opened(folder("Notes"))
        XCTAssertEqual(WorkspaceStore(file: file).workspaces.map(\.name), ["Personal", "Work"])
    }

    func testAnEmptyNameOrAFolderNotOnTheListIsRefused() {
        let store = WorkspaceStore(file: file)
        store.opened(folder("Notes"))
        XCTAssertFalse(store.rename(path("Notes"), to: "   "))
        XCTAssertFalse(store.rename(path("Stick"), to: "Stick"))
        XCTAssertEqual(store.workspaces.map(\.name), ["Notes"])
    }

    func testRemoveTakesTheFolderOffTheListAndLeavesItsFilesAlone() throws {
        try Data("# Pier\n".utf8).write(to: folder("Work").appendingPathComponent("Pier.md"))
        let store = WorkspaceStore(file: file)
        store.opened(folder("Notes"))
        store.opened(folder("Work"))
        store.remove(path("Work"))
        XCTAssertEqual(WorkspaceStore(file: file).workspaces.map(\.name), ["Notes"])
        XCTAssertEqual(try String(contentsOf: folder("Work").appendingPathComponent("Pier.md"), encoding: .utf8), "# Pier\n")
    }

    func testAFolderThatIsGoneStaysOnTheListMarkedMissing() async throws {
        let store = WorkspaceStore(file: file)
        store.opened(folder("Stick"))
        store.opened(folder("Notes"))
        try FileManager.default.removeItem(at: folder("Stick"))
        await store.refreshPresence()
        XCTAssertEqual(store.rows(current: folder("Notes")), [
            WorkspaceRow(path: path("Notes"), name: "Notes", missing: false, current: true),
            WorkspaceRow(path: path("Stick"), name: "Stick", missing: true, current: false),
        ])
    }

    /// M34.F2: a folder on a stale network mount can take seconds to stat, so listing reads what the
    /// last check found, and the check runs off the main thread.
    func testListingStatsNoFolderAndTheCheckRunsOffTheMainThread() async {
        let seen = Seen()
        let store = WorkspaceStore(file: file, present: { path in
            seen.add(Thread.isMainThread)
            return !path.hasSuffix("/Stick")
        })
        store.opened(folder("Stick"))
        store.opened(folder("Notes"))
        _ = store.rows(current: nil)
        _ = store.rows(current: folder("Notes"))
        XCTAssertEqual(seen.calls, [], "listing stats nothing")
        let changed = await store.refreshPresence()
        XCTAssertTrue(changed)
        XCTAssertEqual(seen.calls, [false, false], "each folder once, off the main thread")
        XCTAssertEqual(store.rows(current: nil).map(\.missing), [false, true])
        let again = await store.refreshPresence()
        XCTAssertFalse(again, "the same answer is no change")
    }

    /// M34.F1: a file macOS will not let Margin read holds names, last notes and hotkeys, so the
    /// session keeps its list in memory and writes nothing over it.
    func testAFileThatCannotBeReadIsNeverWrittenOver() throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        let kept = Data(#"{"version":1,"workspaces":[{"name":"Personal","path":"/Users/someone/Notes"}]}"#.utf8)
        try kept.write(to: file)
        try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: file.path)
        defer { try? FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: file.path) }
        let store = WorkspaceStore(file: file)
        store.opened(folder("Work"))
        XCTAssertEqual(store.workspaces.map(\.name), ["Work"], "the session still lists the folder it opened")
        try FileManager.default.setAttributes([.posixPermissions: 0o644], ofItemAtPath: file.path)
        XCTAssertEqual(String(decoding: try Data(contentsOf: file), as: UTF8.self), String(decoding: kept, as: UTF8.self))
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.appendingPathExtension("bad").path), "a file that reads is not set aside")
    }

    func testAFileThatDoesNotReadIsMovedAsideAndTheListStartsEmpty() throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("not json".utf8).write(to: file)
        let store = WorkspaceStore(file: file)
        XCTAssertEqual(store.workspaces, [])
        store.opened(folder("Work"))
        XCTAssertEqual(try String(contentsOf: file.appendingPathExtension("bad"), encoding: .utf8), "not json")
        XCTAssertEqual(WorkspaceStore(file: file).workspaces.map(\.name), ["Work"])
    }
}

private extension NSColor {
    func resolvedCGColor(in name: NSAppearance.Name) -> CGColor {
        var color = cgColor
        NSAppearance(named: name)?.performAsCurrentDrawingAppearance { color = self.cgColor }
        return color
    }
}

/// M34.2 through the model and Settings.
@MainActor
final class WorkspaceListTests: XCTestCase {
    private var base: URL!
    private let storage = MemorySettings()

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("WorkspaceListTests-\(UUID().uuidString)")
        for name in ["Notes", "Work"] {
            try FileManager.default.createDirectory(at: base.appendingPathComponent(name), withIntermediateDirectories: true)
        }
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func model() -> AppModel {
        let model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("snapshots")
        model.backupsBase = base.appendingPathComponent("backups")
        model.retrievalFolder = base.appendingPathComponent("Retrieval")
        return model
    }

    func testEachFolderChosenJoinsTheModelsList() async throws {
        let model = model()
        try await model.choose(base.appendingPathComponent("Notes"), remember: false)
        try await model.choose(base.appendingPathComponent("Work"), remember: false)
        await model.stopWatching()
        XCTAssertEqual(model.workspaceRows.map(\.name), ["Work", "Notes"])
        XCTAssertEqual(model.workspaceRows.map(\.current), [true, false])
    }

    /// The open folder stays on the list, since it would join again on the next launch.
    func testTheCurrentWorkspaceIsNotRemoved() async throws {
        let model = model()
        try await model.choose(base.appendingPathComponent("Notes"), remember: false)
        try await model.choose(base.appendingPathComponent("Work"), remember: false)
        await model.stopWatching()
        let work = base.appendingPathComponent("Work").standardizedFileURL.path
        let notes = base.appendingPathComponent("Notes").standardizedFileURL.path
        XCTAssertFalse(model.removeWorkspace(work))
        XCTAssertTrue(model.removeWorkspace(notes))
        XCTAssertEqual(model.workspaceRows.map(\.name), ["Work"])
    }

    func testSettingsShowsTheRowsAndSendsARenameAndARemove() {
        let settings = SettingsModel()
        let rows = [
            WorkspaceRow(path: "/Users/someone/Notes", name: "Notes", missing: false, current: true),
            WorkspaceRow(path: "/Volumes/Stick/Notes", name: "Stick", missing: true, current: false),
        ]
        var renamed: [String] = []
        var removed: [String] = []
        settings.onRenameWorkspace = { renamed.append("\($0)=\($1)") }
        settings.onRemoveWorkspace = { removed.append($0) }
        settings.show(workspaces: rows)
        XCTAssertEqual(settings.workspaces, rows)
        settings.renameWorkspace("/Users/someone/Notes", to: "Personal")
        settings.removeWorkspace("/Volumes/Stick/Notes")
        XCTAssertEqual(renamed, ["/Users/someone/Notes=Personal"])
        XCTAssertEqual(removed, ["/Volumes/Stick/Notes"])
        XCTAssertEqual(settings.workspaceDetail(rows[0]), "Open now · /Users/someone/Notes", "M34.F2: the open one says why its Remove is off")
        XCTAssertEqual(settings.workspaceDetail(rows[1]), "Missing · /Volumes/Stick/Notes")
    }

    /// Draws General with two workspaces into build/settings-look/ for the box's evidence. Runs only
    /// with SETTINGS_LOOK=1, and never puts a window on screen.
    func testGeneralWithWorkspacesLook() throws {
        guard ProcessInfo.processInfo.environment["SETTINGS_LOOK"] == "1" else { throw XCTSkip("the look runs by hand") }
        let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        let out = repo.appendingPathComponent("build/settings-look")
        try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        for (name, appearance) in [("light", NSAppearance.Name.aqua), ("dark", .darkAqua)] {
            let settings = SettingsModel()
            settings.folder = URL(fileURLWithPath: NSHomeDirectory()).appendingPathComponent("Documents/Margin")
            settings.show(workspaces: [
                WorkspaceRow(path: NSHomeDirectory() + "/Documents/Margin", name: "Margin", missing: false, current: true),
                WorkspaceRow(path: NSHomeDirectory() + "/Work/Notes", name: "Work", missing: false, current: false),
                WorkspaceRow(path: "/Volumes/Stick/Notes", name: "Stick", missing: true, current: false),
            ])
            settings.show(repositories: [Repository(name: "api", path: NSHomeDirectory() + "/code/api"), Repository(name: "web", path: NSHomeDirectory() + "/code/web")], problem: nil)
            let hosting = NSHostingView(rootView: SettingsView(model: settings))
            hosting.appearance = NSAppearance(named: appearance)
            let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 640, height: 640), styleMask: [.titled], backing: .buffered, defer: false)
            window.appearance = NSAppearance(named: appearance)
            window.contentView = hosting
            hosting.layoutSubtreeIfNeeded()
            hosting.wantsLayer = true
            hosting.layer?.backgroundColor = NSColor.windowBackgroundColor.resolvedCGColor(in: appearance)
            let rep = try XCTUnwrap(hosting.bitmapImageRepForCachingDisplay(in: hosting.bounds))
            hosting.cacheDisplay(in: hosting.bounds, to: rep)
            try XCTUnwrap(rep.representation(using: .png, properties: [:])).write(to: out.appendingPathComponent("workspaces-\(name).png"))
        }
    }
}

private final class Seen: @unchecked Sendable {
    private let lock = NSLock()
    private var list: [Bool] = []

    func add(_ main: Bool) {
        lock.lock()
        list.append(main)
        lock.unlock()
    }

    var calls: [Bool] {
        lock.lock()
        defer { lock.unlock() }
        return list
    }
}
