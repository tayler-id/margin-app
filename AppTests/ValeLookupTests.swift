import XCTest
@testable import Margin

/// M24.531: the Vale files native finds for a note, and where it stops.
final class ValeLookupTests: XCTestCase {
    private var base: URL!

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("ValeLookupTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: base.appendingPathComponent("Repo/Notes/Trip"), withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func write(_ path: String, _ text: String) throws {
        let url = base.appendingPathComponent(path)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(text.utf8).write(to: url)
    }

    private var note: URL { base.appendingPathComponent("Repo/Notes/Trip/Pier.md") }

    func testTheNearestIniComesWithTheNotesPathFromItAndTheFilesUnderItsStylesPath() throws {
        try write(".vale.ini", "StylesPath = far\n")
        try write("Repo/.vale.ini", "StylesPath = styles\n[*.md]\nBasedOnStyles = House\n")
        try write("Repo/styles/House/Hedges.yml", "extends: existence\n")
        try write("Repo/styles/House/Notes.md", "# not a rule\n")
        try write("Repo/styles/House/.Draft.yml", "extends: existence\n")
        try write("Repo/styles/config/vocabularies/Docs/accept.txt", "Margin\n")
        XCTAssertEqual(ValeLookup.find(note: note), ValeFiles(ini: ValeIniFile(text: "StylesPath = styles\n[*.md]\nBasedOnStyles = House\n", path: "Notes/Trip/Pier.md"), files: [
            ValeFile(path: "House/Hedges.yml", text: "extends: existence\n"),
            ValeFile(path: "config/vocabularies/Docs/accept.txt", text: "Margin\n"),
        ]))
    }

    func testANameComesInValesOrderAndAFileTooBigIsPassedOver() throws {
        try write("Repo/Notes/vale.ini", "StylesPath = s\n")
        try write("Repo/Notes/_vale.ini", "StylesPath = t\n")
        try Data(count: ValeLookup.largest + 1).write(to: base.appendingPathComponent("Repo/Notes/t/Big.yml").creatingFolder())
        try write("Repo/Notes/t/Small.yml", "extends: existence\n")
        XCTAssertEqual(ValeLookup.find(note: note), ValeFiles(ini: ValeIniFile(text: "StylesPath = t\n", path: "Trip/Pier.md"), files: [ValeFile(path: "Small.yml", text: "extends: existence\n")]))
    }

    func testNoIniSaysSoAndAnIniWithoutAStylesPathSendsNoFiles() throws {
        XCTAssertEqual(ValeLookup.find(note: note), ValeFiles(missing: true))
        try write("Repo/Notes/Trip/.vale.ini", "[*]\nStylesPath = styles\n")
        try write("Repo/Notes/Trip/styles/House/A.yml", "extends: existence\n")
        XCTAssertEqual(ValeLookup.find(note: note), ValeFiles(ini: ValeIniFile(text: "[*]\nStylesPath = styles\n", path: "Pier.md"), files: []))
    }
}

private extension URL {
    /// The URL, after making the folder that holds it.
    func creatingFolder() throws -> URL {
        try FileManager.default.createDirectory(at: deletingLastPathComponent(), withIntermediateDirectories: true)
        return self
    }
}

/// M24.531: the model reads for a listed note only.
@MainActor
final class ValeFilesModelTests: XCTestCase {
    private var base: URL!
    private var model: AppModel!

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("ValeFilesModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: base.appendingPathComponent("Notes/Trip"), withIntermediateDirectories: true)
        try Data("# Pier\n".utf8).write(to: base.appendingPathComponent("Notes/Trip/Pier.md"))
        try Data("StylesPath = styles\n".utf8).write(to: base.appendingPathComponent(".vale.ini"))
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

    func testAListedNoteGetsTheFilesAndAnyOtherIDIsRefused() {
        XCTAssertEqual(model.valeFiles(for: NoteID(relativePath: "Trip/Pier.md")), ValeFiles(ini: ValeIniFile(text: "StylesPath = styles\n", path: "Notes/Trip/Pier.md"), files: []))
        XCTAssertEqual(model.valeFiles(for: NoteID(relativePath: "Trip/Ghost.md")), ValeFiles(problem: "Margin has no such note."))
    }
}
