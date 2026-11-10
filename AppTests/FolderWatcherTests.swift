import Foundation
import XCTest
@testable import Margin

/// Polls an async `condition` until it holds, failing after `timeout`.
@MainActor func waitUntilAsync(timeout: Duration = .seconds(5), file: StaticString = #filePath, line: UInt = #line, _ condition: () async -> Bool) async {
    let deadline = ContinuousClock.now + timeout
    while !(await condition()) {
        guard ContinuousClock.now < deadline else { return XCTFail("condition never held", file: file, line: line) }
        try? await Task.sleep(for: .milliseconds(20))
    }
}

final class FolderWatcherTests: XCTestCase {
    private var root: URL!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("FolderWatcherTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    /// The first delivery that names `name`, or nil after `timeout`.
    private func delivery(from watcher: FolderWatcher, naming name: String, within timeout: Duration = .seconds(3)) async -> FolderEvents? {
        await withTaskGroup(of: FolderEvents?.self) { group in
            group.addTask {
                for await events in watcher.events where events.paths.contains(where: { $0.hasSuffix("/" + name) }) { return events }
                return nil
            }
            group.addTask {
                try? await Task.sleep(for: timeout)
                return nil
            }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
    }

    /// The first delivery that asks for a rescan, or nil after `timeout`.
    private func rescan(from watcher: FolderWatcher, within timeout: Duration = .seconds(3)) async -> FolderEvents? {
        await withTaskGroup(of: FolderEvents?.self) { group in
            group.addTask {
                for await events in watcher.events where events.rescan { return events }
                return nil
            }
            group.addTask {
                try? await Task.sleep(for: timeout)
                return nil
            }
            let first = await group.next() ?? nil
            group.cancelAll()
            return first
        }
    }

    /// M4-P1-1: FSEvents reports a change to the watched folder itself only to a stream that asks.
    func testRenamingTheRootDeliversARescan() async throws {
        let watcher = try XCTUnwrap(FolderWatcher(root: root))
        defer { watcher.stop() }
        try await Task.sleep(for: .milliseconds(200))
        try FileManager.default.moveItem(at: root, to: root.appendingPathExtension("moved"))
        let events = await rescan(from: watcher)
        XCTAssertEqual(events?.rescan, true, "a renamed root asks for a rescan")
    }

    func testWritingANoteDeliversItsPath() async throws {
        let watcher = try XCTUnwrap(FolderWatcher(root: root))
        defer { watcher.stop() }
        // FSEvents can miss a write made in the first milliseconds after the stream starts.
        try await Task.sleep(for: .milliseconds(200))
        try Data("new\n".utf8).write(to: root.appendingPathComponent("New.md"))
        let events = await delivery(from: watcher, naming: "New.md")
        // FSEvents reports the real path, /private/var, which resolvingSymlinksInPath would shorten.
        let real = try XCTUnwrap(realpath(root.path, nil).map { String(cString: $0) })
        XCTAssertEqual(events?.paths.contains(real + "/New.md"), true)
    }

    func testStoppingEndsTheStream() async throws {
        let watcher = try XCTUnwrap(FolderWatcher(root: root))
        watcher.stop()
        let ended = await withTaskGroup(of: Bool.self) { group in
            group.addTask {
                for await _ in watcher.events {}
                return true
            }
            group.addTask {
                try? await Task.sleep(for: .seconds(2))
                return false
            }
            let first = await group.next() ?? false
            group.cancelAll()
            return first
        }
        XCTAssertTrue(ended, "the stream finishes once the watcher stops")
    }
}

/// The model watching a real temp folder: what changes on disk reaches the index and the list.
@MainActor
final class FolderWatchTests: XCTestCase {
    private var root: URL!
    private var model: AppModel!
    private var editor: FakeEditor!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("FolderWatchTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try write("A.md", "alpha\n")
        try write("B.md", "beta\n")
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "FolderWatchTests-\(UUID().uuidString)"))
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        try await model.choose(root, remember: false)
    }

