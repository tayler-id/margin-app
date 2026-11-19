import XCTest
@testable import Margin

/// A value a test changes while a closure the app holds reads it.
final class Held<Value: Sendable>: @unchecked Sendable {
    private let lock = NSLock()
    private var stored: Value
    init(_ value: Value) { stored = value }
    var value: Value {
        get { lock.withLock { stored } }
        set { lock.withLock { stored = newValue } }
    }
}

/// M41.F4: a read on the store or the main actor leaves a file iCloud keeps only in the cloud
/// unread, since the read would wait on its download. Only iCloud makes such a file, so each test
/// names the files that stand for one. Those files are really here, so a reader that reads one
/// anyway gives its text back and fails the test.
final class DatalessTests: XCTestCase {
    private var root: URL!
    private let asked = LockedList<URL>()

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("DatalessTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func write(_ path: String, _ text: String) throws {
        let url = root.appendingPathComponent(path)
        try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(text.utf8).write(to: url)
    }

    /// iCloud holding `paths`, and noting each download asked for.
    private func cloud(_ paths: String...) -> ICloudFile {
        let held = Set(paths.map { root.appendingPathComponent($0).standardizedFileURL.path })
        let asked = asked
        return ICloudFile(isDataless: { held.contains($0.standardizedFileURL.path) }, startDownload: { asked.append($0) })
    }

    private func store(_ icloud: ICloudFile) -> NoteStore {
        NoteStore(root: root, startDownload: icloud.startDownload, isDataless: icloud.isDataless)
    }

    /// The downloads asked for, by path from the notes folder.
    private var downloads: [String] {
        asked.items.map { String($0.standardizedFileURL.path.dropFirst(root.path.count + 1)) }
    }

    func testADatalessNoteIsNotReadItsDownloadStartsAndItTakesNoWrite() async throws {
        try write("Plan.md", "plan\n")
        let store = store(cloud("Plan.md"))
        let plan = NoteID(relativePath: "Plan.md")
        do {
            _ = try await store.read(plan)
            XCTFail("a dataless note has no text here to read")
        } catch let error as NotDownloaded {
            XCTAssertEqual(error, NotDownloaded(id: plan))
        }
        XCTAssertEqual(downloads, ["Plan.md"])
        let here = await store.isHere(plan)
        XCTAssertFalse(here)
        let outcome = try await store.write(plan, text: "typed\n", version: 1)
        XCTAssertEqual(outcome, .readOnly)
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Plan.md"), encoding: .utf8), "plan\n")
    }

    func testANoteOnThisMacIsHereAndReadsWithNoDownload() async throws {
        try write("Plan.md", "plan\n")
        let store = store(cloud())
        let plan = NoteID(relativePath: "Plan.md")
        let text = try await store.read(plan).text
        let here = await store.isHere(plan)
        let missing = await store.isHere(NoteID(relativePath: "Gone.md"))
        XCTAssertEqual(text, "plan\n")
        XCTAssertTrue(here)
        XCTAssertFalse(missing, "a note whose file is not there is not here")
        XCTAssertEqual(downloads, [])
    }

    /// A row shows no snippet for a dataless note, and a list of rows asks for no downloads.
    func testARowSnippetPassesADatalessNoteOver() async throws {
        try write("Plan.md", "# Plan\n\nfly to Lisbon\n")
        try write("Trip.md", "# Trip\n\npack the bags\n")
        let store = store(cloud("Plan.md"))
        let plan = await store.snippet(NoteID(relativePath: "Plan.md"), query: "")
        let trip = await store.snippet(NoteID(relativePath: "Trip.md"), query: "")
        XCTAssertNil(plan)
        XCTAssertEqual(trip?.text, "pack the bags")
        XCTAssertEqual(downloads, [])
    }

    /// iCloud evicting a note changes the file, which the folder watcher reports. The note stays
    /// listed and keeps its text in the index, and no download starts, or Margin would undo the eviction.
    func testAFolderChangeListsADatalessNoteWithoutReadingIt() async throws {
        try write("Plan.md", "plan\n")
        try write("Trip.md", "trip\n")
        let changes = await store(cloud("Plan.md")).changes(at: [root.appendingPathComponent("Plan.md").path, root.appendingPathComponent("Trip.md").path])
        XCTAssertEqual(changes.updated.map { "\($0.meta.id.relativePath) [\($0.text)]" }, ["Trip.md [trip\n]"])
        XCTAssertEqual(changes.waiting.map { "\($0.id.relativePath) \($0.isPlaceholder)" }, ["Plan.md false"])
        XCTAssertEqual(changes.gone, [])
        XCTAssertEqual(downloads, [])
    }

    func testANearerEditorConfigStillInICloudIsPassedOverAndDownloads() throws {
        try write(".editorconfig", "root = true\n[*]\nindent_size = 4\n")
        try write("Work/.editorconfig", "[*]\nindent_size = 2\n")
        let found = EditorConfigLookup.find(from: root.appendingPathComponent("Work"), icloud: cloud("Work/.editorconfig"))
        XCTAssertEqual(found, [FoundEditorConfig(text: "root = true\n[*]\nindent_size = 4\n", folder: "Work")])
        XCTAssertEqual(downloads, ["Work/.editorconfig"])
    }

