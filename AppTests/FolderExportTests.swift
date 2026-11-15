import XCTest
@testable import Margin

/// M24.28: Export Notes Folder… copies every note and every file a note names, byte for byte.
final class FolderExportWordsTests: XCTestCase {
    func testTheWordsCountNotesAndFilesAndWhatICloudLeftOut() {
        XCTAssertEqual(FolderExport.words(FolderExport.Outcome(notes: 412, files: 37, leftOut: 0)), "Exported 412 notes and 37 files.")
        XCTAssertEqual(FolderExport.words(FolderExport.Outcome(notes: 1, files: 1, leftOut: 1)), "Exported 1 note and 1 file. Left out 1 that iCloud has not put on this Mac.")
        XCTAssertEqual(FolderExport.words(FolderExport.Outcome(notes: 2, files: 0, leftOut: 3)), "Exported 2 notes and 0 files. Left out 3 that iCloud has not put on this Mac.")
    }
}

@MainActor
final class FolderExportTests: XCTestCase {
    private var base: URL!
    private var root: URL!
    private var model: AppModel!
    private let utf16 = Data([0xFF, 0xFE, 0x23, 0x00, 0x20, 0x00, 0x42, 0x00, 0x0A, 0x00])

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("FolderExportTests-\(UUID().uuidString)")
        root = base.appendingPathComponent("Notes", isDirectory: true)
        let files: [String: Data] = [
            "Notes/a.md": Data("# A\n\n![](img/p.png) [doc](files/doc.pdf) [[B]] ![[pier.png]] ![](.secret.png) ![](https://example.com/x.png) [gone](files/gone.pdf) ![](files/big.pdf) ![](link.png)\n".utf8),
            "Notes/B.md": utf16,
            "Notes/Sub/c.md": Data("![](../img/p.png) ![](../../outside.png)\n".utf8),
            "Notes/img/p.png": Data("PNG".utf8),
            "Notes/files/doc.pdf": Data("PDF".utf8),
            "Notes/pier.png": Data("PIER".utf8),
            "Notes/unused.png": Data("UNUSED".utf8),
            "Notes/.secret.png": Data("SECRET".utf8),
            "Notes/.hidden/x.md": Data("# X\n".utf8),
            "outside.png": Data("OUT".utf8),
        ]
        for (path, bytes) in files {
            let url = base.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try bytes.write(to: url)
        }
        try FileManager.default.createSymbolicLink(at: root.appendingPathComponent("link.png"), withDestinationURL: base.appendingPathComponent("outside.png"))
        for (placeholder, name) in [("Notes/.Later.md.icloud", "Later.md"), ("Notes/files/.big.pdf.icloud", "big.pdf")] {
            let plist = try PropertyListSerialization.data(fromPropertyList: ["NSURLNameKey": name, "NSURLFileSizeKey": 10], format: .binary, options: 0)
            try plist.write(to: base.appendingPathComponent(placeholder))
        }
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("Snapshots")
        model.backupsBase = base.appendingPathComponent("Backups")
        // A test that reaches the Trash records it and refuses, so no temp folder lands in the user's Trash.
        model.trashItem = { [trashed] url in
            trashed.add(url)
            throw CocoaError(.fileWriteNoPermission)
        }
        try await model.choose(root, remember: false)
        await model.stopWatching()
    }

    final class Trashed: @unchecked Sendable {
        private let lock = NSLock()
        private var urls: [URL] = []
        func add(_ url: URL) { lock.withLock { urls.append(url) } }
        var all: [URL] { lock.withLock { urls } }
    }

    private let trashed = Trashed()

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    /// Every file and link under `folder`, by path, folders aside.
    private func listing(_ folder: URL) -> [String] {
        let walk = FileManager.default.enumerator(at: folder, includingPropertiesForKeys: [.isDirectoryKey])
        let start = folder.standardizedFileURL.path + "/"
        var found: [String] = []
        while let url = walk?.nextObject() as? URL {
            if (try? url.resourceValues(forKeys: [.isDirectoryKey]).isDirectory) != true { found.append(String(url.standardizedFileURL.path.dropFirst(start.count))) }
        }
        return found.sorted()
    }

    func testEveryNoteAndEachFileANoteNamesIsCopiedAtItsPath() async throws {
        let out = base.appendingPathComponent("Export")
        let outcome = try await model.exportFolder(to: out)
        XCTAssertEqual(outcome, FolderExport.Outcome(notes: 3, files: 3, leftOut: 2))
        XCTAssertEqual(listing(out), ["B.md", "Sub/c.md", "a.md", "files/doc.pdf", "img/p.png", "pier.png"],
                       "no unused picture, hidden file, link to a file outside the folder, missing file, or file and note still in iCloud")
        XCTAssertEqual(trashed.all, [])
        XCTAssertEqual(try Data(contentsOf: out.appendingPathComponent("B.md")), utf16, "a note's bytes as they are on disk")
        XCTAssertEqual(try Data(contentsOf: out.appendingPathComponent("img/p.png")), Data("PNG".utf8))
    }

    /// M24.32: Export Listed Notes… writes the listed notes and the files they name, and no other.
    func testOnlyTheListedNotesAndTheFilesTheyNameAreWritten() async throws {
        let out = base.appendingPathComponent("Export")
        let outcome = try await model.exportFolder(to: out, format: .markdown, only: [NoteID(relativePath: "a.md")])
        XCTAssertEqual(outcome, FolderExport.Outcome(notes: 1, files: 3, leftOut: 1), "files/big.pdf, which a.md names, is still in iCloud")
        XCTAssertEqual(listing(out), ["a.md", "files/doc.pdf", "img/p.png", "pier.png"])
    }

    func testAPlaceInsideTheNotesFolderOrHoldingItIsRefused() async throws {
        let places: [URL] = [root.appendingPathComponent("Inside"), base, root]
        for place in places {
            do {
                _ = try await model.exportFolder(to: place)
                XCTFail("exported to \(place.path)")
            } catch let error as Exporter.MarkdownExportError {
                XCTAssertEqual(error.localizedDescription, "Choose a folder outside the notes folder.")
            }
        }
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Inside").path))
        XCTAssertEqual(trashed.all, [], "a refused place is never sent to the Trash")
    }

    /// A file whose bytes iCloud has not brought down is left out and counted, so copying it starts no download.
    func testAFileNotOnThisMacIsLeftOut() throws {
        let out = base.appendingPathComponent("Export")
        let outcome = try FolderExport.write(notes: ["a.md"], assets: ["img/p.png", "pier.png"], from: root, to: out, isOnThisMac: { $0.lastPathComponent != "p.png" }, trash: { $0 })
        XCTAssertEqual(outcome, FolderExport.Outcome(notes: 1, files: 1, leftOut: 1))
        XCTAssertEqual(listing(out), ["a.md", "pier.png"])
    }

    func testAFolderAlreadyThereGoesToTheTrashFirst() async throws {
        let out = base.appendingPathComponent("Export")
        try FileManager.default.createDirectory(at: out, withIntermediateDirectories: true)
        try Data("old".utf8).write(to: out.appendingPathComponent("old.txt"))
        let bin = base.appendingPathComponent("Bin")
        try FileManager.default.createDirectory(at: bin, withIntermediateDirectories: true)
        model.trashItem = { url in
            let moved = bin.appendingPathComponent(url.lastPathComponent)
            try FileManager.default.moveItem(at: url, to: moved)
            return moved
        }
        _ = try await model.exportFolder(to: out)
        XCTAssertEqual(listing(bin), ["Export/old.txt"])
        XCTAssertFalse(listing(out).contains("old.txt"))
        XCTAssertTrue(listing(out).contains("a.md"))
    }
}
