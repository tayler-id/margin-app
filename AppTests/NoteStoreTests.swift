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

    func testAConflictCopySitsNextToTheNoteAndNumbersAroundATakenName() async throws {
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Journal"), withIntermediateDirectories: true)
        let date = try XCTUnwrap(Calendar.current.date(from: DateComponents(year: 2026, month: 1, day: 5, hour: 9, minute: 7)))
        let store = NoteStore(root: root)
        let note = NoteID(relativePath: "Journal/Day.md")
        let first = try await store.writeConflictCopy(of: note, data: Data("one\r\n".utf8), at: date)
        let second = try await store.writeConflictCopy(of: note, data: Data("two\n".utf8), at: date)
        XCTAssertEqual([first.relativePath, second.relativePath], ["Journal/Day (conflict 2026-01-05 0907).md", "Journal/Day (conflict 2026-01-05 0907 2).md"])
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent(first.relativePath)), Data("one\r\n".utf8), "the copy keeps the exact bytes")
    }

    func testAnImageGoesIntoTheAttachmentsFolderUnderItsTimeAndNumbersAroundATakenName() async throws {
        let date = try XCTUnwrap(Calendar.current.date(from: DateComponents(year: 2026, month: 11, day: 1, hour: 14, minute: 20, second: 3)))
        let png = Data([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
        let store = NoteStore(root: root)
        let first = try await store.writeAttachment(png, mime: "image/png", at: date)
        let second = try await store.writeAttachment(png, mime: "image/png", at: date)
        let photo = try await store.writeAttachment(Data([0xFF, 0xD8]), mime: "image/jpeg", at: date)
        XCTAssertEqual([first, second, photo], ["attachments/2026-11-01 14.20.03.png", "attachments/2026-11-01 14.20.03 2.png", "attachments/2026-11-01 14.20.03.jpg"])
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent(first)), png, "the file holds the pasted bytes")
        let renamed = NoteStore(root: root, attachmentsFolder: "assets")
        let elsewhere = try await renamed.writeAttachment(png, mime: "image/png", at: date)
        XCTAssertEqual(elsewhere, "assets/2026-11-01 14.20.03.png")
    }

    func testOnlyRasterImagesArePasted() async throws {
        let store = NoteStore(root: root)
        for mime in ["image/svg+xml", "text/plain", "application/pdf"] {
            do {
                _ = try await store.writeAttachment(Data("x".utf8), mime: mime, at: Date())
                XCTFail("\(mime) was written")
            } catch {
                XCTAssertEqual(error.localizedDescription, "Margin pastes PNG, JPEG, GIF, WebP, HEIC and TIFF images.", mime)
            }
        }
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: root.appendingPathComponent("attachments").path), ["diagram.md"], "nothing was written")
    }

    /// The watcher can deliver an outside edit after the next save, so the save checks the disk.
    func testASaveOverAnOutsideEditCopiesTheDiskBytesFirst() async throws {
        let date = try XCTUnwrap(Calendar.current.date(from: DateComponents(year: 2026, month: 1, day: 5, hour: 9, minute: 7)))
        let store = NoteStore(root: root)
        let id = NoteID(relativePath: "Groceries.md")
        _ = try await store.read(id)
        try Data("eggs\r\n".utf8).write(to: root.appendingPathComponent("Groceries.md"))
        let outcome = try await store.write(id, text: "milk\n", version: 1, at: date)
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Groceries (conflict 2026-01-05 0907).md")), Data("eggs\r\n".utf8), "the outside edit is kept byte for byte")
        XCTAssertEqual(outcome, .written(TextCodec.digest(Data("milk\n".utf8)), conflictCopy: NoteID(relativePath: "Groceries (conflict 2026-01-05 0907).md")))
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Groceries.md"), encoding: .utf8), "milk\n")
    }

    func testANoteStillDownloadingIsReadOnlyToWrite() async throws {
        try placeholder("Plan.md", size: 10)
        let store = NoteStore(root: root, startDownload: { _ in })
        _ = try? await store.read(NoteID(relativePath: "Plan.md"))
        let outcome = try await store.write(NoteID(relativePath: "Plan.md"), text: "typed\n", version: 1)
        XCTAssertEqual(outcome, .readOnly)
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Plan.md").path), "no file lands next to the placeholder")
    }

    /// Writes an iCloud Drive placeholder the way the old iCloud Drive did: a hidden
    /// ".<name>.icloud" property list next to where the file will land.
    private func placeholder(_ path: String, size: Int) throws {
        let url = root.appendingPathComponent(path)
        let name = url.lastPathComponent
        let plist: [String: Any] = ["NSURLNameKey": name, "NSURLFileSizeKey": size, "NSURLFileResourceTypeKey": "NSURLFileResourceTypeRegular"]
        let data = try PropertyListSerialization.data(fromPropertyList: plist, format: .binary, options: 0)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try data.write(to: url.deletingLastPathComponent().appendingPathComponent(".\(name).icloud"))
    }

    func testAnICloudPlaceholderIsListedUnderItsRealName() async throws {
        try placeholder("Plan.md", size: 1234)
        try placeholder("Work/Draft.markdown", size: 99)
        try placeholder("photo.png", size: 5000)
        try placeholder("Both.md", size: 7)
        try Data("arrived\n".utf8).write(to: root.appendingPathComponent("Both.md"))
        let notes = try await NoteStore(root: root).scan()
        XCTAssertEqual(notes.filter { $0.id.relativePath == "Both.md" }.map(\.isPlaceholder), [false], "a downloaded note is listed once")
        let placeholders = notes.filter(\.isPlaceholder).map { "\($0.id.relativePath) \($0.title) \($0.folder) \($0.size)" }.sorted()
        XCTAssertEqual(placeholders, ["Plan.md Plan  1234", "Work/Draft.markdown Draft Work 99"])
    }

    func testAPlaceholderIsFoundByItsTitleFromLaunch() async throws {
        try placeholder("Itinerary.md", size: 10)
        let index = NoteIndex()
        await index.build(root: root, notes: try await NoteStore(root: root).scan())
        let found = await index.search("itinerary").map(\.id.relativePath)
        XCTAssertEqual(found, ["Itinerary.md"])
    }

    func testReadingAPlaceholderStartsTheDownloadAndSaysSo() async throws {
        try placeholder("Plan.md", size: 10)
        let asked = LockedList<URL>()
        let store = NoteStore(root: root, startDownload: { asked.append($0) })
        do {
            _ = try await store.read(NoteID(relativePath: "Plan.md"))
            XCTFail("a placeholder has no text to read yet")
        } catch let error as NotDownloaded {
            XCTAssertEqual(error, NotDownloaded(id: NoteID(relativePath: "Plan.md")))
        }
        XCTAssertEqual(asked.items, [root.appendingPathComponent("Plan.md")])
    }

    func testAChangedPlaceholderIsTheNoteItStandsFor() async throws {
        try placeholder("Plan.md", size: 10)
        let base = root.resolvingSymlinksInPath()
        let changes = await NoteStore(root: root).changes(at: [base.appendingPathComponent(".Plan.md.icloud").path])
        XCTAssertEqual(changes.updated.map { "\($0.meta.id.relativePath) \($0.meta.isPlaceholder) [\($0.text)]" }, ["Plan.md true []"])
    }

    func testChangedPathsBecomeNotesWithTextAndGonePaths() async throws {
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Moved"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".hidden"), withIntermediateDirectories: true)
        try Data("gamma\n".utf8).write(to: root.appendingPathComponent("Gamma.md"))
        try Data("gee\n".utf8).write(to: root.appendingPathComponent("Moved/G.md"))
        try Data("hidden\n".utf8).write(to: root.appendingPathComponent(".hidden/H.md"))
        try Data("text\n".utf8).write(to: root.appendingPathComponent("plain.txt"))
        let base = root.resolvingSymlinksInPath()
        let paths = ["Gamma.md", "Moved", ".hidden", ".hidden/H.md", "plain.txt", "Gone.md", "Gone folder"].map { base.appendingPathComponent($0).path } + ["/elsewhere/x.md"]
        let changes = await NoteStore(root: root).changes(at: paths)
        XCTAssertEqual(changes.updated.map { "\($0.meta.id.relativePath)=\($0.text)" }.sorted(), ["Gamma.md=gamma\n", "Moved/G.md=gee\n"])
        XCTAssertEqual(changes.gone, ["Gone.md", "Gone folder"])
    }

    /// M4-P3-1: a git checkout or npm install inside a skipped folder walks nothing.
    func testAChangedFolderInsideASkippedOneIsNotWalked() async throws {
        for path in ["node_modules/m/n.md", ".git/objects/o.md", "attachments/sub/a.md"] {
            let url = root.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data("x\n".utf8).write(to: url)
        }
        let store = NoteStore(root: root)
        let base = root.resolvingSymlinksInPath()
        let changes = await store.changes(at: ["node_modules", "node_modules/m", ".git/objects", "attachments/sub"].map { base.appendingPathComponent($0).path })
        XCTAssertEqual(changes.updated.map(\.meta.id.relativePath), [])
        let walks = await store.folderWalks
        XCTAssertEqual(walks, 0, "no folder under a skipped one is walked")
    }

    func testScanSkipsAFolderItCannotReadAndListsTheRest() async throws {
        let locked = root.appendingPathComponent("Locked")
        try FileManager.default.createDirectory(at: locked, withIntermediateDirectories: true)
        try Data("secret\n".utf8).write(to: locked.appendingPathComponent("Secret.md"))
        try FileManager.default.setAttributes([.posixPermissions: 0o000], ofItemAtPath: locked.path)
        defer { try? FileManager.default.setAttributes([.posixPermissions: 0o755], ofItemAtPath: locked.path) }
        let notes = try await NoteStore(root: root).scan().map(\.id.relativePath)
        XCTAssertFalse(notes.contains("Locked/Secret.md"))
        XCTAssertTrue(notes.contains("Groceries.md"))
    }

    /// A list row's two lines hold about 80 characters (U4), so the snippet window keeps the match in view.
    func testTheListSnippetIsCutToTheRowAroundTheMatch() async throws {
        let line = "The panel opened faster than the old espresso machine that sat by the window, and the coffee was ready before the kettle had even started to boil."
        try Data("# Monday\n\n\(line)\n".utf8).write(to: root.appendingPathComponent("Monday.md"))
        let snippet = await NoteStore(root: root).snippet(NoteID(relativePath: "Monday.md"), query: "coffee")
        XCTAssertEqual(snippet, Snippet(text: "…at by the window, and the coffee was ready before the kettle had even started to…", highlights: [NSRange(location: 27, length: 6)]))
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

    func testReadReturnsTheTextShapeDigestAndMeta() async throws {
        try setModified("Projects/Margin plan.md", 5_000)
        let note = try await NoteStore(root: root).read(NoteID(relativePath: "Projects/Margin plan.md"))
        XCTAssertEqual(note.text, "# Projects/Margin plan.md\n")
        XCTAssertEqual(note.shape, TextShape(encoding: .utf8, hasBOM: false, lineEnding: .lf, endsWithNewline: true))
        XCTAssertEqual(note.diskDigest.hex, "82a1e294e93dbcd74124bf9cb8f2a78af7cbdde0c6efe9d6c0b0ceafc13510b7")
        XCTAssertEqual(note.meta.title, "Margin plan")
        XCTAssertEqual(note.meta.folder, "Projects")
        XCTAssertEqual(note.meta.modified, Date(timeIntervalSince1970: 5_000))
        XCTAssertNil(note.readOnlyReason)
    }

    func testReadOfALatin1FileIsReadOnly() async throws {
        try Data([0x63, 0x61, 0x66, 0xE9]).write(to: root.appendingPathComponent("Latin1.md"))
        let note = try await NoteStore(root: root).read(NoteID(relativePath: "Latin1.md"))
        XCTAssertEqual(note.readOnlyReason, TextCodec.undecodable)
    }

    private func refused(_ paths: [String], by action: (NoteID) async throws -> Void) async -> [String] {
        var refused: [String] = []
        for path in paths {
            do {
                try await action(NoteID(relativePath: path))
            } catch let error as UnsafeNoteID {
                refused.append(error.relativePath)
            } catch {
                XCTFail("\(path) threw \(error) instead of UnsafeNoteID")
            }
        }
        return refused
    }

    func testWriteAndReadRefuseIdsThatAreNotPlainPathsInsideTheRoot() async throws {
        let outside = root.deletingLastPathComponent().appendingPathComponent("outside-\(UUID().uuidString).md")
        try Data("outside\n".utf8).write(to: outside)
        defer { try? FileManager.default.removeItem(at: outside) }
        let store = NoteStore(root: root)
        let paths = ["../\(outside.lastPathComponent)", "Projects/../../\(outside.lastPathComponent)", "/etc/x.md", "./Groceries.md", "Projects//Margin plan.md", ""]
        let refusedWrites = await refused(paths) { _ = try await store.write($0, text: "pwned\n", version: 1) }
        XCTAssertEqual(refusedWrites, paths)
        let refusedReads = await refused(paths) { _ = try await store.read($0) }
        XCTAssertEqual(refusedReads, paths)
        XCTAssertEqual(try String(contentsOf: outside, encoding: .utf8), "outside\n")
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("etc").path))
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Groceries.md"), encoding: .utf8), "# Groceries.md\n")
    }

    func testWriteRefusesPathsThroughSymlinksThatLeaveTheRoot() async throws {
        let elsewhere = root.deletingLastPathComponent().appendingPathComponent("elsewhere-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: elsewhere, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: elsewhere) }
        try Data("target\n".utf8).write(to: elsewhere.appendingPathComponent("target.md"))
        try FileManager.default.createSymbolicLink(at: root.appendingPathComponent("Linked"), withDestinationURL: elsewhere)
        try FileManager.default.createSymbolicLink(at: root.appendingPathComponent("Escape.md"), withDestinationURL: elsewhere.appendingPathComponent("target.md"))
        let store = NoteStore(root: root)
        let refusedWrites = await refused(["Linked/new.md", "Escape.md"]) { _ = try await store.write($0, text: "pwned\n", version: 1) }
        XCTAssertEqual(refusedWrites, ["Linked/new.md", "Escape.md"])
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: elsewhere.path), ["target.md"])
        XCTAssertEqual(try String(contentsOf: elsewhere.appendingPathComponent("target.md"), encoding: .utf8), "target\n")
    }

    func testWriteCreatesANewNoteInANewFolderInsideTheRoot() async throws {
        let outcome = try await NoteStore(root: root).write(NoteID(relativePath: "New folder/Fresh.md"), text: "fresh\n", version: 1)
        XCTAssertEqual(outcome, .written(TextCodec.digest(Data("fresh\n".utf8))))
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("New folder/Fresh.md"), encoding: .utf8), "fresh\n")
    }

    func testCreatingATakenNameInAnyCaseAddsTheFirstFreeNumber() async throws {
        let store = NoteStore(root: root)
        let first = try await store.create(title: "Groceries")
        let second = try await store.create(title: "groceries")
        XCTAssertEqual([first, second], [NoteID(relativePath: "Groceries 2.md"), NoteID(relativePath: "groceries 3.md")])
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Groceries 2.md"), encoding: .utf8), "")
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Groceries.md"), encoding: .utf8), "# Groceries.md\n", "the taken note keeps its text")
    }

    func testCreatingCountsADecomposedNameAndAnICloudPlaceholderAsTaken() async throws {
        try Data().write(to: root.appendingPathComponent(".Plan.md.icloud"))
        let store = NoteStore(root: root)
        let cafe = try await store.create(title: "Caf\u{E9}")
        let plan = try await store.create(title: "Plan")
        XCTAssertEqual([cafe, plan], [NoteID(relativePath: "Caf\u{E9} 2.md"), NoteID(relativePath: "Plan 2.md")])
    }

    func testCreatingCleansTheTitleIntoAFileName() async throws {
        let id = try await NoteStore(root: root).create(title: " Q3: plans/ideas\n")
        XCTAssertEqual(id, NoteID(relativePath: "Q3- plans-ideas.md"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathComponent("Q3- plans-ideas.md").path))
    }

    func testRenamingMovesTheFileInsideItsFolderUnderACleanName() async throws {
        let store = NoteStore(root: root)
        let renamed = try await store.rename(NoteID(relativePath: "Projects/Margin plan.md"), to: "Roadmap: v2")
        XCTAssertEqual(renamed, NoteID(relativePath: "Projects/Roadmap- v2.md"))
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Projects/Roadmap- v2.md"), encoding: .utf8), "# Projects/Margin plan.md\n")
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Projects/Margin plan.md").path))
    }

    func testRenamingToATakenNameNumbersItAndACaseChangeKeepsTheName() async throws {
        let store = NoteStore(root: root)
        _ = try await store.create(title: "Plan")
        let numbered = try await store.rename(NoteID(relativePath: "Groceries.md"), to: "plan")
        let recased = try await store.rename(numbered, to: "Plan 2")
        let same = try await store.rename(NoteID(relativePath: "Plan.md"), to: " Plan ")
        XCTAssertEqual([numbered, recased, same], [NoteID(relativePath: "plan 2.md"), NoteID(relativePath: "Plan 2.md"), NoteID(relativePath: "Plan.md")])
        XCTAssertTrue(try FileManager.default.contentsOfDirectory(atPath: root.path).contains("Plan 2.md"), "the file on disk has the new case")
    }

    func testAChangeReportedUnderAFilesOldCaseNamesTheFileAsTheFolderSpellsIt() async throws {
        let store = NoteStore(root: root)
        let renamed = try await store.rename(NoteID(relativePath: "Groceries.md"), to: "groceries")
        XCTAssertEqual(renamed, NoteID(relativePath: "groceries.md"))
        let changes = await store.changes(at: [root.appendingPathComponent("Groceries.md").path])
        XCTAssertEqual(changes.gone, ["Groceries.md"])
        XCTAssertEqual(changes.updated.map(\.meta.id.relativePath), ["groceries.md"])
    }

    func testASaveAfterARenameWritesTheNewNameWithNoConflictCopy() async throws {
        let store = NoteStore(root: root)
        _ = try await store.read(NoteID(relativePath: "Groceries.md"))
        let renamed = try await store.rename(NoteID(relativePath: "Groceries.md"), to: "Shopping")
        let outcome = try await store.write(renamed, text: "eggs\n", version: 1)
        XCTAssertEqual(outcome, .written(TextCodec.digest(Data("eggs\n".utf8))), "what Margin knew moved with the file")
    }

    func testLinkUpdatesRewriteEachLinkingNoteInItsOwnShape() async throws {
        try Data("[[Groceries]] and [g](Groceries.md)\n".utf8).write(to: root.appendingPathComponent("Links.md"))
        try Data("[[groceries]]\r\n".utf8).write(to: root.appendingPathComponent("Projects/Other.md"))
        let store = NoteStore(root: root)
        let before = try await store.scan()
        let renamed = try await store.rename(NoteID(relativePath: "Groceries.md"), to: "Shopping")
        let updates = await store.linkUpdates(from: NoteID(relativePath: "Groceries.md"), to: renamed, before: before, after: try await store.scan())
        XCTAssertEqual(updates.map { "\($0.note.relativePath) \($0.count)" }.sorted(), ["Links.md 2", "Projects/Other.md 1"])
        for update in updates { _ = try await store.apply(update) }
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Links.md"), encoding: .utf8), "[[Shopping]] and [g](Shopping.md)\n")
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Projects/Other.md")), Data("[[Shopping]]\r\n".utf8), "CRLF stays CRLF")
    }

    func testRenameSourcesReadEachNoteWithItsShapeAndLeaveOutWhatCannotBeWritten() async throws {
        try Data("users\r\nhere\r\n".utf8).write(to: root.appendingPathComponent("Windows.md"))
        try Data([0x75, 0x73, 0xFF, 0xFE, 0x65, 0x72]).write(to: root.appendingPathComponent("Broken.md"))
        let store = NoteStore(root: root)
        let ids = ["Windows.md", "Broken.md", "Gone.md"].map { NoteID(relativePath: $0) }
        let sources = await store.renameSources(ids)
        XCTAssertEqual(sources.map(\.note.relativePath), ["Windows.md"], "a note that opens read-only and one that is gone are left out")
        let source = try XCTUnwrap(sources.first)
        XCTAssertEqual(source.text, "users\nhere\n")
        let renamed = NoteStore.LinkUpdate(note: source.note, text: "people\nhere\n", count: 1, shape: source.shape, digest: source.digest)
        let applied = try await store.apply(renamed)
        XCTAssertTrue(applied)
        XCTAssertEqual(try Data(contentsOf: root.appendingPathComponent("Windows.md")), Data("people\r\nhere\r\n".utf8), "CRLF stays CRLF")
    }

    func testALinkUpdateLeavesANoteThatChangedOnDiskSinceItWasRead() async throws {
        try Data("[[Groceries]]\n".utf8).write(to: root.appendingPathComponent("Links.md"))
        let store = NoteStore(root: root)
        let before = try await store.scan()
        let renamed = try await store.rename(NoteID(relativePath: "Groceries.md"), to: "Shopping")
        let updates = await store.linkUpdates(from: NoteID(relativePath: "Groceries.md"), to: renamed, before: before, after: try await store.scan())
        try Data("rewritten elsewhere\n".utf8).write(to: root.appendingPathComponent("Links.md"))
        let applied = try await store.apply(try XCTUnwrap(updates.first))
        XCTAssertFalse(applied)
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Links.md"), encoding: .utf8), "rewritten elsewhere\n")
    }

    /// A trash that moves files into `folder`, so tests never touch the user's Trash.
    static func trash(into folder: URL) -> @Sendable (URL) throws -> URL {
        { url in
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
            let target = folder.appendingPathComponent("\(UUID().uuidString) \(url.lastPathComponent)")
            try FileManager.default.moveItem(at: url, to: target)
            return target
        }
    }

    func testTrashingMovesTheNoteOutAndRestoringPutsItBack() async throws {
        let store = NoteStore(root: root, trashItem: Self.trash(into: root.deletingLastPathComponent().appendingPathComponent("Trash-\(UUID().uuidString)")))
        let id = NoteID(relativePath: "Projects/Margin plan.md")
        let location = try await store.trash(id)
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Projects/Margin plan.md").path))
        XCTAssertEqual(try String(contentsOf: location, encoding: .utf8), "# Projects/Margin plan.md\n")
        let restored = try await store.restore(id, from: location)
        XCTAssertEqual(restored, id)
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Projects/Margin plan.md"), encoding: .utf8), "# Projects/Margin plan.md\n")
    }

    func testRestoringNumbersTheNoteWhenItsNameWasTakenMeanwhile() async throws {
        let store = NoteStore(root: root, trashItem: Self.trash(into: root.deletingLastPathComponent().appendingPathComponent("Trash-\(UUID().uuidString)")))
        let location = try await store.trash(NoteID(relativePath: "Groceries.md"))
        try Data("new\n".utf8).write(to: root.appendingPathComponent("Groceries.md"))
        let restored = try await store.restore(NoteID(relativePath: "Groceries.md"), from: location)
        XCTAssertEqual(restored, NoteID(relativePath: "Groceries 2.md"))
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Groceries 2.md"), encoding: .utf8), "# Groceries.md\n")
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Groceries.md"), encoding: .utf8), "new\n")
    }

    func testAWriteToANoteThatMovedOrWentToTheTrashWritesNothing() async throws {
        let store = NoteStore(root: root, trashItem: Self.trash(into: root.deletingLastPathComponent().appendingPathComponent("Trash-\(UUID().uuidString)")))
        let groceries = NoteID(relativePath: "Groceries.md")
        let plan = NoteID(relativePath: "Projects/Margin plan.md")
        _ = try await store.read(groceries)
        _ = try await store.read(plan)
        _ = try await store.trash(groceries)
        _ = try await store.rename(plan, to: "Roadmap")
        let late = try await store.write(groceries, text: "late\n", version: 5)
        let moved = try await store.write(plan, text: "late\n", version: 5)
        XCTAssertEqual([late, moved], [.stale, .stale], "a save in flight cannot write the old name back")
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Groceries.md").path))
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Projects/Margin plan.md").path))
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

/// A list that a @Sendable closure can append to.
final class LockedList<Item: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: [Item] = []
    func append(_ item: Item) { lock.withLock { stored.append(item) } }
    var items: [Item] { lock.withLock { stored } }
}
