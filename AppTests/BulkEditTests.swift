import XCTest
@testable import Margin

/// Renaming or setting a tag or property across a folder (M28.9). Each note changes only that key, a
/// note that cannot take the change is held back with the reason, and one undo restores the set.
@MainActor
final class BulkEditTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let files: [String: String] = [
        "Plan.md": "---\ntags: [work, home]\nstatus:   draft   # keep\n---\nPlan #work/launch and `#work`\n",
        "Notes.md": "---\ntags:\n  - work\n---\n#work here\n",
        "Home.md": "Nothing here\n",
        "Status.md": "---\nstatus: done\nstate: old\n---\nBody\n",
        "Toml.md": "+++\nstatus = 'x'\n+++\nNo tags\n",
    ]

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("BulkEditTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        for (path, text) in files { try Data(text.utf8).write(to: root.appendingPathComponent(path)) }
        editor = FakeEditor()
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

    private func text(_ path: String) throws -> String {
        try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8)
    }

    private func unchanged(except changed: Set<String>, file: StaticString = #filePath, line: UInt = #line) throws {
        for (path, original) in files where !changed.contains(path) {
            XCTAssertEqual(try text(path), original, "\(path) kept every byte", file: file, line: line)
        }
    }

    private func ids(_ paths: String...) -> [NoteID] { paths.map { NoteID(relativePath: $0) } }

    func testTheCountComesFirst_fromTheIndex() async {
        let tagged = await model.notes(for: .renameTag(from: "work", to: "job"))
        XCTAssertEqual(tagged, ids("Notes.md", "Plan.md"))
        let withStatus = await model.notes(for: .renameProperty(from: "status", to: "state"))
        XCTAssertEqual(withStatus, ids("Plan.md", "Status.md"))
        let listed = await model.notes(for: .setProperty(key: "priority", value: .number(2), notes: ids("Home.md")))
        XCTAssertEqual(listed, ids("Home.md"))
    }

    func testRenamingATagChangesEachTagAndNothingElse() async throws {
        let result = await model.apply(.renameTag(from: "work", to: "job"))
        XCTAssertEqual(result, AcrossResult(applied: ids("Notes.md", "Plan.md"), held: []))
        XCTAssertEqual(try text("Plan.md"), "---\ntags: [job, home]\nstatus:   draft   # keep\n---\nPlan #job/launch and `#work`\n")
        XCTAssertEqual(try text("Notes.md"), "---\ntags:\n  - job\n---\n#job here\n")
        try unchanged(except: ["Plan.md", "Notes.md"])
        let searched = await model.index.search("tag:job").map(\.id)
        XCTAssertEqual(Set(searched), Set(ids("Notes.md", "Plan.md")), "the index reads the new tag")
    }

    func testRenamingAPropertyKeepsItsValueBytes_andHoldsANoteThatHasTheNewName() async throws {
        let result = await model.apply(.renameProperty(from: "status", to: "state"))
        XCTAssertEqual(result, AcrossResult(applied: ids("Plan.md"), held: [AcrossHeld(id: NoteID(relativePath: "Status.md"), reason: "Status.md already has state, so Margin left it alone.")]))
        XCTAssertEqual(try text("Plan.md"), "---\ntags: [work, home]\nstate:   draft   # keep\n---\nPlan #work/launch and `#work`\n")
        try unchanged(except: ["Plan.md"])
    }

    func testSettingAPropertyOnListedNotesWritesThatKeyAlone() async throws {
        let result = await model.apply(.setProperty(key: "priority", value: .number(2), notes: ids("Plan.md", "Home.md", "Toml.md")))
        XCTAssertEqual(result, AcrossResult(applied: ids("Home.md", "Plan.md"), held: [AcrossHeld(id: NoteID(relativePath: "Toml.md"), reason: "Toml.md keeps its front matter in TOML, so Margin left it alone.")]))
        XCTAssertEqual(try text("Plan.md"), "---\ntags: [work, home]\nstatus:   draft   # keep\npriority: 2\n---\nPlan #work/launch and `#work`\n")
        XCTAssertEqual(try text("Home.md"), "---\npriority: 2\n---\nNothing here\n")
        try unchanged(except: ["Plan.md", "Home.md"])
    }

    func testOneUndoRestoresTheWholeSet() async throws {
        _ = await model.apply(.renameTag(from: "work", to: "job"))
        let undone = await model.undoBulk()
        XCTAssertEqual(undone, AcrossResult(applied: ids("Notes.md", "Plan.md"), held: []))
        try unchanged(except: [])
        let again = await model.undoBulk()
        XCTAssertEqual(again, AcrossResult(applied: [], held: []), "a second undo has nothing to do")
    }

    func testUndoLeavesANoteChangedSince() async throws {
        _ = await model.apply(.renameTag(from: "work", to: "job"))
        try Data("changed after\n".utf8).write(to: root.appendingPathComponent("Notes.md"))
        let undone = await model.undoBulk()
        XCTAssertEqual(undone, AcrossResult(applied: ids("Plan.md"), held: [AcrossHeld(id: NoteID(relativePath: "Notes.md"), reason: "Notes.md changed since, so Margin left it alone.")]))
        XCTAssertEqual(try text("Notes.md"), "changed after\n")
    }

    func testANameMarginCannotWriteSaysWhy() {
        XCTAssertEqual(AppModel.problem(with: .renameTag(from: "work", to: "two words")), "A tag holds letters, digits, _, - and /, so \"two words\" cannot be one.")
        XCTAssertEqual(AppModel.problem(with: .renameTag(from: "work", to: "")), "Name the new tag.")
        XCTAssertEqual(AppModel.problem(with: .renameProperty(from: "status", to: "tags")), "tags holds a note's tags, so Rename Tag changes those.")
        XCTAssertEqual(AppModel.problem(with: .renameProperty(from: "status", to: " ")), "Name the new property.")
        XCTAssertEqual(AppModel.problem(with: .renameProperty(from: "status", to: "status")), "The new name is the old one.")
        XCTAssertNil(AppModel.problem(with: .renameTag(from: "work", to: "job/launch")))
        XCTAssertNil(AppModel.problem(with: .setProperty(key: "due date", value: .date("2026-12-01"), notes: [])))
    }
}
