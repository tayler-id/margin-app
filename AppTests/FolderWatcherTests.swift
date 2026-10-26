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

    func testWritingANoteDeliversItsPath() async throws {
        let watcher = try XCTUnwrap(FolderWatcher(root: root))
        defer { watcher.stop() }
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

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("FolderWatchTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try write("A.md", "alpha\n")
        try write("B.md", "beta\n")
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "FolderWatchTests-\(UUID().uuidString)"))
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: defaults))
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

    func testHiddenAttachmentsAndNodeModulesFoldersStayOut() async throws {
        try write(".git/x.md", "git\n")
        try write("attachments/a.md", "attached\n")
        try write("node_modules/m/n.md", "module\n")
        try write("Visible.md", "visible\n")
        await waitUntil(timeout: .seconds(5)) { listed.contains("Visible.md") }
        XCTAssertEqual(listed.sorted(), ["A.md", "B.md", "Visible.md"])
    }
}
