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
