import XCTest
@testable import Margin

/// M24.181: the open note merges into another, which keeps both texts, and the links follow.
@MainActor
final class MergeNoteTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let harbour = NoteID(relativePath: "Notes/Harbour.md")
    private let plan = NoteID(relativePath: "Plan.md")
    private let source = "# Harbour\n\nForty. See [[#Light]] and [[Harbour#Light]].\n\n![map](attachments/map.png)\n\n## Light\n\nLow.\n"
    private var asked: [AppModel.MergeQuestion] = []

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("MergeNoteTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Notes"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Work"), withIntermediateDirectories: true)
        try write("Notes/Harbour.md", source)
        try write("Plan.md", "# Plan\n\nSee [[Harbour#Light]].\n")
        try write("Work/Draft.md", "[h](../Notes/Harbour.md#light) and [[Harbour|the harbour]] and [[Harbour]].\n")
        try write("Other.md", "[[Plan]] only.\n")
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        model.trashItem = NoteStoreTests.trash(into: root.appendingPathExtension("trash"))
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.open(harbour)
        asked = []
        editor.sent = []
    }

    override func tearDown() async throws {
        try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: root.appendingPathComponent("Notes").path)
        for suffix in ["", "snapshots", "trash"] {
            try? FileManager.default.removeItem(at: suffix.isEmpty ? root : root.appendingPathExtension(suffix))
        }
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    private func read(_ path: String) throws -> String {
        String(decoding: try Data(contentsOf: root.appendingPathComponent(path)), as: UTF8.self)
    }

    private func exists(_ path: String) -> Bool {
        FileManager.default.fileExists(atPath: root.appendingPathComponent(path).path)
    }

    private func merge(into: NoteID? = nil, epoch: Int? = nil, id: NoteID? = nil, _ answer: Bool, meanwhile: (() throws -> Void)? = nil) async {
        await model.mergeNote(MergeNote(id: id ?? harbour, epoch: epoch ?? model.epoch, into: into ?? plan)) { question in
            self.asked.append(question)
            try? meanwhile?()
            return answer
        }
    }

    private var notices: [String] {
        editor.sent.compactMap { if case .notice(let notice) = $0 { notice.text } else { nil } }
    }

    func testTheQuestionNamesBothNotesAndCountsTheLinksToTheOpenNoteByNote() async throws {
        await merge(false)
        // The open note's own links to itself move with its text and are not counted.
        XCTAssertEqual(asked, [AppModel.MergeQuestion(source: "Harbour", target: "Plan", notes: [
            AppModel.LinkCount(title: "Draft", count: 3), AppModel.LinkCount(title: "Plan", count: 1),
        ])])
        XCTAssertEqual(asked.first?.links, 4)
    }

    func testCancelChangesNothing() async throws {
        await merge(false)
        XCTAssertEqual(try read("Plan.md"), "# Plan\n\nSee [[Harbour#Light]].\n")
        XCTAssertEqual(try read("Notes/Harbour.md"), source)
        XCTAssertEqual(try read("Work/Draft.md"), "[h](../Notes/Harbour.md#light) and [[Harbour|the harbour]] and [[Harbour]].\n")
        XCTAssertEqual(model.openNote, harbour)
    }

    func testMergingAppendsTheTextTrashesTheNoteAndPointsEveryLinkAtTheTarget() async throws {
        await merge(true)
        XCTAssertEqual(try read("Plan.md"), "# Plan\n\nSee [[Plan#Light]].\n\n# Harbour\n\nForty. See [[#Light]] and [[Plan#Light]].\n\n![map](Notes/attachments/map.png)\n\n## Light\n\nLow.\n")
        XCTAssertFalse(exists("Notes/Harbour.md"))
        let trashed = try FileManager.default.contentsOfDirectory(at: root.appendingPathExtension("trash"), includingPropertiesForKeys: nil)
        XCTAssertEqual(try trashed.map { try String(contentsOf: $0, encoding: .utf8) }, [source], "the Trash holds the merged note's text")
        XCTAssertEqual(trashed.map { $0.lastPathComponent.hasSuffix(" Harbour.md") }, [true])
        XCTAssertEqual(try read("Work/Draft.md"), "[h](../Plan.md#light) and [[Plan|the harbour]] and [[Plan]].\n")
        XCTAssertEqual(try read("Other.md"), "[[Plan]] only.\n")
        XCTAssertEqual(model.openNote, plan)
        XCTAssertFalse(model.notes.contains { $0.id == harbour }, "the list no longer holds the merged note")
        // Tabs and the reference pane follow the merged note to the target.
        XCTAssertTrue(editor.sent.contains(.noteMoved(NoteMoved(from: harbour, to: plan))))
        XCTAssertEqual(notices, [])
    }

    func testTheOpenNotesUnsavedTextIsSavedFirstAndMerged() async throws {
        // A second answer stands for text typed later, which must not bring the merged note back when the target opens.
        editor.flushReplies = [
            FlushResult(id: harbour, epoch: model.epoch, version: 1, text: "# Harbour\n\nTyped.\n"),
            FlushResult(id: harbour, epoch: model.epoch, version: 2, text: "# Harbour\n\nTyped later.\n"),
        ]
        await merge(true)
        XCTAssertEqual(try read("Plan.md"), "# Plan\n\nSee [[Plan#Light]].\n\n# Harbour\n\nTyped.\n")
        XCTAssertFalse(exists("Notes/Harbour.md"))
        XCTAssertEqual(model.openNote, plan)
    }

    func testASaveThatFailsLeavesBothNotesAndSaysSo() async throws {
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: root.appendingPathComponent("Notes").path)
        editor.flushReply = FlushResult(id: harbour, epoch: model.epoch, version: 1, text: "# Harbour\n\nTyped.\n")
        await merge(true)
        XCTAssertEqual(asked, [])
        XCTAssertEqual(try read("Plan.md"), "# Plan\n\nSee [[Harbour#Light]].\n")
        XCTAssertEqual(model.openNote, harbour)
        XCTAssertEqual(notices, ["Margin could not save Harbour, so nothing was merged."])
    }

    func testATargetThatChangedOnDiskWhileAskingLeavesBothNotesAndSaysSo() async throws {
        await merge(true) { try self.write("Plan.md", "# Plan\n\nEdited elsewhere.\n") }
        XCTAssertEqual(try read("Plan.md"), "# Plan\n\nEdited elsewhere.\n")
        XCTAssertEqual(try read("Notes/Harbour.md"), source)
        XCTAssertEqual(try read("Work/Draft.md"), "[h](../Notes/Harbour.md#light) and [[Harbour|the harbour]] and [[Harbour]].\n")
        XCTAssertEqual(model.openNote, harbour)
        XCTAssertEqual(notices, ["Plan changed on disk meanwhile, so nothing was merged."])
    }

    func testALinkingNoteThatChangedOnDiskKeepsItsTextAndIsCounted() async throws {
        await merge(true) { try self.write("Work/Draft.md", "[[Harbour]] edited.\n") }
        XCTAssertEqual(try read("Work/Draft.md"), "[[Harbour]] edited.\n")
        XCTAssertFalse(exists("Notes/Harbour.md"))
        XCTAssertEqual(notices, ["1 note changed on disk meanwhile and still links to Harbour."])
    }

    func testATargetMarginCannotWriteLeavesBothNotesAndSaysSo() async throws {
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: root.path)
        defer { try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: root.path) }
        await merge(true)
        XCTAssertEqual(try read("Plan.md"), "# Plan\n\nSee [[Harbour#Light]].\n")
        XCTAssertEqual(try read("Notes/Harbour.md"), source)
        XCTAssertEqual(model.openNote, harbour)
        XCTAssertEqual(notices, ["Margin could not write Plan, so nothing was merged."])
    }

    func testATrashThatRefusesLeavesTheNoteWhereItWasAndSaysSo() async throws {
        model.trashItem = { _ in throw CocoaError(.fileWriteNoPermission) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.open(harbour)
        editor.sent = []
        await merge(true)
        XCTAssertEqual(try read("Notes/Harbour.md"), source)
        XCTAssertEqual(try read("Work/Draft.md"), "[h](../Plan.md#light) and [[Plan|the harbour]] and [[Plan]].\n")
        XCTAssertEqual(model.openNote, plan)
        XCTAssertEqual(notices, ["Margin merged Harbour into Plan but could not move Harbour to the Trash."])
    }

    func testTheMathDefinitionsNoteFollowsItsTextIntoTheTarget() async throws {
        await model.setDefinitions("Notes/Harbour.md")
        await merge(true)
        XCTAssertEqual(model.definitionsNote, "Plan.md")
    }

    func testAReadOnlyNoteOnEitherSideIsRefusedWithNoQuestion() async throws {
        try Data([0x23, 0x20, 0xFF, 0x0A]).write(to: root.appendingPathComponent("Plan.md"))
        await merge(true)
        try Data([0x23, 0x20, 0xFF, 0x0A]).write(to: root.appendingPathComponent("Notes/Harbour.md"))
        await merge(true, meanwhile: nil)
        XCTAssertEqual(asked, [])
        XCTAssertTrue(exists("Notes/Harbour.md"))
        XCTAssertEqual(notices, ["Plan opens read-only or could not be read, so nothing was merged.", "Harbour opens read-only or could not be read, so nothing was merged."])
    }

    func testARequestForAnotherOpeningAnotherNoteOrTheNoteItselfIsRefusedWithNoQuestion() async throws {
        await merge(epoch: model.epoch + 1, true)
        await merge(id: NoteID(relativePath: "Other.md"), true)
        await merge(into: harbour, true)
        await merge(into: NoteID(relativePath: "Gone.md"), true)
        XCTAssertEqual(asked, [])
        XCTAssertEqual(notices, [])
        XCTAssertEqual(try read("Plan.md"), "# Plan\n\nSee [[Harbour#Light]].\n")
        XCTAssertTrue(exists("Notes/Harbour.md"))
    }

    func testANoteWithNoLinkToTheOpenNoteIsNotListedAndTheTargetWithTheMostIsListedFirst() async throws {
        await merge(into: NoteID(relativePath: "Other.md"), false)
        try write("Plan.md", "[[Harbour]] [[Harbour#Light]] [[Harbour|h]] ![[Harbour]]\n")
        await merge(false)
        XCTAssertEqual(asked.map(\.notes), [
            [AppModel.LinkCount(title: "Draft", count: 3), AppModel.LinkCount(title: "Plan", count: 1)],
            [AppModel.LinkCount(title: "Plan", count: 4), AppModel.LinkCount(title: "Draft", count: 3)],
        ])
        XCTAssertEqual(asked.map(\.target), ["Other", "Plan"])
    }

    func testAnotherNoteFromTheBackStackLeadsBackToTheTargetWhereTheMergedNoteWas() async throws {
        await model.open(NoteID(relativePath: "Other.md"))
        await model.open(harbour)
        await model.open(NoteID(relativePath: "Other.md"))
        await model.open(harbour)
        await merge(true)
        await model.goBack()
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Other.md"))
        await model.goBack()
        XCTAssertEqual(model.openNote, plan, "the merged note's place in the back stack is the target's")
    }
}
