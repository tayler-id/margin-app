import XCTest
@testable import Margin

/// M32.3: native serves a plugin's frame from margin-plugin://<name>/ only while the plugin is on,
/// under a policy that sandboxes the frame whatever the page asks for.
final class PluginSchemeTests: XCTestCase {
    private var place: URL!
    private var notes: URL!

    override func setUpWithError() throws {
        place = FileManager.default.temporaryDirectory.appendingPathComponent("PluginSchemeTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        notes = place.appendingPathComponent("Notes")
        let probe = notes.appendingPathComponent(".margin/plugins/probe")
        try FileManager.default.createDirectory(at: probe.appendingPathComponent("src"), withIntermediateDirectories: true)
        try Data(#"{"name": "probe", "version": "1.0.0", "main": "src/main.js"}"#.utf8).write(to: probe.appendingPathComponent("manifest.json"))
        for name in ["src/main.js", "src/util.js", ".secret.js", "notes.txt"] {
            try Data("export {};\n".utf8).write(to: probe.appendingPathComponent(name))
        }
        try Data("export {};\n".utf8).write(to: place.appendingPathComponent("outside.js"))
        try FileManager.default.createSymbolicLink(at: probe.appendingPathComponent("src/out.js"), withDestinationURL: place.appendingPathComponent("outside.js"))
        let off = notes.appendingPathComponent(".margin/plugins/off")
        try FileManager.default.createDirectory(at: off, withIntermediateDirectories: true)
        try Data(#"{"name": "off", "version": "1.0.0", "main": "main.js"}"#.utf8).write(to: off.appendingPathComponent("manifest.json"))
        try Data("export {};\n".utf8).write(to: off.appendingPathComponent("main.js"))
        let broken = notes.appendingPathComponent(".margin/plugins/broken")
        try FileManager.default.createDirectory(at: broken, withIntermediateDirectories: true)
        try Data(#"{"name": "broken", "version": "1.0", "main": "main.js"}"#.utf8).write(to: broken.appendingPathComponent("manifest.json"))
        try Data("export {};\n".utf8).write(to: broken.appendingPathComponent("main.js"))
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: place)
    }

    private func answer(_ string: String) throws -> PluginResource.Answer {
        PluginResource.answer(try XCTUnwrap(URL(string: string)), in: notes, on: ["probe", "broken"])
    }

    func testAPluginThatIsOnIsServedItsPageItsShimAndItsScripts() throws {
        let probe = notes.appendingPathComponent(".margin/plugins/probe")
        XCTAssertEqual(try answer("margin-plugin://probe/"), .page(name: "probe", main: "src/main.js"))
        XCTAssertEqual(try answer("margin-plugin://probe/.margin/api.js"), .api)
        XCTAssertEqual(try answer("margin-plugin://probe/src/main.js"), .file(probe.appendingPathComponent("src/main.js")))
        XCTAssertEqual(try answer("margin-plugin://probe/src/util.js"), .file(probe.appendingPathComponent("src/util.js")))
    }

    func testEverythingElseIsRefused() throws {
        for (string, why) in [
            ("margin-plugin://off/", "a plugin that is off"),
            ("margin-plugin://off/main.js", "a plugin that is off"),
            ("margin-plugin://missing/", "no such plugin"),
            ("margin-plugin://broken/", "a plugin on whose manifest broke"),
            ("margin-plugin://broken/main.js", "a plugin on whose manifest broke"),
            ("margin-plugin://probe/.secret.js", "a hidden file"),
            ("margin-plugin://probe/src/../../off/main.js", "a climb out"),
            ("margin-plugin://probe/src/out.js", "a link out of the folder"),
            ("margin-plugin://probe/notes.txt", "not a script"),
            ("margin-plugin://probe/src", "a folder"),
            ("margin-plugin://probe/manifest.json", "the manifest"),
            ("margin-app://probe/src/main.js", "another scheme"),
        ] {
            XCTAssertEqual(try answer(string), .refused, why)
        }
    }

    /// M32.F3: the frame's page loads the shim alone, which starts the main file it names in a worker.
    func testTheFramesPageLoadsTheShimAndNamesTheMainFile() {
        XCTAssertEqual(
            PluginResource.page(name: "probe", main: "src/main file.js"),
            #"<!doctype html><meta charset="utf-8"><script src="margin-plugin://probe/.margin/api.js" data-main="margin-plugin://probe/src/main%20file.js"></script>"# + "\n"
        )
    }

    func testEveryAnswerCarriesTheSandboxAndThePolicy() {
        XCTAssertEqual(PluginResource.policy(for: "probe"), "sandbox allow-scripts; default-src 'none'; script-src margin-plugin://probe; worker-src blob:")
    }

    func testAChildFrameMayLoadAPluginsPageAndNothingElse() throws {
        let page = try XCTUnwrap(URL(string: "margin-app://app/index.html"))
        let decide = { (string: String, mainFrame: Bool) in NavigationDecision.decide(URL(string: string), isMainFrame: mainFrame, page: page, plugins: ["probe"]) }
        XCTAssertEqual(decide("margin-plugin://probe/", false), .allow, "the page of a plugin that is on")
        XCTAssertEqual(decide("margin-plugin://off/", false), .cancel, "a plugin that is off")
        XCTAssertEqual(decide("margin-plugin://probe/src/main.js", false), .cancel, "a script as a frame")
        XCTAssertEqual(decide("margin-app://app/index.html", false), .cancel, "the editor page in a frame")
        XCTAssertEqual(decide("https://commonmark.org/", false), .cancel, "the web in a frame")
        XCTAssertEqual(decide("margin-plugin://probe/", true), .cancel, "a plugin as the page itself")
    }

    func testAPluginsNameMustServeAsTheFramesAddress() throws {
        let folder = notes.appendingPathComponent(".margin/plugins/WordCount")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        try Data(#"{"name": "WordCount", "version": "1.0.0", "main": "main.js"}"#.utf8).write(to: folder.appendingPathComponent("manifest.json"))
        try Data("export {};\n".utf8).write(to: folder.appendingPathComponent("main.js"))
        XCTAssertEqual(PluginFolder.read(folder).problem, "Its name WordCount is not lower-case letters, digits and hyphens, which a frame's address needs.")
    }
}
