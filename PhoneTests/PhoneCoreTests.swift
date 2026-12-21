import XCTest
@testable import MarginPhone

/// M37.2: the Mac's note store, index and front matter, compiled from the same files, run on iOS.
final class PhoneCoreTests: XCTestCase {
    private var root: URL!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PhoneCoreTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Trip"), withIntermediateDirectories: true)
        try Data("# Pier\n\nForty metres from the wall.\n".utf8).write(to: root.appendingPathComponent("Pier.md"))
        try Data("---\ntags: [trip]\n---\n# Plan\n\nPack the ropes.\n".utf8).write(to: root.appendingPathComponent("Trip/Plan.md"))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    func testTheStoreListsTheNotesTheIndexFindsOneAndFrontMatterReadsItsTags() async throws {
        let store = NoteStore(root: root)
        let metas = try await store.scan()
        XCTAssertEqual(metas.map(\.id.relativePath).sorted(), ["Pier.md", "Trip/Plan.md"])
        let index = NoteIndex()
        await index.build(root: root, notes: metas)
        let found = await index.searchReporting("forty")
        XCTAssertEqual(found.notes.map(\.id.relativePath), ["Pier.md"])
        let plan = try await store.peek(NoteID(relativePath: "Trip/Plan.md"))
        XCTAssertEqual(FrontMatter.split(plan.text).front?.map(String.init), ["tags: [trip]"])
        XCTAssertEqual(String(FrontMatter.split(plan.text).body), "# Plan\n\nPack the ropes.\n")
    }

    func testANoteCreatedOnThePhoneIsAPlainFileInTheFolder() async throws {
        let store = NoteStore(root: root)
        _ = try await store.scan()
        let id = try await store.create(title: "Tide times", text: "# Tide times\n")
        XCTAssertEqual(id.relativePath, "Tide times.md")
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Tide times.md"), encoding: .utf8), "# Tide times\n")
    }
}