    private func write(_ path: String, _ text: String) throws {
        let url = root.appendingPathComponent(path)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(text.utf8).write(to: url)
    }

    private var listed: [String] { model.results.map(\.id.relativePath) }

    private func found(_ word: String) async -> [String] {
        await model.index.search(word).map(\.id.relativePath)
    }

    func testNotesCreatedEditedAndDeletedOnDiskReachTheIndexAndTheList() async throws {
        try write("C.md", "gamma\n")
        await waitUntil(timeout: .seconds(5)) { listed.contains("C.md") }
        let gamma = await found("gamma")
        XCTAssertEqual(gamma, ["C.md"])

        try write("A.md", "alpha delta\n")
        await waitUntilAsync { await found("delta") == ["A.md"] }

        try FileManager.default.removeItem(at: root.appendingPathComponent("B.md"))
        await waitUntil(timeout: .seconds(5)) { !listed.contains("B.md") }
        let beta = await found("beta")
        XCTAssertEqual(beta, [])
    }

    func testAMovedFolderTakesItsNotesWithIt() async throws {
        try write("Sub/G.md", "gee\n")
        await waitUntil(timeout: .seconds(5)) { listed.contains("Sub/G.md") }
        try FileManager.default.moveItem(at: root.appendingPathComponent("Sub"), to: root.appendingPathComponent("Moved"))
        await waitUntil(timeout: .seconds(5)) { listed.contains("Moved/G.md") && !listed.contains("Sub/G.md") }
        let gee = await found("gee")
        XCTAssertEqual(gee, ["Moved/G.md"])
    }

    func testARescanAfterDroppedEventsMatchesTheDisk() async throws {
        await model.stopWatching()
        try FileManager.default.removeItem(at: root.appendingPathComponent("B.md"))
        try write("C.md", "gamma\n")
        await model.apply(FolderEvents(paths: [], rescan: true))
        XCTAssertEqual(listed.sorted(), ["A.md", "C.md"])
        let gamma = await found("gamma")
        let beta = await found("beta")
        XCTAssertEqual(gamma, ["C.md"])
        XCTAssertEqual(beta, [])
    }

    /// The notes on disk now, by the same rules as the scan, read straight from the file system.
    private func notesOnDisk() throws -> Set<String> {
        let base = root.resolvingSymlinksInPath().path + "/"
        let files = FileManager.default.enumerator(at: root, includingPropertiesForKeys: nil, options: [.skipsHiddenFiles])?
            .compactMap { ($0 as? URL)?.resolvingSymlinksInPath().path } ?? []
        return Set(files.filter { $0.hasSuffix(".md") }.map { String($0.dropFirst(base.count)) })
    }

