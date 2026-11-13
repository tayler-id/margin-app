import XCTest
@testable import Margin

/// M24.18: a section of the open note moves to a note of its own, and the links into it follow.
@MainActor
final class MoveSectionTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let harbour = NoteID(relativePath: "Notes/Harbour.md")
    private let text = "# Harbour\n\nSee [[#Posts]] and [[#Light]].\n\n## Sizes\n\nForty. See [[#Light]].\n\n### Posts\n\nTwelve. Back to [[#Sizes]].\n\n## Light\n\nLow.\n"
    private var asked: [AppModel.SectionMoveQuestion] = []

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("MoveSectionTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Notes"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Work"), withIntermediateDirectories: true)
        try write("Notes/Harbour.md", text)
        try write("Plan.md", "[[Harbour#Sizes]] and [[Harbour#Posts|posts]] and [[Harbour#Light]]\n")
        try write("Work/Draft.md", "[s](../Notes/Harbour.md#sizes) [p](../Notes/Harbour.md#posts)\n")
        try write("Other.md", "[[Harbour]] only.\n")
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.open(harbour)
        asked = []
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    private func read(_ path: String) throws -> String {
        String(decoding: try Data(contentsOf: root.appendingPathComponent(path)), as: UTF8.self)
    }

    /// The Sizes section, from its heading's line to the Light heading's, as the page sends it.
    private var request: MoveSection {
        let from = text.utf16.count - "## Sizes\n\nForty. See [[#Light]].\n\n### Posts\n\nTwelve. Back to [[#Sizes]].\n\n## Light\n\nLow.\n".utf16.count
        let to = text.utf16.count - "## Light\n\nLow.\n".utf16.count
        return MoveSection(id: harbour, epoch: model.epoch, text: text, from: from, to: to, body: "# Sizes\n\nForty. See [[#Light]].\n\n## Posts\n\nTwelve. Back to [[#Sizes]].\n", headings: ["Sizes", "Posts"])
    }

    private func move(_ answer: AppModel.SectionMoveAnswer?, _ request: MoveSection? = nil) async -> HeadingRenamed {
        await model.moveSection(request ?? self.request) { question in
            self.asked.append(question)
            return answer
        }
    }

    /// The open note's text after the page makes the edits.
    private func applied(_ moved: HeadingRenamed) -> String {
        XCTAssertTrue(HeadingRewrite.fit(moved.edits, in: text))
        return HeadingRewrite.applying(moved.edits, to: text)
    }

    func testTheQuestionNamesTheNewNoteAndCountsTheLinksIntoTheSectionByNote() async throws {
        _ = await move(nil)
        // The open note's [[#Posts]] counts, its [[#Light]] does not, and nor does the section's own link to itself.
        XCTAssertEqual(asked, [AppModel.SectionMoveQuestion(heading: "Sizes", note: "Sizes.md", notes: [
            AppModel.LinkCount(title: "Draft", count: 2), AppModel.LinkCount(title: "Plan", count: 2), AppModel.LinkCount(title: "Harbour", count: 1),
        ])])
        XCTAssertEqual(asked.first?.links, 5)
    }

    func testTheNoteWithTheMostLinksIsListedFirstEvenWhenItIsTheOpenOne() async throws {
        let linked = "# Harbour\n\n[[#Sizes]] [[#Sizes|here]] [[#Posts]]\n\n## Sizes\n\nForty.\n\n### Posts\n\nTwelve.\n"
        let from = linked.utf16.count - "## Sizes\n\nForty.\n\n### Posts\n\nTwelve.\n".utf16.count
        _ = await move(nil, MoveSection(id: harbour, epoch: model.epoch, text: linked, from: from, to: linked.utf16.count, body: "# Sizes\n\nForty.\n\n## Posts\n\nTwelve.\n", headings: ["Sizes", "Posts"]))
        XCTAssertEqual(asked.first?.notes, [AppModel.LinkCount(title: "Harbour", count: 3), AppModel.LinkCount(title: "Draft", count: 2), AppModel.LinkCount(title: "Plan", count: 2)])
    }

    func testCancelChangesNothing() async throws {
        let moved = await move(nil)
        XCTAssertEqual(moved, HeadingRenamed(edits: []))
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Notes/Sizes.md").path))
        XCTAssertEqual(try read("Plan.md"), "[[Harbour#Sizes]] and [[Harbour#Posts|posts]] and [[Harbour#Light]]\n")
    }

    func testMovingWithTheLinksWritesTheNewNoteAndPointsEveryLinkAtIt() async throws {
        let moved = await move(.moveAndUpdate)
        // The moved text's link to a heading that stayed names the open note, and its link to itself stays.
        XCTAssertEqual(try read("Notes/Sizes.md"), "# Sizes\n\nForty. See [[Harbour#Light]].\n\n## Posts\n\nTwelve. Back to [[#Sizes]].\n")
        XCTAssertTrue(model.notes.contains { $0.id.relativePath == "Notes/Sizes.md" }, "the list holds the new note")
        XCTAssertEqual(applied(moved), "# Harbour\n\nSee [[Sizes#Posts]] and [[#Light]].\n\n[[Sizes]]\n\n## Light\n\nLow.\n")
        XCTAssertEqual(try read("Plan.md"), "[[Sizes]] and [[Sizes#Posts|posts]] and [[Harbour#Light]]\n")
        XCTAssertEqual(try read("Work/Draft.md"), "[s](../Notes/Sizes.md) [p](../Notes/Sizes.md#posts)\n")
        XCTAssertEqual(try read("Other.md"), "[[Harbour]] only.\n")
        // The open note on disk is the page's to change, through its save.
        XCTAssertEqual(try read("Notes/Harbour.md"), text)
    }

    func testMovingOnlyLeavesTheLinksAsTheyWere() async throws {
        let moved = await move(.moveOnly)
        XCTAssertEqual(try read("Notes/Sizes.md"), "# Sizes\n\nForty. See [[Harbour#Light]].\n\n## Posts\n\nTwelve. Back to [[#Sizes]].\n")
        XCTAssertEqual(applied(moved), "# Harbour\n\nSee [[#Posts]] and [[#Light]].\n\n[[Sizes]]\n\n## Light\n\nLow.\n")
        XCTAssertEqual(try read("Plan.md"), "[[Harbour#Sizes]] and [[Harbour#Posts|posts]] and [[Harbour#Light]]\n")
    }

    func testATakenNameIsNumberedAndTheLinksNameTheNumberedNote() async throws {
        try write("Notes/Sizes.md", "Already here.\n")
        let moved = await move(.moveAndUpdate)
        XCTAssertEqual(asked.first?.note, "Sizes 2.md")
        XCTAssertEqual(try read("Notes/Sizes.md"), "Already here.\n")
        XCTAssertEqual(try read("Notes/Sizes 2.md"), "# Sizes\n\nForty. See [[Harbour#Light]].\n\n## Posts\n\nTwelve. Back to [[#Sizes]].\n")
        XCTAssertEqual(applied(moved), "# Harbour\n\nSee [[Sizes 2#Posts]] and [[#Light]].\n\n[[Sizes 2]]\n\n## Light\n\nLow.\n")
        XCTAssertEqual(try read("Work/Draft.md"), "[s](../Notes/Sizes%202.md) [p](../Notes/Sizes%202.md#posts)\n")
    }

    func testTheLastSectionLeavesTheLinkOnTheNotesLastLine() async throws {
        let from = text.utf16.count - "## Light\n\nLow.\n".utf16.count
        let last = MoveSection(id: harbour, epoch: model.epoch, text: text, from: from, to: text.utf16.count, body: "# Light\n\nLow.\n", headings: ["Light"])
        let moved = await move(.moveAndUpdate, last)
        XCTAssertEqual(applied(moved), "# Harbour\n\nSee [[#Posts]] and [[Light]].\n\n## Sizes\n\nForty. See [[Light]].\n\n### Posts\n\nTwelve. Back to [[#Sizes]].\n\n[[Light]]\n")
    }

    func testTheLinkTakesTheSectionsTrailingNewlinesButNotItsTrailingSpaces() async throws {
        let short = "# Harbour\n\n## Light\n\nLow.  \n"
        let request = MoveSection(id: harbour, epoch: model.epoch, text: short, from: 11, to: short.utf16.count, body: "# Light\n\nLow.\n", headings: ["Light"])
        let moved = await move(.moveAndUpdate, request)
        XCTAssertEqual(asked.first?.notes, [AppModel.LinkCount(title: "Plan", count: 1)], "an open note with no link into the section is not listed")
        XCTAssertEqual(HeadingRewrite.applying(moved.edits, to: short), "# Harbour\n\n[[Light]]\n")
    }

    func testANewNoteWhoseTitleAnotherNoteHasIsLinkedByItsPath() async throws {
        try write("Work/Sizes.md", "Elsewhere.\n")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.open(harbour)
        let moved = await move(.moveAndUpdate)
        XCTAssertEqual(applied(moved), "# Harbour\n\nSee [[Notes/Sizes#Posts]] and [[#Light]].\n\n[[Notes/Sizes]]\n\n## Light\n\nLow.\n")
        XCTAssertEqual(try read("Plan.md"), "[[Notes/Sizes]] and [[Notes/Sizes#Posts|posts]] and [[Harbour#Light]]\n")
    }

    func testARequestForAnotherOpeningOrOutsideTheTextIsRefusedWithNoQuestion() async throws {
        var stale = request
        stale.epoch += 1
        // Each would be asked and cancelled, were it not refused first.
        let refused = await move(nil, stale)
        var outside = request
        outside.to = text.utf16.count + 1
        let wide = await move(nil, outside)
        var headless = request
        headless.headings = []
        let none = await move(nil, headless)
        var other = request
        other.id = NoteID(relativePath: "Plan.md")
        let elsewhere = await move(nil, other)
        XCTAssertEqual([refused, wide, none, elsewhere], [HeadingRenamed(edits: []), HeadingRenamed(edits: []), HeadingRenamed(edits: []), HeadingRenamed(edits: [])])
        XCTAssertEqual(asked, [])
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Notes/Sizes.md").path))
    }

    func testANoteChangedOnDiskBeforeItsLinksAreWrittenKeepsItsTextAndIsCounted() async throws {
        model.whileDelivering = { [self] step in
            guard step == .sectionLinksRead else { return }
            try? write("Plan.md", "[[Harbour#Sizes]] edited\n")
        }
        editor.sent = []
        _ = await move(.moveAndUpdate)
        XCTAssertEqual(try read("Plan.md"), "[[Harbour#Sizes]] edited\n")
        XCTAssertEqual(try read("Work/Draft.md"), "[s](../Notes/Sizes.md) [p](../Notes/Sizes.md#posts)\n")
        let notices = editor.sent.filter { if case .notice = $0 { true } else { false } }
        XCTAssertEqual(notices, [.notice(Notice(text: "1 note changed on disk meanwhile and still links to the section's old place."))])
    }

    func testAFolderThatRefusesTheNewNoteLeavesEverythingAndSaysSo() async throws {
        let notes = root.appendingPathComponent("Notes")
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: notes.path)
        defer { try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: notes.path) }
        editor.sent = []
        let moved = await move(.moveAndUpdate)
        XCTAssertEqual(moved, HeadingRenamed(edits: []))
        XCTAssertEqual(try read("Plan.md"), "[[Harbour#Sizes]] and [[Harbour#Posts|posts]] and [[Harbour#Light]]\n")
        XCTAssertEqual(editor.sent, [.notice(Notice(text: "Margin could not write the new note, so the section stayed where it was."))])
    }
}
