import WebKit
import XCTest
@testable import Margin

/// M32.4 end to end, in the real editor page in a web view never put in a window: a plugin's
/// command runs through the page, the plugin's sandboxed frame and the shim, and the note's file
/// holds its answer once the page saves.
@MainActor
final class PluginRunTests: XCTestCase {
    private var root: URL!
    private var host: EditorHost!
    private var model: AppModel!

    override func tearDown() async throws {
        for url in [root, root?.appendingPathExtension("snapshots")] {
            if let url { try? FileManager.default.removeItem(at: url) }
        }
    }

    func testAPluginsCommandChangesTheNoteThroughTheRealPageAndShim() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PluginRunTests-\(UUID().uuidString)")
        let probe = root.appendingPathComponent(".margin/plugins/probe")
        try FileManager.default.createDirectory(at: probe, withIntermediateDirectories: true)
        let note = root.appendingPathComponent("Quiet.md")
        try Data("quiet words\n".utf8).write(to: note)
        try Data(#"{"name": "probe", "version": "1.0.0", "main": "main.js", "commands": [{"id": "shout", "title": "Shout"}]}"#.utf8).write(to: probe.appendingPathComponent("manifest.json"))
        try Data(#"margin.command("shout", (text) => text.toUpperCase());"#.utf8).write(to: probe.appendingPathComponent("main.js"))

        host = EditorHost(webRoot: try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web")))
        host.notesRoot = root
        host.pluginsOn = { ["probe"] }
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PluginRunTests-\(UUID().uuidString)"))
        model = AppModel(editor: host, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        host.onSave = { [model] save in await model?.save(save) ?? SaveResult(outcome: .failed) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        _ = try await host.send(.setPlugins(PluginsMessage(plugins: [PluginSpec(name: "probe", commands: [.init(id: "shout", title: "Shout")], slash: [], blocks: [])])))

        // Until the frame says it is ready, a run says the plugin has not started and changes nothing.
        let read = { (try? String(contentsOf: note, encoding: .utf8)) ?? "" }
        for _ in 0..<50 where read() != "QUIET WORDS\n" {
            _ = try? await host.send(.runCommand(RunCommand(name: "plugin.probe.shout")))
            try await Task.sleep(for: .milliseconds(200))
        }
        XCTAssertEqual(read(), "QUIET WORDS\n")
    }
}
