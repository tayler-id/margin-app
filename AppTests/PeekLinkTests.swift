import XCTest
@testable import Margin

/// M24.23: the note a hovered link names, read for its preview.
@MainActor
final class PeekLinkTests: XCTestCase {
    private var root: URL!
    private var model: AppModel!
    private let planText = "# Plan\n\nIntro.\n\n## Light\n\nBright.\n"

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PeekLinkTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Work"), withIntermediateDirectories: true)
        try Data(planText.utf8).write(to: root.appendingPathComponent("Plan.md"))
        try Data("see [[Plan#Light]]\n".utf8).write(to: root.appendingPathComponent("Work/Draft.md"))
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.open(NoteID(relativePath: "Work/Draft.md"))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    func testAWikilinkGivesItsNoteAndTheHeadingItNames() async {
        let peek = await model.peekLink(PeekLink(wikilink: true, target: "Plan#Light"))
        XCTAssertEqual(peek, LinkPeek(id: NoteID(relativePath: "Plan.md"), title: "Plan", text: planText, heading: "Light", problem: nil))
        let bare = await model.peekLink(PeekLink(wikilink: true, target: " Plan "))
        XCTAssertEqual(bare, LinkPeek(id: NoteID(relativePath: "Plan.md"), title: "Plan", text: planText, heading: nil, problem: nil))
    }

    func testAMarkdownLinkIsReadFromTheOpenNotesFolderWithItsFragment() async {
        let peek = await model.peekLink(PeekLink(wikilink: false, target: "../Plan.md#light"))
        XCTAssertEqual(peek, LinkPeek(id: NoteID(relativePath: "Plan.md"), title: "Plan", text: planText, heading: "light", problem: nil))
        let spaced = await model.peekLink(PeekLink(wikilink: false, target: "../Plan.md#Light%20Shade"))
        XCTAssertEqual(spaced.heading, "Light Shade")
        let gone = await model.peekLink(PeekLink(wikilink: false, target: "Gone.md"))
        XCTAssertEqual(gone, LinkPeek(id: nil, title: nil, text: nil, heading: nil, problem: "No note is named Gone.md."))
    }

    func testAHeadingAloneNamesTheOpenNote() async {
        let peek = await model.peekLink(PeekLink(wikilink: true, target: "#Light"))
        XCTAssertEqual(peek.id, NoteID(relativePath: "Work/Draft.md"))
        XCTAssertEqual(peek.heading, "Light")
    }

    func testALinkToNoNoteOrOutOfMarginSaysWhy() async {
        let gone = await model.peekLink(PeekLink(wikilink: true, target: "Gone"))
        XCTAssertEqual(gone, LinkPeek(id: nil, title: nil, text: nil, heading: nil, problem: "No note is named Gone."))
        let spaced = await model.peekLink(PeekLink(wikilink: true, target: " Gone #Top"))
        XCTAssertEqual(spaced.problem, "No note is named Gone.")
        let web = await model.peekLink(PeekLink(wikilink: false, target: "https://example.com/plan"))
        XCTAssertEqual(web, LinkPeek(id: nil, title: nil, text: nil, heading: nil, problem: "That link opens outside Margin."))
    }

    func testANoteThatLeftTheFolderSaysSo() async throws {
        try FileManager.default.removeItem(at: root.appendingPathComponent("Plan.md"))
        let peek = await model.peekLink(PeekLink(wikilink: true, target: "Plan"))
        XCTAssertEqual(peek, LinkPeek(id: nil, title: nil, text: nil, heading: nil, problem: "Plan.md is no longer in the notes folder."))
    }
}
