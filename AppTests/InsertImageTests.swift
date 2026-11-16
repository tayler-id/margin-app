import XCTest
@testable import Margin

/// M24.58: Insert Image… writes the chosen image into the attachments folder and asks the page for its link.
@MainActor
final class InsertImageTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("InsertImageTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Notes"), withIntermediateDirectories: true)
        try Data("# Pier\n".utf8).write(to: root.appendingPathComponent("Notes/Pier.md"))
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathComponent("Snapshots")
        model.backupsBase = root.appendingPathComponent("Backups")
        try await model.choose(root.appendingPathComponent("Notes"), remember: false)
        await model.stopWatching()
        model.now = { Date(timeIntervalSince1970: 1_763_116_200) }
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    func testTheImageIsSavedAsAPasteIsAndThePageIsAskedForItsLink() async throws {
        let chosen = root.appendingPathComponent("Pier at dusk.JPG")
        try Data([0xFF, 0xD8, 0xFF, 0xE0]).write(to: chosen)
        editor.sent = []
        try await model.insertImage(from: chosen)
        let saved = try FileManager.default.contentsOfDirectory(atPath: root.appendingPathComponent("Notes/attachments").path)
        XCTAssertEqual(saved.count, 1)
        XCTAssertEqual(saved.first.map { ($0 as NSString).pathExtension }, "jpg")
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Notes/attachments").appendingPathComponent(saved.first ?? "")), Data([0xFF, 0xD8, 0xFF, 0xE0]))
        XCTAssertEqual(editor.sent, [.runCommand(RunCommand(name: "insertImage", text: "attachments/\(saved.first ?? "")"))])
    }

    func testAKindMarginDoesNotTakeAndAFileItCannotReadSaySo() async throws {
        let bitmap = root.appendingPathComponent("old.bmp")
        try Data([0x42, 0x4D]).write(to: bitmap)
        do {
            try await model.insertImage(from: bitmap)
            XCTFail("a bitmap was taken")
        } catch let error as AppModel.InsertImageError {
            XCTAssertEqual(error.localizedDescription, "Margin takes PNG, JPEG, GIF, WebP, HEIC and TIFF images.")
        }
        do {
            try await model.insertImage(from: root.appendingPathComponent("gone.png"))
            XCTFail("a missing file was read")
        } catch let error as AppModel.InsertImageError {
            XCTAssertEqual(error, .unreadable)
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Notes/attachments").path))
    }
}
