import XCTest
@testable import Margin

/// M24.221: Link turns a note's unlinked mentions of the open note into wikilinks.
final class LinkMentionsTextTests: XCTestCase {
    func testEachMentionBecomesAWikilinkKeepingItsWordsAsTheAliasWhereTheyDiffer() {
        let both = UnlinkedMentions.linked("the plan and the Plan\n", title: "Plan", target: "Plan")
        XCTAssertEqual(both.text, "the [[Plan|plan]] and the [[Plan]]\n")
        XCTAssertEqual(both.count, 2)
        let path = UnlinkedMentions.linked("the Plan\n", title: "Plan", target: "Work/Plan")
        XCTAssertEqual(path.text, "the [[Work/Plan|Plan]]\n")
        let left = UnlinkedMentions.linked("[[Plan]] and `plan` and planning and plan\n", title: "Plan", target: "Plan")
        XCTAssertEqual(left.text, "[[Plan]] and `plan` and planning and [[Plan|plan]]\n")
        XCTAssertEqual(left.count, 1)
        XCTAssertEqual(UnlinkedMentions.linked("nothing\n", title: "Plan", target: "Plan").count, 0)
    }

    func testTheTargetIsTheTitleUnlessAnotherNoteSharesIt() {
        let plan = NoteMeta(id: NoteID(relativePath: "Work/Plan.md"), title: "Plan", folder: "Work", modified: .distantPast, size: 0)
        let other = NoteMeta(id: NoteID(relativePath: "Home/Plan.md"), title: "Plan", folder: "Home", modified: .distantPast, size: 0)
        XCTAssertEqual(LinkRoute.wikilinkTarget(for: plan.id, among: [plan]), "Plan")
        XCTAssertEqual(LinkRoute.wikilinkTarget(for: plan.id, among: [plan, other]), "Work/Plan")
        XCTAssertEqual(LinkRoute.wikilinkText(for: plan.id, among: [plan, other]), "[[Work/Plan]]")
        XCTAssertEqual(LinkRoute.wikilinkTarget(for: other.id, among: [plan, other]), "Home/Plan", "a bare title two notes share is not written, whichever it would reach")
    }
}

@MainActor
final class LinkMentionsModelTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let plan = NoteID(relativePath: "Plan.md")
    private let draft = NoteID(relativePath: "Draft.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("LinkMentionsModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        for (path, text) in ["Plan.md": "# Plan\n", "Draft.md": "the plan and the Plan\n", "Other.md": "nothing\n"] {
            try Data(text.utf8).write(to: root.appendingPathComponent(path))
        }
        try Data([0x70, 0x6C, 0x61, 0x6E, 0x20, 0xFF, 0x0A]).write(to: root.appendingPathComponent("Bad.md"))
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.open(plan)
        editor.sent = []
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private func text(_ path: String) throws -> String { try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8) }
    private var notices: [String] { editor.sent.compactMap { if case .notice(let notice) = $0 { notice.text } else { nil } } }
    private var backlinks: [Backlinks] { editor.sent.compactMap { if case .backlinks(let sent) = $0 { sent } else { nil } } }

    func testLinkWritesTheMentionsAndTheNoteMovesToTheLinkingNotes() async throws {
        await model.linkMentions(LinkMentions(id: plan, epoch: model.epoch, note: draft))
        XCTAssertEqual(try text("Draft.md"), "the [[Plan|plan]] and the [[Plan]]\n")
        XCTAssertEqual(notices, ["Linked 2 mentions of Plan in Draft."])
        XCTAssertEqual(backlinks.last, Backlinks(id: plan, notes: [BacklinkNote(id: draft, title: "Draft", folder: "")], mentions: [MentionNote(id: NoteID(relativePath: "Bad.md"), title: "Bad", folder: "", count: 1)]), "Bad.md still names Plan, and Draft.md links to it now")
    }

    /// Two notes named Plan: the link names the open one by its path, as Copy Wikilink does.
    func testATitleTwoNotesShareIsLinkedByItsPath() async throws {
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Work"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Home"), withIntermediateDirectories: true)
        try Data("# Plan\n".utf8).write(to: root.appendingPathComponent("Work/Plan.md"))
        try Data("# Plan\n".utf8).write(to: root.appendingPathComponent("Home/Plan.md"))
        try Data("a plan\n".utf8).write(to: root.appendingPathComponent("One.md"))
        await model.apply(FolderEvents(paths: ["Work/Plan.md", "Home/Plan.md", "One.md"].map { root.appendingPathComponent($0).path }, rescan: false))
        let work = NoteID(relativePath: "Work/Plan.md")
        await model.open(work)
        editor.sent = []
        await model.linkMentions(LinkMentions(id: work, epoch: model.epoch, note: NoteID(relativePath: "One.md")))
        XCTAssertEqual(try text("One.md"), "a [[Work/Plan|plan]]\n")
        XCTAssertEqual(notices, ["Linked 1 mention of Plan in One."])
    }

    func testLinkRefusesWhatItCannotDoAndSaysWhyWhereItCan() async throws {
        await model.linkMentions(LinkMentions(id: plan, epoch: model.epoch - 1, note: draft))
        await model.linkMentions(LinkMentions(id: NoteID(relativePath: "Other.md"), epoch: model.epoch, note: draft))
        await model.linkMentions(LinkMentions(id: plan, epoch: model.epoch, note: plan))
        await model.linkMentions(LinkMentions(id: plan, epoch: model.epoch, note: NoteID(relativePath: "Gone.md")))
        XCTAssertEqual(notices, [])
        XCTAssertEqual(try text("Draft.md"), "the plan and the Plan\n")
        await model.linkMentions(LinkMentions(id: plan, epoch: model.epoch, note: NoteID(relativePath: "Other.md")))
        await model.linkMentions(LinkMentions(id: plan, epoch: model.epoch, note: NoteID(relativePath: "Bad.md")))
        XCTAssertEqual(notices, ["Other no longer mentions Plan.", "Bad opens read-only or could not be read, so Margin left it alone."])
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Bad.md")), Data([0x70, 0x6C, 0x61, 0x6E, 0x20, 0xFF, 0x0A]))
    }
}
