import XCTest
@testable import Margin

/// M24.371: a notes folder's own themes, each `.css` file in `.margin/themes/`.
@MainActor
final class OwnThemesTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let storage = MemorySettings()
    private let night = ":root { --surface: rgb(10, 12, 20); --label: rgba(220, 225, 240, 0.9); }\n"

    private var themes: URL { root.appendingPathComponent(".margin/themes") }

    override func setUp() async throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("OwnThemesTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        root = base.appendingPathComponent("Notes")
        try FileManager.default.createDirectory(at: themes, withIntermediateDirectories: true)
        try Data(night.utf8).write(to: themes.appendingPathComponent("Night.css"))
        try Data(":root {}\n".utf8).write(to: themes.appendingPathComponent("Annual.css"))
        try Data("not a theme\n".utf8).write(to: themes.appendingPathComponent("notes.txt"))
        try Data(":root {}\n".utf8).write(to: themes.appendingPathComponent(".hidden.css"))
        try FileManager.default.createDirectory(at: themes.appendingPathComponent("sub"), withIntermediateDirectories: true)
        try Data(":root {}\n".utf8).write(to: themes.appendingPathComponent("sub/Deep.css"))
        try Data("# Plan\n".utf8).write(to: root.appendingPathComponent("Plan.md"))
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("Snapshots")
        model.backupsBase = base.appendingPathComponent("Backups")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root.deletingLastPathComponent())
    }

    private var sent: [String] { editor.sent.compactMap { if case .ownTheme(let theme) = $0 { theme.css } else { nil } } }

    func testTheFoldersThemesAreItsCSSFilesByName() {
        XCTAssertEqual(OwnThemes.names(in: root), ["Annual", "Night"])
        XCTAssertEqual(OwnThemes.names(in: nil), [])
        XCTAssertEqual(OwnThemes.names(in: root.appendingPathComponent("missing")), [])
    }

    func testANameGivesItsFilesCSSAndNothingElseGivesNone() {
        XCTAssertEqual(OwnThemes.css(named: "Night", in: root), night)
        XCTAssertEqual(OwnThemes.css(named: "Nope", in: root), "")
        XCTAssertEqual(OwnThemes.css(named: "sub/Deep", in: root), "", "a name is one file in the themes folder, not in a folder inside it")
        XCTAssertEqual(OwnThemes.css(named: ".hidden", in: root), "")
    }

    func testOnlyAPathInTheThemesFolderCounts() {
        XCTAssertTrue(OwnThemes.touched(["/n/.margin/themes/Night.css"]))
        XCTAssertTrue(OwnThemes.touched(["/n/.margin/snippets.json", "/n/.margin/themes"]))
        XCTAssertFalse(OwnThemes.touched(["/n/.margin/snippets.json"]))
        XCTAssertFalse(OwnThemes.touched(["/n/themes/Night.css"]))
    }

    func testTheChosenThemesCSSReachesThePageOnceAndAgainWhenItChangesOrGoes() async throws {
        AppSettings(defaults: storage).ownTheme = "Night"
        try await model.choose(root, remember: false)
        await model.stopWatching()
        XCTAssertEqual(sent, [night])
        editor.sent = []
        await model.sendOwnTheme()
        XCTAssertEqual(sent, [], "the same CSS is not sent twice")
        let brighter = ":root { --surface: rgb(20, 24, 40); }\n"
        try Data(brighter.utf8).write(to: themes.appendingPathComponent("Night.css"))
        await model.sendOwnTheme()
        XCTAssertEqual(sent, [brighter])
        await model.sendOwnTheme(reloaded: true)
        XCTAssertEqual(sent, [brighter, brighter], "a page that reloaded hears it again")
        try FileManager.default.removeItem(at: themes.appendingPathComponent("Night.css"))
        await model.sendOwnTheme()
        XCTAssertEqual(sent, [brighter, brighter, ""], "a theme whose file is gone gives the built-in one back")
    }

    func testNoChosenThemeSendsNothingAndClearingOneSendsItEmpty() async throws {
        try await model.choose(root, remember: false)
        await model.stopWatching()
        XCTAssertEqual(sent, [])
        AppSettings(defaults: storage).ownTheme = "Night"
        await model.sendOwnTheme()
        AppSettings(defaults: storage).ownTheme = nil
        await model.sendOwnTheme()
        XCTAssertEqual(sent, [night, ""])
    }

    func testAnOlderReadThatFinishesLateDoesNotReplaceANewerOne() async throws {
        AppSettings(defaults: storage).ownTheme = "Night"
        try await model.choose(root, remember: false)
        await model.stopWatching()
        editor.sent = []
        let model = try XCTUnwrap(self.model)
        let reads = Reads()
        let gate = DispatchSemaphore(value: 0)
        model.readOwnTheme = { _, _ in
            guard reads.next() == 1 else { return "new" }
            gate.wait()
            return "old"
        }
        async let first: Void = model.sendOwnTheme()
        while reads.made < 1 { try await Task.sleep(for: .milliseconds(5)) }
        await model.sendOwnTheme()
        gate.signal()
        await first
        XCTAssertEqual(sent, ["new"], "the read that began first is dropped")
    }

    /// Counts calls from any thread, for a reader a test swaps in.
    private final class Reads: @unchecked Sendable {
        private let lock = NSLock()
        private var count = 0
        func next() -> Int {
            lock.lock()
            defer { lock.unlock() }
            count += 1
            return count
        }
        var made: Int {
            lock.lock()
            defer { lock.unlock() }
            return count
        }
    }
}
