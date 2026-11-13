import XCTest
@testable import Margin

/// M24.10: what the store writes for an import.
final class ImportStoreTests: XCTestCase {
    private var root = URL(fileURLWithPath: NSTemporaryDirectory())
    private var outside = URL(fileURLWithPath: NSTemporaryDirectory())

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("ImportStoreTests-\(UUID().uuidString)")
        outside = root.appendingPathExtension("outside")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: outside, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try FileManager.default.removeItem(at: root)
        try FileManager.default.removeItem(at: outside)
    }

    private func read(_ path: String) throws -> String { String(decoding: try Data(contentsOf: root.appendingPathComponent(path)), as: UTF8.self) }

    func testANoteIsWrittenWithItsTextAndATakenNameIsNumbered() async throws {
        let store = NoteStore(root: root)
        let first = try await store.create(title: "Trip: plan", in: "Journal", text: "# Trip\n\nCaf\u{e9}\n")
        let second = try await store.create(title: "Trip: plan", in: "Journal", text: "second\n")
        let empty = try await store.create(title: "Empty")
        XCTAssertEqual([first.relativePath, second.relativePath, empty.relativePath], ["Journal/Trip- plan.md", "Journal/Trip- plan 2.md", "Empty.md"])
        XCTAssertEqual(try read("Journal/Trip- plan.md"), "# Trip\n\nCaf\u{e9}\n")
        XCTAssertEqual(try read("Journal/Trip- plan 2.md"), "second\n")
        XCTAssertEqual(try read("Empty.md"), "")
    }

    func testTheOriginalIsCopiedIntoTheAttachmentsFolderUnderItsOwnNameAndStaysWhereItWas() async throws {
        let store = NoteStore(root: root)
        let source = outside.appendingPathComponent("Trip: plan.rtf")
        try Data("rtf one".utf8).write(to: source)
        let first = try await store.keepOriginal(source)
        try Data("rtf two".utf8).write(to: source)
        let second = try await store.keepOriginal(source)
        XCTAssertEqual([first, second], ["attachments/Trip- plan.rtf", "attachments/Trip- plan 2.rtf"])
        XCTAssertEqual(try read("attachments/Trip- plan.rtf"), "rtf one")
        XCTAssertEqual(try read("attachments/Trip- plan 2.rtf"), "rtf two")
        XCTAssertEqual(String(decoding: try Data(contentsOf: source), as: UTF8.self), "rtf two")
    }

    func testAnImportedFolderTakesAFreeNameAndAFileIsWrittenOnlyInsideItAndOnlyWhereNoneIs() async throws {
        let store = NoteStore(root: root)
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Trip"), withIntermediateDirectories: true)
        try Data("# Vault\n".utf8).write(to: root.appendingPathComponent("Vault.md"))
        let trip = try await store.makeFolder(named: "Trip")
        let vault = try await store.makeFolder(named: "Vault")
        let cleaned = try await store.makeFolder(named: "Q3: plan", in: "Trip 2")
        XCTAssertEqual([trip, vault, cleaned], ["Trip 2", "Vault 2", "Trip 2/Q3- plan"])
        try await store.writeImported(Data("deep".utf8), at: "a/b/c.md", under: "Trip 2")
        XCTAssertEqual(try read("Trip 2/a/b/c.md"), "deep")
        for path in ["../out.md", "a/../../out.md", "", "a//b.md", "./a.md", "a/./b.md", "a/.."] {
            do {
                try await store.writeImported(Data("x".utf8), at: path, under: "Trip 2")
                XCTFail("\(path) was written")
            } catch {
                XCTAssertEqual(error.localizedDescription, "A file's path would put it outside the folder it is imported into.", path)
            }
        }
        do {
            try await store.writeImported(Data("again".utf8), at: "a/b/c.md", under: "Trip 2")
            XCTFail("a file was written over")
        } catch {
            XCTAssertEqual((error as? CocoaError)?.code, .fileWriteFileExists)
        }
        XCTAssertEqual(try read("Trip 2/a/b/c.md"), "deep")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.path).sorted(), ["Trip", "Trip 2", "Vault 2", "Vault.md"])
    }

    func testAPackageIsCopiedWholeAndTheFolderIsTheOneSettingsName() async throws {
        let store = NoteStore(root: root, attachmentsFolder: "assets")
        let package = outside.appendingPathComponent("Pictures.rtfd")
        try FileManager.default.createDirectory(at: package, withIntermediateDirectories: true)
        try Data("rtf".utf8).write(to: package.appendingPathComponent("TXT.rtf"))
        try Data("png".utf8).write(to: package.appendingPathComponent("dot.png"))
        let path = try await store.keepOriginal(package)
        XCTAssertEqual(path, "assets/Pictures.rtfd")
        XCTAssertEqual(try read("assets/Pictures.rtfd/TXT.rtf"), "rtf")
        XCTAssertEqual(try read("assets/Pictures.rtfd/dot.png"), "png")
    }
}
