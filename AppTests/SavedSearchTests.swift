import XCTest
@testable import Margin

/// A `.base` file is a saved search (M28.8). Choosing one in the folder menu scopes the list to the
/// notes its filter matches, which native reads from the page, as the page holds Margin's one base parser.
@MainActor
final class SavedSearchTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let work = NoteID(relativePath: "Bases/Open work.base")
    private let workText = "filters:\n  and:\n    - file.hasTag(\"work\")\nviews:\n  - type: table\n"

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("SavedSearchTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Bases"), withIntermediateDirectories: true)
        try write("Plan.md", "---\ntags: [work]\nstatus: draft\n---\nPlan the launch\n")
        try write("Done.md", "---\ntags: [work]\nstatus: done\n---\nShipped\n")
        try write("Home.md", "Paint the hall\n")
        try write("Bases/Open work.base", workText)
        try write("Drafts.base", "filters: 'status == \"draft\"'\n")
        // The newest file, so a list in the order notes arrive would put it first, and by title it is last.
        try write("Zebra.base", "filters: 'status == \"draft\"'\n")
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSinceNow: 60)], ofItemAtPath: root.appendingPathComponent("Zebra.base").path)
        editor = FakeEditor()
        editor.baseFilterReply = { [workText] text in
            text == workText ? BaseFilterReply(filter: .and([.test("file.hasTag(\"work\")")])) : BaseFilterReply(filter: .test("status == \"draft\""))
        }
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
    }

    override func tearDown() async throws {
        await model.stopWatching()
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    private var shown: [String] { model.results.map(\.id.relativePath).sorted() }

    func testEachBaseFileIsASavedSearch_byItsTitle() {
        XCTAssertEqual(model.savedSearches, [SavedSearch(id: NoteID(relativePath: "Drafts.base"), title: "Drafts"), SavedSearch(id: work, title: "Open work"), SavedSearch(id: NoteID(relativePath: "Zebra.base"), title: "Zebra")])
    }

    func testChoosingOneShowsTheNotesItsFilterMatches() async {
        await model.setSavedSearch(work)
        XCTAssertEqual(shown, ["Done.md", "Plan.md"])
        XCTAssertEqual(model.savedSearch, work)
        XCTAssertEqual(model.scopedTotal, 2)
        XCTAssertTrue(editor.sent.contains(.readBaseFilter(ReadBaseFilter(text: workText))), "the page read the base's own text")
    }

    func testTheSearchFieldNarrowsWithinIt() async {
        await model.setSavedSearch(work)
        await model.search("launch")
        XCTAssertEqual(shown, ["Plan.md"])
    }

    func testAFolderScopeEndsIt() async {
        await model.setSavedSearch(work)
        await model.setScope(nil)
        XCTAssertNil(model.savedSearch)
        XCTAssertEqual(shown, ["Bases/Open work.base", "Done.md", "Drafts.base", "Home.md", "Plan.md", "Zebra.base"])
    }

    func testABaseThePageCannotReadShowsNoNotes() async {
        editor.baseFilterReply = { _ in BaseFilterReply(problem: "This base does not parse") }
        await model.setSavedSearch(work)
        XCTAssertEqual(shown, [])
    }

    func testABaseWithNoFilterShowsEveryNote() async {
        editor.baseFilterReply = { _ in BaseFilterReply() }
        await model.setSavedSearch(work)
        XCTAssertEqual(shown, ["Bases/Open work.base", "Done.md", "Drafts.base", "Home.md", "Plan.md", "Zebra.base"])
    }

    /// The index changes as notes do, so each search asks it again rather than keep the first answer.
    func testEachSearchReadsTheIndexAsItIsNow() async throws {
        // The test changes the index without the file, so a late watcher event from setUp's writes
        // would read Home.md from disk again and undo it.
        await model.stopWatching()
        await model.setSavedSearch(work)
        let meta = NoteMeta(id: NoteID(relativePath: "Home.md"), title: "Home", folder: "", modified: Date(), size: 20)
        await model.index.update(meta, text: "---\ntags: [work]\n---\nPaint the hall\n")
        await model.search("")
        XCTAssertEqual(shown, ["Done.md", "Home.md", "Plan.md"])
    }
}
