import XCTest
@testable import Margin

/// M24.60: layouts saved under a name for each notes folder, in a file as pins are.
@MainActor
final class LayoutStoreTests: XCTestCase {
    private var folder: URL!
    private var file: URL { folder.appendingPathComponent("layouts.json") }
    private let notes = URL(fileURLWithPath: "/Users/someone/Notes")

    override func setUp() {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("LayoutStoreTests-\(UUID().uuidString)")
    }

    override func tearDown() {
        try? FileManager.default.removeItem(at: folder)
    }

    private func layout(_ name: String, tabs: [String] = ["Pier.md"]) -> SavedLayout {
        SavedLayout(name: name, tabs: tabs, current: 0, reference: nil, mode: .split, panel: PanelLayout(listShown: false, foldersShown: true, width: 900, height: 600))
    }

    func testALayoutIsSavedReplacedByItsNameAndDeletedAndTheFileKeepsEachStep() {
        let store = LayoutStore(file: file)
        XCTAssertFalse(store.save(layout("Writing"), in: notes))
        XCTAssertFalse(store.save(layout("Reading"), in: notes))
        XCTAssertTrue(store.save(layout("Writing", tabs: ["Draft.md", "Pier.md"]), in: notes), "a name in use replaces its layout")
        XCTAssertEqual(LayoutStore(file: file).layouts(in: notes), [layout("Reading"), layout("Writing", tabs: ["Draft.md", "Pier.md"])], "by name, read back from the file")
        store.delete(named: "Reading", in: notes)
        XCTAssertEqual(LayoutStore(file: file).layouts(in: notes).map(\.name), ["Writing"])
    }

    func testLayoutsAreListedByNameAsFinderSortsNamesAndNotByWhenEachWasSaved() {
        let store = LayoutStore(file: file)
        for name in ["Writing", "Draft 10", "Reading", "Draft 9"] { store.save(layout(name), in: notes) }
        XCTAssertEqual(store.layouts(in: notes).map(\.name), ["Draft 9", "Draft 10", "Reading", "Writing"])
    }

    func testAnotherFoldersLayoutsAreKeptApart() {
        let store = LayoutStore(file: file)
        let other = URL(fileURLWithPath: "/Users/someone/Work")
        store.save(layout("Writing"), in: notes)
        XCTAssertEqual(store.layouts(in: other), [])
        store.delete(named: "Writing", in: other)
        XCTAssertEqual(store.layouts(in: notes).map(\.name), ["Writing"])
    }

    func testAFileThatDoesNotReadIsMovedAsideAndNotWrittenOver() throws {
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try Data("not json".utf8).write(to: file)
        let store = LayoutStore(file: file)
        XCTAssertEqual(store.layouts(in: notes), [])
        store.save(layout("Writing"), in: notes)
        XCTAssertTrue(FileManager.default.fileExists(atPath: file.appendingPathExtension("bad").path), "the unreadable file is kept beside the new one")
        XCTAssertEqual(try String(contentsOf: file.appendingPathExtension("bad"), encoding: .utf8), "not json")
        XCTAssertEqual(LayoutStore(file: file).layouts(in: notes).map(\.name), ["Writing"])
    }
}
