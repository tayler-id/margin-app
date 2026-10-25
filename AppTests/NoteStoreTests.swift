import Foundation
import XCTest
@testable import Margin

final class NoteStoreTests: XCTestCase {
    private var root: URL!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteStoreTests-\(UUID().uuidString)")
        let files = [
            "Groceries.md", "Ideas.markdown", "todo.txt", "Projects/Margin plan.md", "Projects/Deep/Spec.MD",
            "Projects/attachments/kept.md", ".hidden.md", ".obsidian/workspace.md", ".git/HEAD.md", ".trash/old.md",
            "node_modules/pkg/readme.md", "attachments/diagram.md", "Journal/.drafts/secret.md",
        ]
        for file in files {
            let url = root.appendingPathComponent(file)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data("# \(file)\n".utf8).write(to: url)
        }
        let decomposed = "Cafe\u{301}.md"
        try Data("café\n".utf8).write(to: root.appendingPathComponent(decomposed))
    }

    private func setModified(_ path: String, _ seconds: TimeInterval) throws {
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: seconds)], ofItemAtPath: root.appendingPathComponent(path).path)
    }

    func testScanListsMarkdownFilesAndSkipsHiddenToolAndAttachmentFolders() async throws {
        let notes = try await NoteStore(root: root).scan()
        XCTAssertEqual(notes.map(\.id.relativePath).sorted(), [
            "Café.md", "Groceries.md", "Ideas.markdown", "Projects/Deep/Spec.MD", "Projects/Margin plan.md", "Projects/attachments/kept.md",
        ])
    }

    func testTitleAndFolderComeFromTheRelativePath() async throws {
        let notes = try await NoteStore(root: root).scan()
        let plan = try XCTUnwrap(notes.first { $0.id.relativePath == "Projects/Margin plan.md" })
        XCTAssertEqual(plan.title, "Margin plan")
        XCTAssertEqual(plan.folder, "Projects")
        XCTAssertEqual(plan.size, "# Projects/Margin plan.md\n".utf8.count)
        let groceries = try XCTUnwrap(notes.first { $0.id.relativePath == "Groceries.md" })
        XCTAssertEqual(groceries.folder, "")
    }

    func testFileNamesAreNFCNormalizedIntoTheID() async throws {
        let notes = try await NoteStore(root: root).scan()
        let cafe = try XCTUnwrap(notes.first { $0.title.hasPrefix("Caf") })
        XCTAssertEqual(Array(cafe.id.relativePath.unicodeScalars), Array("Caf\u{E9}.md".unicodeScalars))
    }

    func testExtraExtensionsAreIndexedWhenAsked() async throws {
        let notes = try await NoteStore(root: root, extensions: ["md", "markdown", "txt"]).scan()
        XCTAssertTrue(notes.contains { $0.id.relativePath == "todo.txt" })
    }

    func testModifiedDatesComeFromTheFiles() async throws {
        try setModified("Groceries.md", 1_000)
        try setModified("Ideas.markdown", 3_000)
        let notes = try await NoteStore(root: root).scan()
        XCTAssertEqual(notes.first { $0.id.relativePath == "Ideas.markdown" }?.modified, Date(timeIntervalSince1970: 3_000))
        XCTAssertEqual(notes.first { $0.id.relativePath == "Groceries.md" }?.modified, Date(timeIntervalSince1970: 1_000))
    }

    func testReadReturnsTheNoteText() async throws {
        let text = try await NoteStore(root: root).read(NoteID(relativePath: "Projects/Margin plan.md"))
        XCTAssertEqual(text, "# Projects/Margin plan.md\n")
    }

    func testNotesLocationPrefersTheOverrideThenTheSavedFolderThenAsks() {
        let home = URL(fileURLWithPath: "/Users/someone", isDirectory: true)
        let override = URL(fileURLWithPath: "/tmp/notes", isDirectory: true)
        XCTAssertEqual(NotesLocation.resolve(override: override, saved: "/Users/someone/Notes", home: home), .folder(override))
        XCTAssertEqual(NotesLocation.resolve(override: nil, saved: "/Users/someone/Notes", home: home), .folder(URL(fileURLWithPath: "/Users/someone/Notes", isDirectory: true)))
        XCTAssertEqual(NotesLocation.resolve(override: nil, saved: nil, home: home), .ask(suggested: URL(fileURLWithPath: "/Users/someone/Documents/Margin", isDirectory: true)))
        XCTAssertEqual(NotesLocation.resolve(override: nil, saved: "", home: home), .ask(suggested: URL(fileURLWithPath: "/Users/someone/Documents/Margin", isDirectory: true)))
    }
}
