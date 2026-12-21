import XCTest
@testable import Margin

/// M24.52: the .editorconfig files native finds for a note's folder, and where the search stops.
final class EditorConfigLookupTests: XCTestCase {
    private var base: URL!

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("EditorConfigLookupTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: base.appendingPathComponent("Repo/Notes/Trip"), withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: base.appendingPathComponent(path))
    }

    func testTheFilesComeNearestFirstAndTheSearchStopsAtARootFile() throws {
        try write(".editorconfig", "[*]\nindent_size = 4\n")
        try write("Repo/.editorconfig", "; top\nROOT = True\n[*]\nindent_size = 2\n")
        try write("Repo/Notes/.editorconfig", "[*]\nroot = true\nindent_size = 3\n")
        try write("Repo/Notes/Trip/.editorconfig", "[*.py]\nindent_size = 8\n")
        XCTAssertEqual(EditorConfigLookup.find(from: base.appendingPathComponent("Repo/Notes/Trip")), [
            FoundEditorConfig(text: "[*.py]\nindent_size = 8\n", folder: ""),
            FoundEditorConfig(text: "[*]\nroot = true\nindent_size = 3\n", folder: "Trip"),
            FoundEditorConfig(text: "; top\nROOT = True\n[*]\nindent_size = 2\n", folder: "Notes/Trip"),
        ], "the root pair in Notes's section is no root, so the search goes on to Repo, whose preamble is, and stops before the base")
    }

    func testAFolderAndAFileThatIsNotUTF8ArePassedOver() throws {
        try write(".editorconfig", "root = true\n")
        try FileManager.default.createDirectory(at: base.appendingPathComponent("Repo/Notes/.editorconfig"), withIntermediateDirectories: true)
        try Data([0xFF, 0xFE, 0x00, 0xD8]).write(to: base.appendingPathComponent("Repo/.editorconfig"))
        XCTAssertEqual(EditorConfigLookup.find(from: base.appendingPathComponent("Repo/Notes/Trip")), [FoundEditorConfig(text: "root = true\n", folder: "Repo/Notes/Trip")])
    }

    func testOnlyAPreambleRootTrueEndsTheSearch() {
        XCTAssertTrue(EditorConfigLookup.declaresRoot("# comment\n root = TRUE \n[*]\n"))
        XCTAssertFalse(EditorConfigLookup.declaresRoot("root = false\n"))
        XCTAssertFalse(EditorConfigLookup.declaresRoot("[*]\nroot = true\n"))
        XCTAssertFalse(EditorConfigLookup.declaresRoot(""))
    }
}

/// M24.52: the model answers for a listed note's folder only.
@MainActor
final class EditorConfigModelTests: XCTestCase {
    private var base: URL!
    private var model: AppModel!

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("EditorConfigModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: base.appendingPathComponent("Notes/Trip"), withIntermediateDirectories: true)
        try Data("root = true\n[*]\nindent_size = 2\n".utf8).write(to: base.appendingPathComponent(".editorconfig"))
        try Data("# Code\n".utf8).write(to: base.appendingPathComponent("Notes/Trip/Code.md"))
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("Snapshots")
        model.backupsBase = base.appendingPathComponent("Backups")
        try await model.choose(base.appendingPathComponent("Notes"), remember: false)
        await model.stopWatching()
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    func testAListedNoteGetsItsFoldersFilesAndAnyOtherIDNone() {
        XCTAssertEqual(model.editorConfigs(for: NoteID(relativePath: "Trip/Code.md")), EditorConfigs(files: [FoundEditorConfig(text: "root = true\n[*]\nindent_size = 2\n", folder: "Notes/Trip")]))
        XCTAssertEqual(model.editorConfigs(for: NoteID(relativePath: "Trip/Ghost.md")), EditorConfigs(files: []))
        XCTAssertEqual(model.editorConfigs(for: NoteID(relativePath: "../Code.md")), EditorConfigs(files: []))
    }
}
