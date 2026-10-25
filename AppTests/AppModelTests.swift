import Foundation
import XCTest
@testable import Margin

@MainActor
final class FakeEditor: EditorChannel {
    var sent: [NativeToWeb] = []
    /// What the page answers to the next flush.
    var flushReply: FlushResult?
    /// Makes flush never answer, like a stuck web view.
    var hangOnFlush = false
    /// Runs while openDocument is in flight, like a page that saves the moment it shows a note.
    var whileOpening: (@MainActor () async -> Void)?

    func send(_ message: NativeToWeb) async throws -> Any? {
        sent.append(message)
        if case .openDocument = message, let whileOpening {
            self.whileOpening = nil
            await whileOpening()
        }
        if message == .flush && hangOnFlush { try await Task.sleep(for: .seconds(30)) }
        guard message == .flush, let reply = flushReply else { return nil }
        flushReply = nil
        return try JSONSerialization.jsonObject(with: JSONEncoder().encode(reply))
    }
}

@MainActor
final class AppModelTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AppModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("alpha\n".utf8).write(to: root.appendingPathComponent("A.md"))
        try Data("beta\n".utf8).write(to: root.appendingPathComponent("B.md"))
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 1_000)], ofItemAtPath: root.appendingPathComponent("A.md").path)
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: 2_000)], ofItemAtPath: root.appendingPathComponent("B.md").path)
        editor = FakeEditor()
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "AppModelTests-\(UUID().uuidString)"))
        model = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        try await model.choose(root, remember: false)
        XCTAssertEqual(editor.sent.map(Self.kind), ["openDocument B.md"], "the most recent note opens first")
        editor.sent = []
    }

    private func text(_ name: String) throws -> String {
        try String(contentsOf: root.appendingPathComponent(name), encoding: .utf8)
    }

    func testChoosingAFolderBuildsTheSearchIndex() async {
        let count = await model.index.count
        XCTAssertEqual(count, 2)
        let found = await model.index.search("beta")
        XCTAssertEqual(found.map(\.id.relativePath), ["B.md"])
    }

    func testASaveMessageWritesTheNote() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.save(Save(id: NoteID(relativePath: "A.md"), version: 1, text: "alpha edited\n"))
        XCTAssertEqual(try text("A.md"), "alpha edited\n")
    }

    func testSwitchingNotesFlushesTheOpenNoteBeforeOpeningTheNext() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "A.md"), version: 2, text: "alpha unsaved\n")
        await model.open(NoteID(relativePath: "B.md"))
        XCTAssertEqual(try text("A.md"), "alpha unsaved\n")
        XCTAssertEqual(editor.sent.map(Self.kind), ["flush", "openDocument A.md", "flush", "openDocument B.md"])
    }

    func testFlushWritesUnsavedTextAndWritesNothingWhenThereIsNone() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "A.md"), version: 1, text: "alpha at quit\n")
        await model.flush()
        XCTAssertEqual(try text("A.md"), "alpha at quit\n")
        let before = try FileManager.default.attributesOfItem(atPath: root.appendingPathComponent("A.md").path)[.modificationDate] as? Date
        await model.flush()
        let after = try FileManager.default.attributesOfItem(atPath: root.appendingPathComponent("A.md").path)[.modificationDate] as? Date
        XCTAssertEqual(before, after)
    }

    func testReopeningANoteStartsItsVersionsOver() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.save(Save(id: NoteID(relativePath: "A.md"), version: 5, text: "alpha v5\n"))
        await model.open(NoteID(relativePath: "B.md"))
        await model.open(NoteID(relativePath: "A.md"))
        await model.save(Save(id: NoteID(relativePath: "A.md"), version: 1, text: "alpha after reopen\n"))
        XCTAssertEqual(try text("A.md"), "alpha after reopen\n")
    }

    func testASaveForANoteThatIsNotOpenIsDropped() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        await model.save(Save(id: NoteID(relativePath: "B.md"), version: 1, text: "beta from a stale page\n"))
        XCTAssertEqual(try text("B.md"), "beta\n")
    }

    func testASaveForTheNoteBeingOpenedIsWrittenBeforeTheOpenReturns() async throws {
        editor.whileOpening = { [model] in
            await model?.save(Save(id: NoteID(relativePath: "A.md"), version: 1, text: "alpha typed at once\n"))
        }
        await model.open(NoteID(relativePath: "A.md"))
        XCTAssertEqual(try text("A.md"), "alpha typed at once\n")
    }

    func testFlushGivesUpOnAStuckEditorSoQuitCannotHang() async throws {
        await model.open(NoteID(relativePath: "A.md"))
        editor.hangOnFlush = true
        let started = ContinuousClock.now
        await model.flush(timeout: .milliseconds(200))
        XCTAssertLessThan(ContinuousClock.now - started, .seconds(1))
        XCTAssertEqual(try text("A.md"), "alpha\n")
    }

    func testFirstRunAsksEvenWithAFolderOverrideAndSuggestsTheOverride() throws {
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "AppModelTests-\(UUID().uuidString)"))
        let fresh = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: defaults))
        var suggested: URL?
        fresh.onNeedsFolder = { suggested = $0 }
        fresh.start(override: root, askEvenIfSaved: true)
        XCTAssertEqual(suggested, root)
    }

    private static func kind(_ message: NativeToWeb) -> String {
        switch message {
        case .openDocument(let open): "openDocument \(open.id.relativePath)"
        case .flush: "flush"
        default: "other"
        }
    }
}
