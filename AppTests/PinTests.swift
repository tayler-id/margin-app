import CryptoKit
import XCTest
@testable import Margin

/// SPEC "Panel anatomy", sections and pins (U5): pins live in pins.json, never in a note, and follow
/// a note through a rename, a move outside Margin and the Trash.
@MainActor
final class PinTests: XCTestCase {
    private var root: URL!
    private var pinsFile: URL!
    private var editor: FakeEditor!
    private var model: AppModel!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PinTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        for (name, time) in [("A.md", 1_000.0), ("B.md", 2_000.0), ("C.md", 3_000.0)] {
            try Data("\(name)\n".utf8).write(to: root.appendingPathComponent(name))
            try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: time)], ofItemAtPath: root.appendingPathComponent(name).path)
        }
        pinsFile = root.appendingPathExtension("pins.json")
        editor = FakeEditor()
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PinTests-\(UUID().uuidString)"))
        model = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.trashItem = NoteStoreTests.trash(into: root.appendingPathExtension("trash"))
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        model.pins = PinStore(file: pinsFile)
        try await model.choose(root, remember: false)
    }

    private var key: String {
        SHA256.hash(data: Data(root.standardizedFileURL.path.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    private func file() throws -> String {
        try String(contentsOf: pinsFile, encoding: .utf8)
    }

    private func expected(_ paths: [String]) -> String {
        let list = paths.map { "      \"\($0)\"" }.joined(separator: ",\n")
        return "{\n  \"roots\" : {\n    \"\(key)\" : [\n\(list)\n    ]\n  },\n  \"version\" : 1\n}"
    }

    func testPinningWritesThePathUnderTheFolderHashAndAnEmptySearchListsItFirst() async throws {
        await model.togglePin(NoteID(relativePath: "A.md"))
        XCTAssertEqual(try file(), expected(["A.md"]))
        XCTAssertEqual(model.pinned, [NoteID(relativePath: "A.md")])
        await model.search("")
        XCTAssertEqual(model.results.map(\.id.relativePath), ["A.md", "C.md", "B.md"], "pinned first, then newest first")
        await model.search("md")
        XCTAssertEqual(model.results.first?.id.relativePath, "C.md", "a pin never changes a search result's place")
        await model.togglePin(NoteID(relativePath: "A.md"))
        XCTAssertEqual(try file(), "{\n  \"roots\" : {\n\n  },\n  \"version\" : 1\n}")
        XCTAssertEqual(model.pinned, [])
    }

    func testPinningWritesNoByteToAnyNote() async throws {
        let names = ["A.md", "B.md", "C.md"]
        func state() throws -> [String] {
            try names.map { name in
                let url = root.appendingPathComponent(name)
                let attributes = try FileManager.default.attributesOfItem(atPath: url.path)
                return "\(name) \(try String(contentsOf: url, encoding: .utf8)) \((attributes[.modificationDate] as? Date)?.timeIntervalSince1970 ?? 0)"
            }
        }
        let before = try state()
        await model.togglePin(NoteID(relativePath: "B.md"))
        await model.togglePin(NoteID(relativePath: "C.md"))
        XCTAssertEqual(try state(), before)
    }

    func testARenameInMarginMovesThePin() async throws {
        await model.togglePin(NoteID(relativePath: "A.md"))
        _ = await model.rename(NoteID(relativePath: "A.md"), to: "Apple")
        XCTAssertEqual(try file(), expected(["Apple.md"]))
        XCTAssertEqual(model.pinned, [NoteID(relativePath: "Apple.md")])
    }

    func testAMoveOutsideMarginIsFollowedThroughFolderEvents() async throws {
        await model.togglePin(NoteID(relativePath: "A.md"))
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Fruit"), withIntermediateDirectories: true)
        try FileManager.default.moveItem(at: root.appendingPathComponent("A.md"), to: root.appendingPathComponent("Fruit/Apple.md"))
        await model.apply(FolderEvents(paths: ["A.md", "Fruit/Apple.md"].map { root.appendingPathComponent($0).path }, rescan: false))
        XCTAssertEqual(try file(), expected(["Fruit/Apple.md"]))
    }

    /// A save replaces the file, which gives it a new inode (M12-P1-1).
    func testAPinFollowsARenameAfterMarginSavedTheNote() async throws {
        let id = NoteID(relativePath: "A.md")
        await model.open(id)
        await model.togglePin(id)
        await model.save(Save(id: id, epoch: model.epoch, version: 1, text: "edited\n"))
        _ = await model.rename(id, to: "Apple")
        XCTAssertEqual(try file(), expected(["Apple.md"]))
    }

    /// A rename saves the open note first, and that save's file event can land while the note moves.
    func testAnEventFromTheLastSaveLandingDuringARenameKeepsThePin() async throws {
        let id = NoteID(relativePath: "A.md")
        let old = root.appendingPathComponent("A.md")
        let new = root.appendingPathComponent("Apple.md")
        await model.togglePin(id)
        model.whileDelivering = { [weak model] step in
            guard step == .indexed else { return }
            model?.whileDelivering = nil
            try? FileManager.default.moveItem(at: old, to: new)
        }
        await model.apply(FolderEvents(paths: [old.path], rescan: false))
        await model.apply(FolderEvents(paths: [old.path, new.path], rescan: false))
        XCTAssertEqual(try file(), expected(["Apple.md"]))
    }

    /// Pinning reads every pin's inode, and one of those notes can have moved with its event still on the way.
    func testPinningANoteBetweenAMoveAndItsEventKeepsTheMovedPin() async throws {
        let old = root.appendingPathComponent("A.md")
        let new = root.appendingPathComponent("Apple.md")
        await model.togglePin(NoteID(relativePath: "A.md"))
        try FileManager.default.moveItem(at: old, to: new)
        await model.togglePin(NoteID(relativePath: "B.md"))
        await model.apply(FolderEvents(paths: [old.path, new.path], rescan: false))
        XCTAssertEqual(try file(), expected(["Apple.md", "B.md"]))
    }

    func testAPinFollowsAMoveOutsideMarginAfterMarginSavedTheNote() async throws {
        let id = NoteID(relativePath: "A.md")
        await model.open(id)
        await model.togglePin(id)
        await model.save(Save(id: id, epoch: model.epoch, version: 1, text: "edited\n"))
        try FileManager.default.moveItem(at: root.appendingPathComponent("A.md"), to: root.appendingPathComponent("Apple.md"))
        await model.apply(FolderEvents(paths: ["A.md", "Apple.md"].map { root.appendingPathComponent($0).path }, rescan: false))
        XCTAssertEqual(try file(), expected(["Apple.md"]))
    }

    /// The watcher reports a move's two paths in separate batches when a save's event lands between.
    func testAPinFollowsAMoveWhoseNewPathArrivesInALaterBatch() async throws {
        await model.togglePin(NoteID(relativePath: "A.md"))
        try FileManager.default.moveItem(at: root.appendingPathComponent("A.md"), to: root.appendingPathComponent("Apple.md"))
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("A.md").path], rescan: false))
        XCTAssertEqual(try file(), expected(["Apple.md"]))
    }

    func testAPinFollowsAMoveAfterAnotherAppReplacedTheFile() async throws {
        await model.togglePin(NoteID(relativePath: "A.md"))
        let note = root.appendingPathComponent("A.md")
        let replacement = root.appendingPathComponent(".A.new")
        try Data("from another app\n".utf8).write(to: replacement)
        _ = try FileManager.default.replaceItemAt(note, withItemAt: replacement)
        await model.apply(FolderEvents(paths: [note.path], rescan: false))
        try FileManager.default.moveItem(at: note, to: root.appendingPathComponent("Apple.md"))
        await model.apply(FolderEvents(paths: ["A.md", "Apple.md"].map { root.appendingPathComponent($0).path }, rescan: false))
        XCTAssertEqual(try file(), expected(["Apple.md"]))
    }

    /// A first scan can miss notes on a volume that lists late, and that must not cost their pins
    /// (M12-P1-2).
    func testAScanThatMissesANoteKeepsItsPinUntilTheNoteIsBack() async throws {
        PinStore(file: pinsFile).set(["A.md", "B.md"].map(NoteID.init(relativePath:)), in: root)
        let aside = root.appendingPathExtension("aside")
        try FileManager.default.moveItem(at: root.appendingPathComponent("B.md"), to: aside)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PinTests-\(UUID().uuidString)"))
        let next = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: defaults))
        next.startDownload = { _ in }
        next.snapshotsBase = root.appendingPathExtension("snapshots")
        next.pins = PinStore(file: pinsFile)
        try await next.choose(root, remember: false)
        XCTAssertEqual(next.pinned, [NoteID(relativePath: "A.md")], "the list shows what it can")
        XCTAssertEqual(try file(), expected(["A.md", "B.md"]), "opening the folder wrote nothing away")
        await next.togglePin(NoteID(relativePath: "C.md"))
        XCTAssertEqual(try file(), expected(["A.md", "C.md", "B.md"]), "and neither did the next pin")
        try FileManager.default.moveItem(at: aside, to: root.appendingPathComponent("B.md"))
        await next.apply(FolderEvents(paths: [root.appendingPathComponent("B.md").path], rescan: false))
        XCTAssertEqual(next.pinned, ["A.md", "C.md", "B.md"].map(NoteID.init(relativePath:)), "the pin came back with the note")
    }

    /// A file Margin cannot read holds other folders' pins, so it is kept, not overwritten (M12-P1-3).
    func testABrokenPinsFileMovesAsideBeforeAnythingWritesOverIt() throws {
        let broken = Data("{\"roots\": {\"abc\": [\"A.md\"".utf8)
        try broken.write(to: pinsFile)
        let store = PinStore(file: pinsFile)
        XCTAssertEqual(store.pins(in: root), [])
        store.set([NoteID(relativePath: "B.md")], in: root)
        XCTAssertEqual(try file(), expected(["B.md"]))
        XCTAssertEqual(try Data(contentsOf: pinsFile.appendingPathExtension("bad")), broken, "the broken bytes survive")
    }

    func testANoteInTheTrashLeavesThePins() async throws {
        await model.togglePin(NoteID(relativePath: "A.md"))
        await model.togglePin(NoteID(relativePath: "B.md"))
        _ = await model.trash(NoteID(relativePath: "A.md"))
        XCTAssertEqual(try file(), expected(["B.md"]))
    }

    func testPinsComeBackWhenTheFolderOpensAgain() async throws {
        await model.togglePin(NoteID(relativePath: "B.md"))
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PinTests-\(UUID().uuidString)"))
        let next = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: defaults))
        next.startDownload = { _ in }
        next.snapshotsBase = root.appendingPathExtension("snapshots")
        next.pins = PinStore(file: pinsFile)
        try await next.choose(root, remember: false)
        XCTAssertEqual(next.pinned, [NoteID(relativePath: "B.md")])
    }

    func testAStoreWithNoFileKeepsPinsInMemoryOnly() {
        let store = PinStore(file: nil)
        store.set([NoteID(relativePath: "A.md")], in: root)
        XCTAssertEqual(store.pins(in: root), [NoteID(relativePath: "A.md")])
        XCTAssertFalse(FileManager.default.fileExists(atPath: pinsFile.path))
    }

    func testAPinnedRowShowsANinePointPinGlyphBeforeItsTime() throws {
        let list = NoteListController()
        let window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 280, height: 240), styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = list.scrollView
        let metas = ["A.md", "B.md"].map { NoteMeta(id: NoteID(relativePath: $0), title: ($0 as NSString).deletingPathExtension, folder: "", modified: .distantPast, size: 1) }
        list.pinned = [NoteID(relativePath: "A.md")]
        list.show(metas, query: "")
        list.scrollView.layoutSubtreeIfNeeded()
        let cells = try metas.map { meta in
            let row = try XCTUnwrap(list.tableRow(of: meta.id))
            return try XCTUnwrap(list.tableView.view(atColumn: 0, row: row, makeIfNecessary: true) as? NoteCellView)
        }
        XCTAssertEqual(cells.map(\.pin.isHidden), [false, true])
        XCTAssertEqual(cells[0].pin.symbolConfiguration, NSImage.SymbolConfiguration(pointSize: 9, weight: .regular))
        XCTAssertEqual(cells[0].pin.contentTintColor, .tertiaryLabelColor)
        cells[0].layoutSubtreeIfNeeded()
        XCTAssertLessThan(cells[0].pin.frame.maxX, cells[0].time.frame.minX, "before the time")
    }

    func testTheNoteMenuPinsWithOptionCommandP() throws {
        let note = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "Note" }?.submenu)
        let item = try XCTUnwrap(note.items.first { $0.action == #selector(AppDelegate.togglePinNote(_:)) })
        XCTAssertEqual([item.title, item.keyEquivalent], ["Pin Note", "p"])
        XCTAssertEqual(item.keyEquivalentModifierMask, [.option, .command])
    }
}
