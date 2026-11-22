import XCTest
@testable import MarginPhone

/// M37.3: the phone keeps the notes folder the user picked, lists its notes newest first and searches them.
@MainActor
final class PhoneListTests: XCTestCase {
    private var root: URL!
    private var defaults: UserDefaults!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PhoneListTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Trip"), withIntermediateDirectories: true)
        let notes: [(String, String, Double)] = [
            ("Pier.md", "# Pier\n\nForty metres from the wall.\n", 3_000),
            ("Trip/Plan.md", "# Plan\n\nPack the ropes.\n", 2_000),
            ("Tides.md", "# Tides\n\nLow water at six.\n", 1_000),
        ]
        for (path, text, seconds) in notes {
            let url = root.appendingPathComponent(path)
            try Data(text.utf8).write(to: url)
            try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: seconds)], ofItemAtPath: url.path)
        }
        defaults = UserDefaults(suiteName: "PhoneListTests-\(UUID().uuidString)")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    func testThePickedFolderIsKeptAcrossLaunches() throws {
        XCTAssertNil(FolderAccess(defaults: defaults).resolve(), "nothing is kept before a pick")
        try FolderAccess(defaults: defaults).remember(root)
        // A new FolderAccess over the same defaults is the next launch.
        XCTAssertEqual(FolderAccess(defaults: defaults).resolve()?.folder.standardizedFileURL.path, root.standardizedFileURL.path)
        FolderAccess(defaults: defaults).forget()
        XCTAssertNil(FolderAccess(defaults: defaults).resolve())
    }

    func testTheListIsNewestFirstAndTheSearchFiltersIt() async throws {
        let model = PhoneModel(access: FolderAccess(defaults: defaults))
        try await model.open(root)
        XCTAssertEqual(model.shown.map(\.title), ["Pier", "Plan", "Tides"])
        XCTAssertEqual(model.shown.map(\.folder), ["", "Trip", ""])
        await model.search("ropes")
        XCTAssertEqual(model.shown.map(\.title), ["Plan"])
        await model.search("")
        XCTAssertEqual(model.shown.map(\.title), ["Pier", "Plan", "Tides"])
    }

    func testAModelStartsWithTheKeptFolder() async throws {
        try FolderAccess(defaults: defaults).remember(root)
        let model = PhoneModel(access: FolderAccess(defaults: defaults))
        await model.start()
        XCTAssertEqual(model.shown.map(\.title), ["Pier", "Plan", "Tides"])
        XCTAssertEqual(model.folderName, root.lastPathComponent)
    }
}
