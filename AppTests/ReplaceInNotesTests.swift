import XCTest
@testable import Margin

/// Replace in Notes (M24.20): the preview comes before anything is written, each note is written
/// over the bytes it read, a note that cannot take the change is held back with the reason, and one
/// undo restores the set.
@MainActor
final class ReplaceInNotesTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let files: [String: String] = [
        "Plan.md": "Buy oat milk and OAT bran.\nNothing else\n",
        "Café.md": "Le Café ouvre.\n",
        "Home.md": "Nothing here\n",
        "Slow.md": String(repeating: "a", count: 30) + "\n",
    ]
    /// Not UTF-8, so the note opens read-only.
    private let badBytes = Data([0x6F, 0x61, 0x74, 0x20, 0xFF, 0x0A])

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("ReplaceInNotesTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        for (path, text) in files { try Data(text.utf8).write(to: root.appendingPathComponent(path)) }
        try badBytes.write(to: root.appendingPathComponent("Bad.md"))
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
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Bad.md")), badBytes, "Bad.md kept every byte", file: file, line: line)
    }

    private func ids(_ paths: String...) -> [NoteID] { paths.map { NoteID(relativePath: $0) } }

    func testThePreviewCountsTheMatchesAndShowsEachChangedLineBeforeAnythingChanges() async throws {
        let preview = await model.replacePreview("oat", with: "rice")
        XCTAssertEqual(preview, ReplacePreview(notes: [
            ReplacePreview.Note(id: NoteID(relativePath: "Plan.md"), title: "Plan", count: 2, lines: [
                [.kept("Buy "), .removed("oat"), .added("rice"), .kept(" milk and "), .removed("OAT"), .added("rice"), .kept(" bran.")],
            ]),
        ]))
        XCTAssertEqual(preview.matches, 2)
        let none = await model.replacePreview("zebra", with: "x")
        XCTAssertEqual(none, ReplacePreview(notes: []))
        try unchanged(except: [])
    }

    /// The index can hold text a note no longer has, and the preview reads the note itself.
    func testThePreviewLeavesOutANoteWhoseTextNoLongerHoldsTheFind() async throws {
        await model.stopWatching()
        try Data("Changed here\n".utf8).write(to: root.appendingPathComponent("Home.md"))
        let preview = await model.replacePreview("nothing", with: "All")
        XCTAssertEqual(preview.notes.map(\.id), ids("Plan.md"))
    }

    func testANewerEditCancelsTheReadOfAnOlderOne() async {
        let older = Task { await model.replacePreview("nothing", with: "All") }
        older.cancel()
        let read = await older.value
        XCTAssertEqual(read, ReplacePreview(notes: []))
    }

    func testFindIgnoresCaseAndDiacriticsAsTheFindBarDoes() async throws {
        let preview = await model.replacePreview("CAFE", with: "bistro")
        XCTAssertEqual(preview.notes.map(\.id), ids("Café.md"))
        let result = await model.apply(.replaceText(find: "CAFE", with: "bistro"))
        XCTAssertEqual(result, AcrossResult(applied: ids("Café.md"), held: []))
        XCTAssertEqual(try text("Café.md"), "Le bistro ouvre.\n")
        try unchanged(except: ["Café.md"])
    }

    func testReplaceWritesEachNoteAndHoldsBackOneThatOpensReadOnly() async throws {
        let result = await model.apply(.replaceText(find: "oat", with: "rice"))
        XCTAssertEqual(result.applied, ids("Plan.md"))
        XCTAssertEqual(result.held.map(\.id), ids("Bad.md"))
        XCTAssertEqual(try text("Plan.md"), "Buy rice milk and rice bran.\nNothing else\n")
        try unchanged(except: ["Plan.md"])
        let searched = await model.index.search("rice").map(\.id)
        XCTAssertEqual(searched, ids("Plan.md"), "the index reads the new text")
    }

    func testOneUndoPutsBackTheWholeSet() async throws {
        let result = await model.apply(.replaceText(find: "nothing", with: "All"))
        XCTAssertEqual(result, AcrossResult(applied: ids("Home.md", "Plan.md"), held: []))
        XCTAssertEqual(try text("Home.md"), "All here\n")
        let undone = await model.undoBulk()
        XCTAssertEqual(undone, AcrossResult(applied: ids("Home.md", "Plan.md"), held: []))
        try unchanged(except: [])
    }

    /// The text typed in the open note is saved before the notes are chosen, so a match that is
    /// only in the typed text is replaced too, and the page gets the note's new text.
    func testTheOpenNoteIsSavedFirstSoTheReplaceReachesWhatWasTyped() async throws {
        let home = NoteID(relativePath: "Home.md")
        await model.open(home)
        editor.flushReply = FlushResult(id: home, epoch: model.epoch, version: 1, text: "Home has oat\n")
        editor.sent = []
        let result = await model.apply(.replaceText(find: "oat", with: "rice"))
        XCTAssertEqual(result.applied, ids("Home.md", "Plan.md"))
        XCTAssertEqual(try text("Home.md"), "Home has rice\n")
        XCTAssertTrue(editor.sent.contains(.applyExternalText(ApplyExternalText(id: home, text: "Home has rice\n"))), "the page gets the note's new text")
    }

    /// M24.201: a pattern reads every note, counts diacritics as the find bar's pattern does, and
    /// expands its replacement from each match.
    func testAPatternPreviewsAndReplacesWithGroupsFromEachMatch() async throws {
        let preview = await model.replacePreview("(o)at", with: "$1ats", pattern: true)
        XCTAssertEqual(preview, ReplacePreview(notes: [
            ReplacePreview.Note(id: NoteID(relativePath: "Plan.md"), title: "Plan", count: 2, lines: [
                [.kept("Buy "), .removed("oat"), .added("oats"), .kept(" milk and "), .removed("OAT"), .added("Oats"), .kept(" bran.")],
            ]),
        ]))
        let cafe = await model.replacePreview("cafe", with: "x", pattern: true)
        XCTAssertEqual(cafe, ReplacePreview(notes: []), "a pattern counts diacritics")
        let result = await model.apply(.replaceText(find: "(o)at", with: "$1ats", pattern: true))
        XCTAssertEqual(result.applied, ids("Plan.md"))
        XCTAssertEqual(try text("Plan.md"), "Buy oats milk and Oats bran.\nNothing else\n")
        try unchanged(except: ["Plan.md"])
        let undone = await model.undoBulk()
        XCTAssertEqual(undone.applied, ids("Plan.md"))
        try unchanged(except: [])
    }

    func testAPatternThatDoesNotCompileOrRunsTooLongSaysSoAndChangesNothing() async throws {
        let invalid = await model.replacePreview("(", with: "", pattern: true)
        XCTAssertEqual(invalid, ReplacePreview(notes: [], problem: .invalidPattern))
        XCTAssertEqual(AppModel.problem(with: .replaceText(find: "(", with: "", pattern: true)), "Invalid pattern")
        model.replaceTimeLimit = .milliseconds(200)
        let slow = await model.replacePreview("(a+)+b", with: "", pattern: true)
        XCTAssertEqual(slow, ReplacePreview(notes: [], problem: .patternTooSlow))
        let result = await model.apply(.replaceText(find: "(a+)+b", with: "", pattern: true))
        XCTAssertEqual(result.applied, [])
        XCTAssertEqual(result.held.map(\.id), ids("Bad.md", "Slow.md"))
        XCTAssertEqual(result.held.last?.reason, "The pattern took too long in Slow.md, so Margin left it alone.")
        try unchanged(except: [])
    }

    func testAFindThatIsEmptyOrTheReplacementItselfSaysWhy() {
        XCTAssertEqual(AppModel.problem(with: .replaceText(find: "", with: "x")), "Type the text to find.")
        XCTAssertEqual(AppModel.problem(with: .replaceText(find: "oat", with: "oat")), "The replacement is the text found.")
        XCTAssertNil(AppModel.problem(with: .replaceText(find: "oat", with: "Oat")))
    }
}
