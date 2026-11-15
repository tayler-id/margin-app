import XCTest
@testable import Margin

/// M24.22: an unlinked mention is the open note's title, as whole words, outside links, code and
/// front matter, counted in each other note and sent with the backlinks.
final class UnlinkedMentionsTests: XCTestCase {
    private func count(_ title: String, _ text: String) -> Int {
        UnlinkedMentions.count(of: title, in: text)
    }

    func testATitleCountsAsWholeWordsIgnoringCaseAndDiacritics() {
        XCTAssertEqual(count("Plan", "Plan the plan. PLAN, plán!\n"), 4)
        XCTAssertEqual(count("Plan", "Planning planned airplane\n"), 0)
        XCTAssertEqual(count("Plan", "Plan's draft, (Plan) and Plan-B\n"), 3)
        XCTAssertEqual(count("Trip Plan", "the trip plan and trip  plan\n"), 1)
        XCTAssertEqual(count("Café", "le cafe et le café\n"), 2)
        XCTAssertEqual(count("", "anything\n"), 0)
        XCTAssertEqual(count("Plan", "Plan2 and 2plan\n"), 0)
    }

    func testLinksCodeAndFrontMatterHoldNoUnlinkedMention() {
        XCTAssertEqual(count("Plan", "[[Plan]] and [[Plan|the plan]] and ![[Plan]]\n"), 0)
        XCTAssertEqual(count("Plan", "[the plan](Plan.md) and [x](Plan.md)\n"), 0)
        XCTAssertEqual(count("Plan", "`Plan` and\n```\nPlan\n```\n~~~\nplan\n~~~\n"), 0)
        XCTAssertEqual(count("Plan", "---\ntitle: Plan\n---\nPlan here\n"), 1)
        XCTAssertEqual(count("Plan", "+++\ntitle = 'Plan'\n+++\nPlan here\n"), 1)
        XCTAssertEqual(count("Plan", "```\n~~~\nplan\n```\n"), 0, "tildes do not close a fence of backticks")
        XCTAssertEqual(count("Plan", "```\nplan\n"), 0, "a fence left open runs to the end")
        XCTAssertEqual(count("Plan", "[[Other]] plan [link](x.md) plan `x` plan\n"), 3)
    }
}

/// The mentions reach the page with the backlinks when a note opens.
@MainActor
final class UnlinkedMentionsModelTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("UnlinkedMentionsModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Work"), withIntermediateDirectories: true)
        for (path, text) in [
            "Plan.md": "# Plan\n\nThis plan mentions itself.\n",
            "Draft.md": "the plan and the Plan\n",
            "Work/Linked.md": "see [[Plan]] and plan again\n",
            "Only.md": "only [[Plan]]\n",
            "Code.md": "`plan`\n",
            "Other.md": "nothing\n",
        ] {
            try Data(text.utf8).write(to: root.appendingPathComponent(path))
        }
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.stopWatching()
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    func testOpeningANoteSendsItsMentionsMostFirstBesideItsBacklinks() async throws {
        editor.sent = []
        await model.open(NoteID(relativePath: "Plan.md"))
        let sent = editor.sent.compactMap { if case .backlinks(let backlinks) = $0 { backlinks } else { nil } }
        XCTAssertEqual(sent.last, Backlinks(
            id: NoteID(relativePath: "Plan.md"),
            notes: [BacklinkNote(id: NoteID(relativePath: "Only.md"), title: "Only", folder: ""), BacklinkNote(id: NoteID(relativePath: "Work/Linked.md"), title: "Linked", folder: "Work")],
            mentions: [MentionNote(id: NoteID(relativePath: "Draft.md"), title: "Draft", folder: "", count: 2), MentionNote(id: NoteID(relativePath: "Work/Linked.md"), title: "Linked", folder: "Work", count: 1)]
        ))
    }

    func testMentionsThatChangeAreSentAgainThoughTheBacklinksDoNot() async throws {
        await model.open(NoteID(relativePath: "Plan.md"))
        try Data("plan plan plan\n".utf8).write(to: root.appendingPathComponent("Draft.md"))
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Draft.md").path], rescan: false))
        let sent = editor.sent.compactMap { if case .backlinks(let backlinks) = $0 { backlinks } else { nil } }
        XCTAssertEqual(sent.last?.mentions.first, MentionNote(id: NoteID(relativePath: "Draft.md"), title: "Draft", folder: "", count: 3))
    }

    func testANoteWithMentionsAndNoBacklinksStillSendsThem() async throws {
        try Data("# Draft\n".utf8).write(to: root.appendingPathComponent("Lonely.md"))
        try Data("a lonely word\n".utf8).write(to: root.appendingPathComponent("Other.md"))
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Lonely.md").path, root.appendingPathComponent("Other.md").path], rescan: false))
        editor.sent = []
        await model.open(NoteID(relativePath: "Lonely.md"))
        let sent = editor.sent.compactMap { if case .backlinks(let backlinks) = $0 { backlinks } else { nil } }
        XCTAssertEqual(sent, [Backlinks(id: NoteID(relativePath: "Lonely.md"), notes: [], mentions: [MentionNote(id: NoteID(relativePath: "Other.md"), title: "Other", folder: "", count: 1)])])
    }
}