    /// 1,000 creates across ten folders. Once the index holds them, an edit to every third note, a
    /// delete of every fifth, and a move of one folder of 100, as fast as the file system takes
    /// them, so the deletes and the move land on notes the index already has. Tokens are fixed
    /// width, so a prefix search for one matches only that note. Each note links to another by
    /// title, so the link graph sees creates, edits that change a link, deletes that leave a link
    /// missing, and a move that keeps it (M16.1).
    func testAStormOfOutsideChangesLeavesTheIndexAndListMatchingTheDisk() async throws {
        let token = { (kind: String, n: Int) in kind + String(format: "%04d", n) }
        let created = { (n: Int) in "Storm/F\(n % 10)/N\(n).md" }
        let final = { (n: Int) in n % 10 == 9 ? "Storm/G9/N\(n).md" : created(n) }
        let indexMatchesDisk = { [self] () async -> Bool in
            guard let disk = try? notesOnDisk() else { return false }
            return await model.index.ids == Set(disk.map(NoteID.init(relativePath:)))
        }
        for n in 0..<1000 { try write(created(n), "storm \(token("c", n)) [[N\((n + 1) % 1000)]]\n") }
        await waitUntilAsync(timeout: .seconds(60)) { await indexMatchesDisk() }
        let afterCreates = await model.index.count
        XCTAssertEqual(afterCreates, 1002)

        for n in stride(from: 0, to: 1000, by: 3) { try write(created(n), "storm \(token("c", n)) \(token("e", n)) [[N\((n + 2) % 1000)]]\n") }
        for n in stride(from: 0, to: 1000, by: 5) { try FileManager.default.removeItem(at: root.appendingPathComponent(created(n))) }
        try FileManager.default.moveItem(at: root.appendingPathComponent("Storm/F9"), to: root.appendingPathComponent("Storm/G9"))
        let expected = try notesOnDisk()
        XCTAssertEqual(expected.count, 2 + 800)
        await waitUntilAsync(timeout: .seconds(60)) { await indexMatchesDisk() }
        await waitUntil(timeout: .seconds(5)) { Set(listed) == expected }
        var wrong: [String] = []
        for n in stride(from: 0, to: 1000, by: 3) {
            let hits = await found(token("e", n))
            if hits != (n % 5 == 0 ? [] : [final(n)]) { wrong.append("\(token("e", n)) -> \(hits)") }
        }
        XCTAssertEqual(wrong, [], "every edit is in the index under the note's final path, and no deleted note is")

        let fresh = LinkGraph(notes: try model.notes.map { note in
            (note, LinkScan.links(in: try String(contentsOf: root.appendingPathComponent(note.id.relativePath), encoding: .utf8)))
        })
        let graph = await model.index.links
        XCTAssertEqual(graph, fresh, "the link graph after the storm is the one a fresh build of the disk gives")
        // N8 is untouched and links to N9, which moved to G9. N6 was edited to link to N8, and N7 is untouched and links to N8.
        XCTAssertEqual(graph.backlinks(to: NoteID(relativePath: final(9))), [NoteID(relativePath: final(8))])
        XCTAssertEqual(graph.backlinks(to: NoteID(relativePath: final(8))), [final(6), final(7)].map(NoteID.init(relativePath:)))
    }

    /// M4-P2-5: the skipped paths are delivered for certain, by a sentinel written after them and
    /// by applying their paths once more, so a broken skip rule cannot hide in a later delivery.
    func testHiddenAttachmentsAndNodeModulesFoldersStayOut() async throws {
        try write(".git/x.md", "git\n")
        try write("attachments/a.md", "attached\n")
        try write("node_modules/m/n.md", "module\n")
        try write("Visible.md", "visible\n")
        await waitUntil(timeout: .seconds(5)) { listed.contains("Visible.md") }
        try write("Sentinel.md", "sentinel\n")
        await waitUntil(timeout: .seconds(5)) { listed.contains("Sentinel.md") }
        let skipped = [".git", ".git/x.md", "attachments", "attachments/a.md", "node_modules", "node_modules/m", "node_modules/m/n.md"]
        await model.apply(FolderEvents(paths: skipped.map { root.resolvingSymlinksInPath().appendingPathComponent($0).path }, rescan: false))
        XCTAssertEqual(listed.sorted(), ["A.md", "B.md", "Sentinel.md", "Visible.md"])
    }

    /// M4-P1-1: a renamed or unmounted notes folder leaves an empty list and the open note marked deleted.
    func testRenamingTheNotesFolderEmptiesTheListAndMarksTheOpenNoteDeleted() async throws {
        let open = try XCTUnwrap(model.openNote)
        try await Task.sleep(for: .milliseconds(200))
        try FileManager.default.moveItem(at: root, to: root.appendingPathExtension("moved"))
        await waitUntil(timeout: .seconds(5)) { listed.isEmpty }
        XCTAssertEqual(editor.sent.last, .markDeleted(MarkDeleted(id: open)))
    }
}
