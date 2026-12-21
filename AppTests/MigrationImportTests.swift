import XCTest
@testable import Margin

/// M24.11 from a folder, a zip, a bundle or a pack in a temp folder to files in a real notes folder.
@MainActor
final class MigrationImportTests: XCTestCase {
    private var root: URL!
    private var outside: URL!
    private var model: AppModel!

    private let id = "0123456789abcdef0123456789abcdef"
    private let other = "fedcba9876543210fedcba9876543210"

    override func setUp() async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("MigrationImportTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        root = base.appendingPathComponent("notes")
        outside = base.appendingPathComponent("outside")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Journal"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: outside, withIntermediateDirectories: true)
        try Data("# Here first\n".utf8).write(to: root.appendingPathComponent("Here first.md"))
        try Data("# Idea\n".utf8).write(to: root.appendingPathComponent("Journal/Idea.md"))
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "MigrationImportTests-\(UUID().uuidString)"))
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.trashItem = NoteStoreTests.trash(into: base.appendingPathComponent("trash"))
        model.snapshotsBase = base.appendingPathComponent("snapshots")
        try await model.choose(root, remember: false)
        await model.stopWatching()
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root.deletingLastPathComponent())
    }

    private func write(_ text: String, _ path: String) throws {
        let url = outside.appendingPathComponent(path)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(text.utf8).write(to: url)
    }

    private func read(_ path: String) throws -> String { String(decoding: try Data(contentsOf: root.appendingPathComponent(path)), as: UTF8.self) }

    /// Every file under `folder` of the notes folder, by its path from there.
    private func files(under folder: String = "") throws -> [String] {
        let top = folder.isEmpty ? root! : root.appendingPathComponent(folder)
        let found = FileManager.default.enumerator(at: top, includingPropertiesForKeys: [.isRegularFileKey])?.compactMap { $0 as? URL } ?? []
        return found.filter { (try? $0.resourceValues(forKeys: [.isRegularFileKey]).isRegularFile) == true }.map { String($0.resolvingSymlinksInPath().path.dropFirst(top.path.count + 1)) }.sorted()
    }

    func testAFolderComesInAsANewFolderWithItsLinksPointedAtTheNamesThatChangedAndAReport() async throws {
        try write("[Day one](Trip%20\(id)/Day%20one%20\(other).md) and ![map](Trip%20\(id)/map.png) and [gone](gone.png)\r\n", "Export/Trip \(id).md")
        try write("[up](../Trip%20\(id).md)\n", "Export/Trip \(id)/Day one \(other).md")
        try write("png bytes", "Export/Trip \(id)/map.png")
        try write("ds", "Export/.DS_Store")
        try write("{}", "Export/.obsidian/app.json")
        try write("same\r\nas it was\n", "Export/Plain.md")
        try FileManager.default.createSymbolicLink(at: outside.appendingPathComponent("Export/secret.md"), withDestinationURL: outside.appendingPathComponent("elsewhere.md"))
        try write("not to be read", "elsewhere.md")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Export"), withIntermediateDirectories: true)

        let opened = try await model.importDocument(outside.appendingPathComponent("Export"))

        XCTAssertEqual(try files(under: "Export 2"), ["Imported from Export.md", "Plain.md", "Trip.md", "Trip/Day one.md", "Trip/map.png"])
        XCTAssertEqual(try read("Export 2/Trip.md"), "[Day one](Trip/Day%20one.md) and ![map](Trip/map.png) and [gone](gone.png)\r\n")
        XCTAssertEqual(try read("Export 2/Trip/Day one.md"), "[up](../Trip.md)\n")
        XCTAssertEqual(try read("Export 2/Trip/map.png"), "png bytes")
        // A note whose links all hold is the bytes it was, mixed line ends and all.
        XCTAssertEqual(try read("Export 2/Plain.md"), "same\r\nas it was\n")
        XCTAssertEqual(try read("Export 2/Imported from Export.md"), """
        # Imported from Export

        - 3 notes and 1 other file came in.
        - 2 names lost the id an export had added.
        - 3 links were pointed at where the files went.
        - 1 link points at a file that did not come:
          - `Trip.md`: `gone.png`
        - 3 files were left behind: `.DS_Store`, `.obsidian/`, `secret.md`

        """)
        XCTAssertEqual(opened, NoteID(relativePath: "Export 2/Imported from Export.md"))
        XCTAssertEqual(model.openNote, opened)
        XCTAssertTrue(model.notes.contains { $0.id.relativePath == "Export 2/Trip/Day one.md" })
        XCTAssertEqual(try files(under: "Export"), [])
    }

    func testAZipComesInTheSameWayAndAPathThatClimbsOutWritesNothingOutside() async throws {
        let zip = WordDocumentTests.zip([
            ("Export-abc/Trip \(id).md", Data("![map](Trip%20\(id)/map.png)\n".utf8)),
            ("Export-abc/Trip \(id)/map.png", Data("png bytes".utf8)),
            ("Export-abc/Trip \(id)/", Data()),
            ("../../evil.md", Data("evil".utf8)),
            ("Export-abc/../../../evil2.md", Data("evil".utf8)),
            ("/tmp/evil3.md", Data("evil".utf8)),
            ("__MACOSX/Export-abc/._Trip.md", Data("mac".utf8)),
        ])
        let source = outside.appendingPathComponent("Notion export.zip")
        try zip.write(to: source)
        let before = try FileManager.default.contentsOfDirectory(atPath: root.deletingLastPathComponent().path).sorted()

        let opened = try await model.importDocument(source)

        XCTAssertEqual(try files(under: "Notion export"), ["Imported from Notion export.md", "Trip.md", "Trip/map.png"])
        XCTAssertEqual(try read("Notion export/Trip.md"), "![map](Trip/map.png)\n")
        XCTAssertEqual(opened, NoteID(relativePath: "Notion export/Imported from Notion export.md"))
        XCTAssertEqual(try read("Notion export/Imported from Notion export.md").components(separatedBy: "\n").last { $0.hasPrefix("- ") }, "- 4 files were left behind: `../../evil.md`, `/tmp/evil3.md`, `Export-abc/../../../evil2.md`, `__MACOSX/Export-abc/._Trip.md`")
        XCTAssertEqual(try files(), ["Here first.md", "Journal/Idea.md", "Notion export/Imported from Notion export.md", "Notion export/Trip.md", "Notion export/Trip/map.png"])
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.deletingLastPathComponent().path).sorted(), before)
    }

    func testATextBundleBecomesANoteWhereTheListIsBesideItsAssetsUnderAFreeName() async throws {
        try write("# Idea\n\n![](assets/sketch%20one.png)\n", "Idea.textbundle/text.md")
        try write("{\"version\": 2}", "Idea.textbundle/info.json")
        try write("png bytes", "Idea.textbundle/assets/sketch one.png")
        await model.setScope("Journal")

        // The import must not throw: a note named Idea is already there, and the bundle takes the next free name.
        let opened = try? await model.importDocument(outside.appendingPathComponent("Idea.textbundle"))

        XCTAssertEqual(opened, NoteID(relativePath: "Journal/Idea 2.md"))
        XCTAssertEqual(try files(under: "Journal"), ["Idea 2.md", "Idea 2/sketch one.png", "Idea.md"])
        XCTAssertEqual(try read("Journal/Idea 2.md"), "# Idea\n\n![](Idea%202/sketch%20one.png)\n")
        XCTAssertEqual(try read("Journal/Idea.md"), "# Idea\n")
        XCTAssertEqual(model.openNote, opened)
    }

    func testATextPackIsABundleInAZip() async throws {
        let pack = WordDocumentTests.zip([("Sketch.textbundle/text.markdown", Data("![](assets/a.png)\n".utf8)), ("Sketch.textbundle/info.json", Data("{}".utf8)), ("Sketch.textbundle/assets/a.png", Data("png".utf8))])
        let source = outside.appendingPathComponent("Anything.textpack")
        try pack.write(to: source)
        let opened = try await model.importDocument(source)
        XCTAssertEqual(opened, NoteID(relativePath: "Sketch.md"))
        XCTAssertEqual(try files(), ["Here first.md", "Journal/Idea.md", "Sketch.md", "Sketch/a.png"])
        XCTAssertEqual(try read("Sketch.md"), "![](Sketch/a.png)\n")
    }

    func testANoteThatIsNotUTF8IsCopiedByteForByteAndAMarkdownFileIsImportedAsItIs() async throws {
        // Bytes that are not UTF-8, with a link to a file whose name changes. Margin cannot read the note, so it does not rewrite it.
        let latin = Data([0x43, 0x61, 0x66, 0xE9, 0x20]) + Data("![](Pic%20\(id).png)\n".utf8)
        try FileManager.default.createDirectory(at: outside.appendingPathComponent("Old"), withIntermediateDirectories: true)
        try latin.write(to: outside.appendingPathComponent("Old/Cafe.md"))
        try write("png", "Old/Pic \(id).png")
        try write("# Mine\n", "Old/Imported from Old.md")
        // The import must not throw, though the folder holds a note with the report's own name.
        let report = try? await model.importDocument(outside.appendingPathComponent("Old"))
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Old/Cafe.md")), latin)
        // The export's own note of that name stays, and the report takes the next free one.
        XCTAssertEqual(report, NoteID(relativePath: "Old/Imported from Old 2.md"))
        XCTAssertEqual(try read("Old/Imported from Old.md"), "# Mine\n")
        XCTAssertEqual(try files(under: "Old"), ["Cafe.md", "Imported from Old 2.md", "Imported from Old.md", "Pic.png"])
        try write("# One note\n\nFrom [[another]].\n", "One note.md")
        let opened = try? await model.importDocument(outside.appendingPathComponent("One note.md"))
        XCTAssertEqual(opened, NoteID(relativePath: "One note.md"))
        XCTAssertEqual(try read("One note.md"), "# One note\n\nFrom [[another]].\n")
    }

    func testWhatIsNoZipOrHoldsTooManyPartsIsRefusedAndNothingIsWritten() async throws {
        let source = outside.appendingPathComponent("Broken.zip")
        try Data("this is no zip".utf8).write(to: source)
        do {
            _ = try await model.importDocument(source)
            XCTFail("a file that is no zip was imported")
        } catch {
            XCTAssertEqual(error.localizedDescription, "This file is not a zip Margin can read.")
        }
        let three = outside.appendingPathComponent("Three.zip")
        try WordDocumentTests.zip([("a.md", Data()), ("b.md", Data()), ("c.md", Data())]).write(to: three)
        XCTAssertThrowsError(try MigrationSource.zip(three, most: 2)) { XCTAssertEqual($0.localizedDescription, "This zip holds more files than Margin imports at once. Unzip it and import the folder.") }
        XCTAssertEqual(try MigrationSource.zip(three, most: 3).paths, ["a.md", "b.md", "c.md"])
        XCTAssertEqual(MigrationSource.mostParts, 20000)
        // A folder with no note in it brings nothing in and makes no folder.
        try write("png", "Pictures/a.png")
        do {
            _ = try await model.importDocument(outside.appendingPathComponent("Pictures"))
            XCTFail("a folder with no note was imported")
        } catch {
            XCTAssertEqual(error.localizedDescription, "Margin found no note in it to bring in.")
        }
        XCTAssertEqual(try files(), ["Here first.md", "Journal/Idea.md"])
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.path).sorted(), ["Here first.md", "Journal"])
    }
}
