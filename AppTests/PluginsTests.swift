import XCTest
@testable import Margin

/// M32.2: plugins listed from `.margin/plugins/`, read and never run, each off until the user turns
/// it on, with which are on kept in Application Support and never in the notes folder.
final class PluginsTests: XCTestCase {
    private var place: URL!
    private var notes: URL!

    override func setUpWithError() throws {
        place = FileManager.default.temporaryDirectory.appendingPathComponent("PluginsTests-\(UUID().uuidString)")
        notes = place.appendingPathComponent("Notes")
        try FileManager.default.createDirectory(at: notes, withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: place)
    }

    private let goodManifest = #"""
        {"name": "wordcount", "version": "1.2.0", "main": "main.js",
         "commands": [{"id": "count", "title": "Count Words"}],
         "slash": [{"id": "stamp", "title": "Word Stamp"}],
         "blocks": ["chart"]}
        """#

    @discardableResult
    private func plugin(_ name: String, manifest: String?, main: String? = "main.js", in root: URL? = nil) throws -> URL {
        let folder = (root ?? notes).appendingPathComponent(".margin/plugins/\(name)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        if let manifest { try Data(manifest.utf8).write(to: folder.appendingPathComponent("manifest.json")) }
        if let main { try Data("export {};\n".utf8).write(to: folder.appendingPathComponent(main)) }
        return folder
    }

    private func switches() -> PluginSwitches {
        PluginSwitches(file: place.appendingPathComponent("Support/plugins.json"))
    }

    func testAGoodManifestReadsToItsValues() throws {
        try plugin("wordcount", manifest: goodManifest)
        XCTAssertEqual(PluginFolder.list(in: notes), [
            PluginListing(
                name: "wordcount",
                manifest: PluginManifest(
                    name: "wordcount", version: "1.2.0", main: "main.js",
                    commands: [.init(id: "count", title: "Count Words")], slash: [.init(id: "stamp", title: "Word Stamp")], blocks: ["chart"]
                ),
                problem: nil
            ),
        ])
    }

    func testAManifestWithOnlyItsNameVersionAndMainAddsNothing() throws {
        try plugin("quiet", manifest: #"{"name": "quiet", "version": "0.1.0", "main": "main.js"}"#)
        XCTAssertEqual(PluginFolder.list(in: notes).first?.manifest?.commands, [])
        XCTAssertEqual(PluginFolder.list(in: notes).first?.problem, nil)
    }

    func testEachBadManifestSaysWhy() throws {
        let cases: [(String, String?, String?, String)] = [
            ("none", nil, "main.js", "It has no manifest.json."),
            ("broken", "{\"name\": ", "main.js", "Its manifest.json is not JSON Margin can read."),
            ("other", #"{"name": "else", "version": "1.0.0", "main": "main.js"}"#, "main.js", "Its manifest names it else, and its folder is other."),
            ("loose", #"{"name": "loose", "version": "1.0", "main": "main.js"}"#, "main.js", "Its version is 1.0, not three numbers such as 1.2.3."),
            ("gone", #"{"name": "gone", "version": "1.0.0", "main": "main.js"}"#, nil, "Its main file main.js is not there."),
            ("climb", #"{"name": "climb", "version": "1.0.0", "main": "../climb.js"}"#, "main.js", "Its main file ../climb.js is outside its folder."),
            ("rooted", #"{"name": "rooted", "version": "1.0.0", "main": "/etc/main.js"}"#, "main.js", "Its main file /etc/main.js is outside its folder."),
            ("styled", #"{"name": "styled", "version": "1.0.0", "main": "main.css"}"#, "main.css", "Its main file main.css is not a .js file."),
            ("caps", #"{"name": "caps", "version": "1.0.0", "main": "main.js", "commands": [{"id": "Count", "title": "Count"}]}"#, "main.js", "The id Count is not lower-case letters, digits and hyphens."),
            ("twice", #"{"name": "twice", "version": "1.0.0", "main": "main.js", "commands": [{"id": "go", "title": "Go"}], "slash": [{"id": "go", "title": "Go Again"}]}"#, "main.js", "The id go is used twice."),
            ("blank", #"{"name": "blank", "version": "1.0.0", "main": "main.js", "commands": [{"id": "go", "title": " "}]}"#, "main.js", "The command go has no title."),
            ("drawn", #"{"name": "drawn", "version": "1.0.0", "main": "main.js", "blocks": ["sql"]}"#, "main.js", "It claims sql blocks, which Margin draws itself."),
            ("odd", #"{"name": "odd", "version": "1.0.0", "main": "main.js", "blocks": ["two words"]}"#, "main.js", "The block language two words is not one word of lower-case letters, digits, + and -."),
        ]
        for (name, manifest, main, _) in cases { try plugin(name, manifest: manifest, main: main) }
        let found = Dictionary(uniqueKeysWithValues: PluginFolder.list(in: notes).map { ($0.name, $0.problem) })
        for (name, _, _, problem) in cases {
            XCTAssertEqual(found[name] ?? nil, problem, name)
        }
    }

    func testAMainFileThatLinksOutOfItsFolderIsRefused() throws {
        let folder = try plugin("linked", manifest: #"{"name": "linked", "version": "1.0.0", "main": "main.js"}"#, main: nil)
        let outside = place.appendingPathComponent("outside.js")
        try Data("export {};\n".utf8).write(to: outside)
        try FileManager.default.createSymbolicLink(at: folder.appendingPathComponent("main.js"), withDestinationURL: outside)
        XCTAssertEqual(PluginFolder.list(in: notes).first?.problem, "Its main file main.js is outside its folder.")
    }

    /// M32.F2: native serves no hidden part of a plugin's folder, so a main file in one could be turned on and never start.
    func testAMainFileThatIsHiddenOrInAHiddenFolderIsRefused() throws {
        let tucked = try plugin("tucked", manifest: #"{"name": "tucked", "version": "1.0.0", "main": ".lib/main.js"}"#, main: nil)
        try FileManager.default.createDirectory(at: tucked.appendingPathComponent(".lib"), withIntermediateDirectories: true)
        try Data("export {};\n".utf8).write(to: tucked.appendingPathComponent(".lib/main.js"))
        try plugin("dotted", manifest: #"{"name": "dotted", "version": "1.0.0", "main": ".main.js"}"#, main: ".main.js")
        let shown = try plugin("shown", manifest: #"{"name": "shown", "version": "1.0.0", "main": "lib/main.js"}"#, main: nil)
        try FileManager.default.createDirectory(at: shown.appendingPathComponent("lib"), withIntermediateDirectories: true)
        try Data("export {};\n".utf8).write(to: shown.appendingPathComponent("lib/main.js"))
        let found = Dictionary(uniqueKeysWithValues: PluginFolder.list(in: notes).map { ($0.name, $0.problem) })
        XCTAssertEqual(found["tucked"] ?? nil, "Its main file .lib/main.js is hidden or in a hidden folder, and Margin serves neither.")
        XCTAssertEqual(found["dotted"] ?? nil, "Its main file .main.js is hidden or in a hidden folder, and Margin serves neither.")
        XCTAssertEqual(found["shown"] ?? "missing", nil)
    }

    /// M32.F2: an event in the plugins folder sends the plugins again, so one whose manifest broke stops in the page.
    func testOnlyAnEventInThePluginsFolderSendsThePluginsAgain() {
        XCTAssertTrue(PluginFolder.touched(["/Notes/A.md", "/Notes/.margin/plugins/fmt/manifest.json"]))
        XCTAssertTrue(PluginFolder.touched(["/Notes/.margin/plugins"]))
        XCTAssertFalse(PluginFolder.touched(["/Notes/.margin/pluginsx/a.js", "/Notes/plugins/fmt/manifest.json", "/Notes/.margin/hooks.json"]))
    }

    func testTheFolderListsItsPluginsByNameAndSkipsFilesAndHiddenFolders() throws {
        try plugin("zeta", manifest: #"{"name": "zeta", "version": "1.0.0", "main": "main.js"}"#)
        try plugin("alpha", manifest: #"{"name": "alpha", "version": "1.0.0", "main": "main.js"}"#)
        try plugin(".hidden", manifest: #"{"name": ".hidden", "version": "1.0.0", "main": "main.js"}"#)
        try Data("notes\n".utf8).write(to: notes.appendingPathComponent(".margin/plugins/README.md"))
        XCTAssertEqual(PluginFolder.list(in: notes).map(\.name), ["alpha", "zeta"])
        XCTAssertEqual(PluginFolder.list(in: place.appendingPathComponent("Empty")), [])
    }

    func testWhichAreOnIsKeptOutsideTheNotesFolder() throws {
        try plugin("wordcount", manifest: goodManifest)
        let before = try FileManager.default.subpathsOfDirectory(atPath: notes.path).sorted()
        let store = switches()
        try store.set("wordcount", on: true, in: notes)
        XCTAssertEqual(store.on(in: notes), ["wordcount"])
        XCTAssertEqual(try FileManager.default.subpathsOfDirectory(atPath: notes.path).sorted(), before)
        let saved = try JSONSerialization.jsonObject(with: Data(contentsOf: place.appendingPathComponent("Support/plugins.json"))) as? [String: [String]]
        XCTAssertEqual(saved, [PluginSwitches.key(for: notes): ["wordcount"]])
        try store.set("wordcount", on: false, in: notes)
        XCTAssertEqual(switches().on(in: notes), [])
    }

    func testACopiedFolderListsEveryPluginOff() throws {
        try plugin("wordcount", manifest: goodManifest)
        try switches().set("wordcount", on: true, in: notes)
        let copy = place.appendingPathComponent("Copied Notes")
        try FileManager.default.copyItem(at: notes, to: copy)
        XCTAssertEqual(PluginFolder.list(in: copy).map(\.name), ["wordcount"])
        XCTAssertEqual(switches().on(in: copy), [])
        XCTAssertEqual(switches().on(in: notes), ["wordcount"])
    }

    func testAPluginWithAProblemCannotBeTurnedOn() throws {
        try plugin("loose", manifest: #"{"name": "loose", "version": "1.0", "main": "main.js"}"#)
        XCTAssertThrowsError(try switches().set("loose", on: true, in: notes)) { error in
            XCTAssertEqual((error as? PluginSwitches.Refusal)?.reason, "loose cannot be turned on. Its version is 1.0, not three numbers such as 1.2.3.")
        }
        XCTAssertThrowsError(try switches().set("missing", on: true, in: notes)) { error in
            XCTAssertEqual((error as? PluginSwitches.Refusal)?.reason, "There is no plugin named missing in this notes folder.")
        }
        XCTAssertEqual(switches().on(in: notes), [])
    }

    /// The file holds every notes folder's choices, so writing over a damaged one would lose the others.
    func testADamagedSwitchesFileIsLeftAsItIs() throws {
        try plugin("wordcount", manifest: goodManifest)
        let file = place.appendingPathComponent("Support/plugins.json")
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(#"{"Other 0a1b2c3d4e5f": ["#.utf8).write(to: file)
        XCTAssertThrowsError(try switches().set("wordcount", on: true, in: notes)) { error in
            XCTAssertEqual((error as? PluginSwitches.Refusal)?.reason, "Margin cannot read plugins.json in its Application Support folder, so it changed nothing.")
        }
        XCTAssertEqual(try String(contentsOf: file, encoding: .utf8), #"{"Other 0a1b2c3d4e5f": ["#)
        XCTAssertEqual(switches().on(in: notes), [])
    }

    func testAPluginWhoseManifestBreaksAfterItIsOnRunsNoMore() throws {
        let folder = try plugin("wordcount", manifest: goodManifest)
        try switches().set("wordcount", on: true, in: notes)
        try Data("{".utf8).write(to: folder.appendingPathComponent("manifest.json"))
        XCTAssertEqual(switches().on(in: notes), [])
    }

    /// make run, make shot, the UI tests and the unit test host each run isolated, as connections do (M8-P2-4).
    func testAnIsolatedRunKeepsItsSwitchesInAFileOfItsOwn() {
        XCTAssertEqual(PluginSwitches.forRun(isolated: false).file, PluginSwitches.standardFile)
        let isolated = PluginSwitches.forRun(isolated: true).file
        XCTAssertNotEqual(isolated, PluginSwitches.standardFile)
        XCTAssertTrue(isolated.path.hasPrefix(FileManager.default.temporaryDirectory.path), isolated.path)
    }

    /// M32.31: what native tells the page, which makes a frame for each plugin listed.
    func testThePageIsToldEachPluginThatIsOnWithWhatItAdds() throws {
        try plugin("wordcount", manifest: goodManifest)
        try plugin("quiet", manifest: #"{"name": "quiet", "version": "0.1.0", "main": "main.js"}"#)
        try plugin("loose", manifest: #"{"name": "loose", "version": "1.0", "main": "main.js"}"#)
        let store = switches()
        XCTAssertEqual(store.specs(in: notes), [])
        try store.set("wordcount", on: true, in: notes)
        XCTAssertEqual(store.specs(in: notes), [
            PluginSpec(name: "wordcount", commands: [.init(id: "count", title: "Count Words")], slash: [.init(id: "stamp", title: "Word Stamp")], blocks: ["chart"]),
        ])
        XCTAssertEqual(store.specs(in: nil), [])
    }

    func testEachListingSaysWhatItAdds() {
        let full = PluginListing(
            name: "wordcount",
            manifest: PluginManifest(name: "wordcount", version: "1.2.0", main: "main.js", commands: [.init(id: "count", title: "Count Words")], slash: [.init(id: "stamp", title: "Stamp"), .init(id: "date", title: "Date")], blocks: ["chart", "gantt"])
        )
        XCTAssertEqual(full.summary, "Version 1.2.0, with 1 command, 2 slash rows and blocks for chart and gantt.")
        XCTAssertEqual(PluginListing(name: "quiet", manifest: PluginManifest(name: "quiet", version: "0.1.0", main: "main.js")).summary, "Version 0.1.0.")
        XCTAssertEqual(PluginListing(name: "none", manifest: nil, problem: "It has no manifest.json.").summary, "It has no manifest.json.")
    }
}

/// The Plugins pane's model: it shows what the app hands it and hands each switch back.
@MainActor
final class PluginsPaneModelTests: XCTestCase {
    func testTheModelListsPluginsAndSendsEachSwitch() {
        let model = SettingsModel()
        var sent: [String] = []
        model.onSetPlugin = { name, on in sent.append("\(name) \(on)") }
        model.show(plugins: [PluginListing(name: "a", manifest: nil, problem: "It has no manifest.json.")], on: ["b"], problem: "Why")
        XCTAssertEqual(model.plugins.map(\.name), ["a"])
        XCTAssertEqual(model.pluginsOn, ["b"])
        XCTAssertEqual(model.pluginProblem, "Why")
        model.setPlugin("a", on: true)
        model.setPlugin("b", on: false)
        XCTAssertEqual(sent, ["a true", "b false"])
    }
}
