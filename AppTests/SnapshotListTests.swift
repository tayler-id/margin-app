import XCTest
@testable import Margin

/// M24.26: a note's snapshots, listed and read for Restore Section from Snapshot.
@MainActor
final class SnapshotListTests: XCTestCase {
    private var root: URL!
    private var model: AppModel!
    private let plan = NoteID(relativePath: "Plan.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("SnapshotListTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("# Plan\n\n## Light\n\nNow.\n".utf8).write(to: root.appendingPathComponent("Plan.md"))
        try Data("nothing\n".utf8).write(to: root.appendingPathComponent("Other.md"))
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        try snapshot("Plan.md", "2026-11-12 18.03.00.md", Data("# Plan\r\n\r\n## Light\r\n\r\nThen.\r\n".utf8))
        try snapshot("Plan.md", "2026-11-13 10.42.00.md", Data("# Plan\n\n## Light\n\nLater.\n".utf8))
        try snapshot("Plan.md", "2026-11-13 09.00.00.md", Data([0x23, 0x20, 0xFF, 0x0A]))
        try snapshot("Plan.md", "notes.txt", Data("not a snapshot\n".utf8))
        try snapshot("Gone.md", "2026-11-13 10.00.00.md", Data("# Gone\n".utf8))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private func snapshot(_ note: String, _ name: String, _ bytes: Data) throws {
        let folder = model.snapshotsRoot.appendingPathComponent(note, isDirectory: true)
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try bytes.write(to: folder.appendingPathComponent(name))
    }

    func testTheListIsNewestFirstWithEachTimeInUTC() {
        XCTAssertEqual(model.listSnapshots(plan), SnapshotList(snapshots: [
            SnapshotItem(name: "2026-11-13 10.42.00.md", at: "2026-11-13T10:42:00Z"),
            SnapshotItem(name: "2026-11-13 09.00.00.md", at: "2026-11-13T09:00:00Z"),
            SnapshotItem(name: "2026-11-12 18.03.00.md", at: "2026-11-12T18:03:00Z"),
        ]), "notes.txt is no snapshot")
        XCTAssertEqual(model.listSnapshots(NoteID(relativePath: "Other.md")), SnapshotList(snapshots: []))
        XCTAssertEqual(model.listSnapshots(NoteID(relativePath: "Gone.md")), SnapshotList(snapshots: []), "a note Margin does not list has none, whatever its folder holds")
    }

    func testASnapshotReadsAsTheEditorReadsANote() {
        XCTAssertEqual(model.readSnapshot(ReadSnapshot(id: plan, name: "2026-11-12 18.03.00.md")), NotePeek(text: "# Plan\n\n## Light\n\nThen.\n"))
        XCTAssertEqual(model.readSnapshot(ReadSnapshot(id: plan, name: "2026-11-13 10.42.00.md")), NotePeek(text: "# Plan\n\n## Light\n\nLater.\n"))
    }

    func testANameItDidNotListAndBytesThatAreNotTextAreRefused() {
        let none = NotePeek(problem: "Margin has no such snapshot of this note.")
        XCTAssertEqual(model.readSnapshot(ReadSnapshot(id: plan, name: "../Other.md")), none)
        XCTAssertEqual(model.readSnapshot(ReadSnapshot(id: plan, name: "notes.txt")), none)
        XCTAssertEqual(model.readSnapshot(ReadSnapshot(id: NoteID(relativePath: "Gone.md"), name: "2026-11-13 10.00.00.md")), none)
        XCTAssertEqual(model.readSnapshot(ReadSnapshot(id: plan, name: "2026-11-13 09.00.00.md")), NotePeek(problem: "That snapshot is not text Margin can read."))
    }
}