    /// A farther config would check the note by the wrong rules, so the nearest one says it is coming.
    func testAValeConfigStillInICloudSaysSoAndDownloads() throws {
        try write("_vale.ini", "MinAlertLevel = error\n")
        try write("Work/.vale.ini", "StylesPath = styles\n")
        let found = ValeLookup.find(note: root.appendingPathComponent("Work/Plan.md"), icloud: cloud("Work/.vale.ini"))
        XCTAssertEqual(found, ValeFiles(problem: ".vale.ini is still downloading from iCloud."))
        XCTAssertEqual(downloads, ["Work/.vale.ini"])
    }

    func testAValeRuleStillInICloudIsPassedOverAndDownloads() throws {
        try write(".vale.ini", "StylesPath = styles\n")
        try write("styles/House/Avoid.yml", "extends: existence\n")
        try write("styles/House/Spelling.yml", "extends: spelling\n")
        let found = ValeLookup.find(note: root.appendingPathComponent("Plan.md"), icloud: cloud("styles/House/Avoid.yml"))
        XCTAssertEqual(found.files, [ValeFile(path: "House/Spelling.yml", text: "extends: spelling\n")])
        XCTAssertEqual(downloads, ["styles/House/Avoid.yml"])
    }

    func testAnAgentFileStillInICloudIsPassedOverAndDownloads() throws {
        try write("AGENTS.md", "Use British spelling.\n")
        try write("CLAUDE.md", "Keep it short.\n")
        let list = AgentFiles.find(root: root, icloud: cloud("AGENTS.md"))
        XCTAssertEqual(list, AgentFileList(files: [AgentFile(path: "CLAUDE.md", text: "Keep it short.\n")], tooBig: []))
        XCTAssertEqual(downloads, ["AGENTS.md"])
    }

    func testAProjectFileStillInICloudSaysSoAndDownloads() throws {
        try write("schema.json", "{}\n")
        let file = ProjectFiles.read("schema.json", root: root, note: NoteID(relativePath: "Plan.md"), icloud: cloud("schema.json"))
        XCTAssertEqual(file, ProjectFile(problem: "schema.json is still downloading from iCloud."))
        XCTAssertEqual(downloads, ["schema.json"])
    }

    /// M41.F5: the palette's macros are read on the main actor.
    func testAMacroStillInICloudIsLeftOutAndDownloads() throws {
        try write(".margin/macros/Tidy.json", #"{"commands": ["editor.taskItem"]}"#)
        try write(".margin/macros/Bold.json", #"{"commands": ["editor.bold"]}"#)
        let list = MacroFolder.list(in: root, icloud: cloud(".margin/macros/Tidy.json"))
        XCTAssertEqual(list.map(\.name), ["Bold"])
        XCTAssertEqual(downloads, [".margin/macros/Tidy.json"])
    }

    /// M41.F5: Settings and plugin loading read each manifest on the main actor. A plugin with a problem does not load.
    func testAPluginWhoseManifestIsStillInICloudSaysSoAndDownloads() throws {
        try write(".margin/plugins/clock/manifest.json", #"{"name": "clock", "version": "1.0.0", "main": "main.js"}"#)
        let listing = PluginFolder.read(root.appendingPathComponent(".margin/plugins/clock", isDirectory: true), icloud: cloud(".margin/plugins/clock/manifest.json"))
        XCTAssertEqual(listing, PluginListing(name: "clock", problem: "Its manifest.json is still downloading from iCloud."))
        XCTAssertEqual(downloads, [".margin/plugins/clock/manifest.json"])
    }

    /// Settings lists plugins, and the scheme handler serves a plugin's page, through the same manifest read.
    func testAManifestStillInICloudKeepsThePluginFromListingAndServing() throws {
        try write(".margin/plugins/clock/manifest.json", #"{"name": "clock", "version": "1.0.0", "main": "main.js"}"#)
        try write(".margin/plugins/clock/main.js", "tick()\n")
        let icloud = cloud(".margin/plugins/clock/manifest.json")
        let listed = PluginFolder.list(in: root, icloud: icloud)
        let page = PluginResource.answer(try XCTUnwrap(URL(string: "margin-plugin://clock/")), in: root, on: ["clock"], icloud: icloud)
        XCTAssertEqual(listed, [PluginListing(name: "clock", problem: "Its manifest.json is still downloading from iCloud.")])
        XCTAssertEqual(page, .refused)
    }

    /// M41.F5: the plugin scheme handler serves a plugin's scripts on the main actor.
    func testAPluginScriptStillInICloudIsRefusedAndDownloads() throws {
        try write(".margin/plugins/clock/manifest.json", #"{"name": "clock", "version": "1.0.0", "main": "main.js"}"#)
        try write(".margin/plugins/clock/main.js", "tick()\n")
        try write(".margin/plugins/clock/util.js", "tock()\n")
        let icloud = cloud(".margin/plugins/clock/main.js")
        let held = PluginResource.answer(try XCTUnwrap(URL(string: "margin-plugin://clock/main.js")), in: root, on: ["clock"], icloud: icloud)
        let here = PluginResource.answer(try XCTUnwrap(URL(string: "margin-plugin://clock/util.js")), in: root, on: ["clock"], icloud: icloud)
        XCTAssertEqual(held, .refused)
        XCTAssertEqual(here, .file(root.appendingPathComponent(".margin/plugins/clock/util.js")))
        XCTAssertEqual(downloads, [".margin/plugins/clock/main.js"])
    }

    /// The real check reads the file's flags with lstat, which starts no download.
    func testTheSystemCheckFindsAFileWrittenHereIsHere() throws {
        try write("Plan.md", "plan\n")
        XCTAssertTrue(ICloudFile.system.isHere(root.appendingPathComponent("Plan.md")))
    }
}
