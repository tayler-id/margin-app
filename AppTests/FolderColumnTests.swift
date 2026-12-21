import AppKit
import XCTest
@testable import Margin

/// M24.47: the folder column left of the note list.
@MainActor
final class FolderColumnTests: XCTestCase {
    func testTheFoldersBecomeATreeInTheirOrder() {
        let tree = FolderTree.nodes(["Projects", "Projects/Work", "Projects/Work/2026", "Recipes", "Trips/Iceland"])
        XCTAssertEqual(tree, [
            FolderNode(path: "Projects", name: "Projects", children: [
                FolderNode(path: "Projects/Work", name: "Work", children: [FolderNode(path: "Projects/Work/2026", name: "2026", children: [])]),
            ]),
            FolderNode(path: "Recipes", name: "Recipes", children: []),
            FolderNode(path: "Trips", name: "Trips", children: [FolderNode(path: "Trips/Iceland", name: "Iceland", children: [])]),
        ])
        XCTAssertEqual(FolderTree.nodes([]), [])
    }

    func testTheColumnListsAllNotesThenTheFoldersAndOpensTheOneInScope() {
        let column = FolderColumn()
        column.show(["Projects", "Projects/Work", "Projects/Work/2026", "Recipes"], scope: "Projects/Work")
        XCTAssertEqual(column.shownTitles, ["All Notes", "Projects", "Work", "Recipes"], "the folders above the scoped one open, and the rest stay shut")
        XCTAssertEqual(column.chosenTitle, "Work")
        column.show(["Projects", "Projects/Work", "Projects/Work/2026", "Recipes"], scope: nil)
        XCTAssertEqual(column.chosenTitle, "All Notes")
    }

    func testChoosingARowScopesAndShowingTheScopeIsNoChoice() {
        let column = FolderColumn()
        var chosen: [String?] = []
        column.onChoose = { chosen.append($0) }
        column.show(["Projects", "Recipes"], scope: "Recipes")
        XCTAssertEqual(chosen, [], "showing the scope is not a choice")
        column.outline.selectRowIndexes(IndexSet(integer: 1), byExtendingSelection: false)
        column.outline.selectRowIndexes(IndexSet(integer: 0), byExtendingSelection: false)
        XCTAssertEqual(chosen, ["Projects", nil])
    }

    func testTheFolderSettingStartsHiddenAndIsKept() {
        let storage = MemorySettings()
        XCTAssertFalse(AppSettings(defaults: storage).foldersShown)
        AppSettings(defaults: storage).foldersShown = true
        XCTAssertTrue(AppSettings(defaults: storage).foldersShown)
    }

    func testTheColumnFollowsTheModelsFoldersAndAChoiceScopesTheList() async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("FolderColumnTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        let root = base.appendingPathComponent("Notes")
        defer { try? FileManager.default.removeItem(at: base) }
        for path in ["Plan.md", "Projects/Work/Roadmap.md", "Recipes/Bread.md"] {
            let file = root.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data("# \(file.deletingPathExtension().lastPathComponent)\n".utf8).write(to: file)
        }
        let model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("Snapshots")
        model.backupsBase = base.appendingPathComponent("Backups")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        let column = FolderColumn()
        // The wiring holds the list weakly, as the panel owns it.
        let list = NoteListController()
        connectSearch(model: model, field: NSSearchField(), list: list, folders: column)
        await model.search("")
        for _ in 0..<100 where column.shownTitles.count < 3 { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertEqual(column.shownTitles, ["All Notes", "Projects", "Recipes"])
        column.outline.selectRowIndexes(IndexSet(integer: 2), byExtendingSelection: false)
        for _ in 0..<100 where model.scope != "Recipes" { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertEqual(model.scope, "Recipes")
        await model.setScope("Projects/Work")
        for _ in 0..<100 where column.chosenTitle != "Work" { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertEqual(column.shownTitles, ["All Notes", "Projects", "Work", "Recipes"], "the folder menu's scope opens its folders in the column")
        XCTAssertEqual(column.chosenTitle, "Work")
    }
}
