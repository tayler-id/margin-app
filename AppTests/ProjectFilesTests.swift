import XCTest
@testable import Margin

/// M24.53: the files inside the notes folder a page check reads, and the paths it refuses.
final class ProjectFilesTests: XCTestCase {
    private var base: URL!
    private var root: URL!
    private let note = NoteID(relativePath: "Trip/Pier.md")

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("ProjectFilesTests-\(UUID().uuidString)")
        root = base.appendingPathComponent("Notes")
        for (path, text) in ["Notes/schemas/post.yaml": "type: object\n", "Notes/Trip/own.yaml": "required: [title]\n", "Notes/Trip/Pier.md": "# Pier\n", "outside.yaml": "secret: 1\n"] {
            let url = base.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(text.utf8).write(to: url)
        }
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func read(_ path: String) -> ProjectFile {
        ProjectFiles.read(path, root: root, note: note)
    }

    func testAPathIsFromTheNotesFolderOrFromTheNotesOwnFolder() {
        XCTAssertEqual(read("schemas/post.yaml"), ProjectFile(text: "type: object\n"))
        XCTAssertEqual(read("./own.yaml"), ProjectFile(text: "required: [title]\n"))
        XCTAssertEqual(read("../schemas/post.yaml"), ProjectFile(text: "type: object\n"))
        XCTAssertEqual(read("own.yaml"), ProjectFile(missing: true), "without ./ the path is from the notes folder")
    }

    func testAPathOrALinkThatLeadsOutIsRefused() throws {
        let outside = ProjectFile(problem: "Margin reads only files inside the notes folder.")
        XCTAssertEqual(read("schemas/../../outside.yaml"), outside)
        XCTAssertEqual(read("../../outside.yaml"), outside)
        XCTAssertEqual(read("../../nowhere.yaml"), outside, "a path out of the folder is refused whether or not a file is there")
        try FileManager.default.createSymbolicLink(at: root.appendingPathComponent("link.yaml"), withDestinationURL: base.appendingPathComponent("outside.yaml"))
        XCTAssertEqual(read("link.yaml"), outside)
    }

    func testAFolderABigFileAndOneThatIsNotUTF8EachSaySo() throws {
        XCTAssertEqual(read("schemas"), ProjectFile(problem: "schemas is not a file."))
        try Data(count: ProjectFiles.largest + 1).write(to: root.appendingPathComponent("big.yaml"))
        XCTAssertEqual(read("big.yaml"), ProjectFile(problem: "big.yaml is over 1 MB."))
        try Data([0xFF, 0xFE, 0x00, 0xD8]).write(to: root.appendingPathComponent("odd.yaml"))
        XCTAssertEqual(read("odd.yaml"), ProjectFile(problem: "odd.yaml is not UTF-8 text."))
    }
}

/// M24.53: the model reads for a listed note only.
@MainActor
final class ProjectFileModelTests: XCTestCase {
    private var base: URL!
    private var model: AppModel!

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("ProjectFileModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: base.appendingPathComponent("Notes/Trip"), withIntermediateDirectories: true)
        try Data("# Pier\n".utf8).write(to: base.appendingPathComponent("Notes/Trip/Pier.md"))
        try Data("type: object\n".utf8).write(to: base.appendingPathComponent("Notes/Trip/post.yaml"))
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

    func testAListedNoteReadsAndAnyOtherIDIsRefused() {
        XCTAssertEqual(model.projectFile(ReadProjectFile(id: NoteID(relativePath: "Trip/Pier.md"), path: "./post.yaml")), ProjectFile(text: "type: object\n"))
        XCTAssertEqual(model.projectFile(ReadProjectFile(id: NoteID(relativePath: "Trip/Ghost.md"), path: "./post.yaml")), ProjectFile(problem: "Margin has no such note."))
    }
}
