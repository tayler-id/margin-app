import XCTest
@testable import Margin

/// M42.3: an encrypted note, `<name>.md.age`, is listed under its own name, and no reader but the
/// editor's open reads it.
final class EncryptedNoteStoreTests: XCTestCase {
    private var root: URL!
    private var armored = ""

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("EncryptedNoteStoreTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        let identity = Age.Identity.generate()
        armored = String(decoding: try Age.encrypt(Data("# Plan\n\nThe harbour wall.\n".utf8), to: try XCTUnwrap(identity.recipient)), as: UTF8.self)
        try Data(armored.utf8).write(to: root.appendingPathComponent("Plan.md.age"))
        try Data("# Open\n\nA plain note.\n".utf8).write(to: root.appendingPathComponent("Open.md"))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    func testAnEncryptedNoteIsListedUnderItsNameAndOnlyItsOwnReadReadsIt() async throws {
        let store = NoteStore(root: root)
        let metas = try await store.scan()
        let plan = try XCTUnwrap(metas.first { $0.id.relativePath == "Plan.md.age" })
        XCTAssertEqual(plan.title, "Plan")
        XCTAssertTrue(plan.id.isEncrypted)
        XCTAssertFalse(NoteID(relativePath: "Open.md").isEncrypted)
        do {
            _ = try await store.peek(plan.id)
            XCTFail("peek read an encrypted note")
        } catch {
            XCTAssertEqual(error.localizedDescription, "This note is encrypted.")
        }
        do {
            _ = try await store.read(plan.id)
            XCTFail("read read an encrypted note")
        } catch {
            XCTAssertEqual(error.localizedDescription, "This note is encrypted.")
        }
        let own = try await store.readEncrypted(plan.id)
        XCTAssertEqual(own.data, Data(armored.utf8))
    }

    func testTheIndexAndTheWatchersReaderGiveAnEncryptedNoteNoWords() async throws {
        let store = NoteStore(root: root)
        let metas = try await store.scan()
        let index = NoteIndex()
        await index.build(root: root, notes: metas)
        let byTitle = await index.search("Plan").map(\.id.relativePath)
        XCTAssertEqual(byTitle, ["Plan.md.age"])
        // The armor's own words would be in an index that read the file.
        let byArmor = await index.search("ENCRYPTED").map(\.id.relativePath)
        XCTAssertEqual(byArmor, [])
        let changes = await store.changes(at: [root.appendingPathComponent("Plan.md.age").path])
        XCTAssertEqual(changes.updated.map(\.meta.id.relativePath), ["Plan.md.age"])
        XCTAssertEqual(changes.updated.map(\.text), [""])
    }
}
