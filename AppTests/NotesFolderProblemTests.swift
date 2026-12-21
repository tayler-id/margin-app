import AppKit
import XCTest
@testable import Margin

/// A notes folder that cannot be created or read says why in a plain sentence (M2-P2-4).
@MainActor
final class NotesFolderProblemTests: XCTestCase {
    private var base: URL!
    private var model: AppModel!

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("NotesFolderProblemTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: base, withIntermediateDirectories: true)
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
    }

    override func tearDown() async throws {
        for item in (try? FileManager.default.subpathsOfDirectory(atPath: base.path)) ?? [] {
            try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: base.appendingPathComponent(item).path)
        }
        for name in ["Locked", "Notes"] {
            try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: base.appendingPathComponent(name).path)
        }
        try? FileManager.default.removeItem(at: base)
    }

    private func problem(choosing folder: URL) async -> String? {
        do {
            try await model.choose(folder, remember: true)
            return nil
        } catch {
            return NotesFolderProblem.sentence(for: error, folder: folder)
        }
    }

    func testAFolderInsideOneYouCannotWriteNamesThatFolder() async throws {
        let locked = base.appendingPathComponent("Locked")
        try FileManager.default.createDirectory(at: locked, withIntermediateDirectories: true)
        try FileManager.default.setAttributes([.posixPermissions: 0o555], ofItemAtPath: locked.path)
        let sentence = await problem(choosing: locked.appendingPathComponent("Notes"))
        XCTAssertEqual(sentence, #"Margin can't create "Notes" in "Locked", because you don't have permission to write there."#)
    }

    func testAFileWhereTheFolderShouldBeSaysSo() async throws {
        let file = base.appendingPathComponent("Notes")
        try Data("x".utf8).write(to: file)
        let sentence = await problem(choosing: file)
        XCTAssertEqual(sentence, #""Notes" is a file, not a folder. Choose a folder instead."#)
    }

    func testAFolderYouCannotReadSaysSoAndIsNotRemembered() async throws {
        let settings = AppSettings(defaults: MemorySettings())
        model = AppModel(editor: FakeEditor(), settings: settings)
        let closed = base.appendingPathComponent("Notes")
        try FileManager.default.createDirectory(at: closed, withIntermediateDirectories: true)
        try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: closed.path)
        let sentence = await problem(choosing: closed)
        XCTAssertEqual(sentence, #"Margin can't open "Notes", because you don't have permission to read it."#)
        XCTAssertNil(settings.notesRootPath, "a folder that cannot be read is not remembered")
        XCTAssertNil(model.store, "and Margin does not switch to it")
    }

    func testAnyOtherProblemNamesTheFolderAndGivesTheSystemsReason() {
        let error = CocoaError(.fileWriteUnknown, userInfo: [NSLocalizedDescriptionKey: "The disk went away."])
        XCTAssertEqual(NotesFolderProblem.sentence(for: error, folder: URL(fileURLWithPath: "/Volumes/Stick/Notes")), #"Margin can't use "Notes". The disk went away."#)
    }

    func testTheFirstRunViewShowsTheSentence() throws {
        let view = FirstRunView(suggested: URL(fileURLWithPath: "/tmp/Margin"), onUseSuggested: {}, onChoose: {})
        let label = { view.descendants.first { $0.accessibilityIdentifier() == "FolderProblem" } as? NSTextField }
        XCTAssertTrue(label()?.isHiddenOrHasHiddenAncestor ?? true, "no sentence before a problem")
        view.show(problem: "Margin can't open \"Notes\".")
        XCTAssertEqual(label()?.stringValue, "Margin can't open \"Notes\".")
        XCTAssertEqual(label()?.isHiddenOrHasHiddenAncestor, false)
    }
}

extension NSView {
    /// Every view under this one, depth first.
    var descendants: [NSView] {
        subviews.flatMap { [$0] + $0.descendants }
    }
}
