import XCTest
@testable import Margin

/// M24.60: Save Layout… keeps the page's tabs and reference note with the panel's columns and size
/// and the mode, and Layouts… puts them back, leaving out a note that is gone.
@MainActor
final class SavedLayoutTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private var applied: [PanelLayout] = []
    private let writing = PanelLayout(listShown: false, foldersShown: true, width: 900, height: 600)

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("SavedLayoutTests-\(UUID().uuidString)")
        let notes = root.appendingPathComponent("Notes")
        try FileManager.default.createDirectory(at: notes.appendingPathComponent("Trip"), withIntermediateDirectories: true)
        for path in ["Pier.md", "Draft.md", "Trip/Plan.md"] {
            try Data("# \(path)\n".utf8).write(to: notes.appendingPathComponent(path))
        }
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathComponent("Snapshots")
        model.backupsBase = root.appendingPathComponent("Backups")
        try await model.choose(notes, remember: false)
        await model.stopWatching()
        applied = []
        model.panelLayout = { [writing] in writing }
        model.applyPanelLayout = { [weak self] in self?.applied.append($0) }
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    func testSavingKeepsThePagesPartWithThePanelAndTheModeAndANameInUseIsReplaced() async {
        await model.setMode(.split)
        XCTAssertFalse(model.saveLayout(SaveLayout(name: "Writing", tabs: ["Pier.md", "Draft.md"], current: 1, reference: "Trip/Plan.md")))
        XCTAssertEqual(model.layoutList(), LayoutList(layouts: [LayoutEntry(name: "Writing", tabs: 2, mode: .split)]))
        await model.setMode(.preview)
        XCTAssertTrue(model.saveLayout(SaveLayout(name: "Writing", tabs: ["Pier.md"], current: 0, reference: nil)))
        XCTAssertEqual(model.layoutList(), LayoutList(layouts: [LayoutEntry(name: "Writing", tabs: 1, mode: .preview)]))
    }

    func testLoadingPutsThePanelAndTheModeBackAndAnswersWithThePagesPart() async {
        await model.setMode(.split)
        model.saveLayout(SaveLayout(name: "Writing", tabs: ["Pier.md", "Draft.md"], current: 1, reference: "Trip/Plan.md"))
        await model.setMode(.edit)
        editor.sent = []
        let page = await model.loadLayout(named: "Writing")
        XCTAssertEqual(page, PageLayout(tabs: ["Pier.md", "Draft.md"], current: 1, reference: "Trip/Plan.md"))
        XCTAssertEqual(applied, [writing])
        XCTAssertEqual(model.mode, .split)
        XCTAssertEqual(editor.sent, [.setMode(SetMode(mode: .split))])
    }

    func testANoteThatIsGoneIsLeftOutOfTheTabsAndAsTheReference() async {
        model.saveLayout(SaveLayout(name: "Writing", tabs: ["Pier.md", "Gone.md", "Draft.md"], current: 2, reference: "Gone.md"))
        let page = await model.loadLayout(named: "Writing")
        XCTAssertEqual(page, PageLayout(tabs: ["Pier.md", "Draft.md"], current: 1, reference: nil))
        model.saveLayout(SaveLayout(name: "Current gone", tabs: ["Pier.md", "Gone.md", "Draft.md"], current: 1, reference: nil))
        let before = await model.loadLayout(named: "Current gone")
        XCTAssertEqual(before, PageLayout(tabs: ["Pier.md", "Draft.md"], current: 0, reference: nil), "the tab before the one that is gone")
        model.saveLayout(SaveLayout(name: "First gone", tabs: ["Gone.md", "Pier.md"], current: 0, reference: nil))
        let after = await model.loadLayout(named: "First gone")
        XCTAssertEqual(after, PageLayout(tabs: ["Pier.md"], current: 0, reference: nil), "or the one after it when it was first")
    }

    func testAnUnknownLayoutSaysSoAndChangesNothing() async {
        let page = await model.loadLayout(named: "Nope")
        XCTAssertEqual(page, PageLayout(problem: "No layout is saved as Nope."))
        XCTAssertEqual(applied, [])
        XCTAssertEqual(model.mode, .edit)
    }

    func testDeletingTakesTheLayoutOut() {
        model.saveLayout(SaveLayout(name: "Writing", tabs: ["Pier.md"], current: 0, reference: nil))
        model.saveLayout(SaveLayout(name: "Reading", tabs: ["Pier.md"], current: 0, reference: nil))
        model.deleteLayout(named: "Writing")
        XCTAssertEqual(model.layoutList(), LayoutList(layouts: [LayoutEntry(name: "Reading", tabs: 1, mode: .edit)]))
    }
}
