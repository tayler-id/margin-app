import WebKit
import XCTest
@testable import Margin

/// M32.F1 end to end, in the real editor page in a web view never put in a window, with a real
/// plugin in its sandboxed frame. A plugin's command answers later, so a macro that holds one is
/// refused as an open hook, and opening a note leaves its file as it was. A plugin's command as
/// the save hook puts its answer into the save the edit made.
@MainActor
final class PluginHookTests: XCTestCase {
    private var root: URL!
    private var host: EditorHost!
    private var model: AppModel!
    private var saved: [String] = []

    override func tearDown() async throws {
        for url in [root, root?.appendingPathExtension("snapshots")] {
            if let url { try? FileManager.default.removeItem(at: url) }
        }
    }

    /// A notes folder with the probe plugin, whose Shout command upper-cases what it hears, and the
    /// files given. Warm.md is written last, so it is the note the folder opens with.
    private func start(_ files: [String: String]) async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PluginHookTests-\(UUID().uuidString)")
        let probe = root.appendingPathComponent(".margin/plugins/probe")
        try FileManager.default.createDirectory(at: probe, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin/macros"), withIntermediateDirectories: true)
        try Data(#"{"name": "probe", "version": "1.0.0", "main": "main.js", "commands": [{"id": "shout", "title": "Shout"}]}"#.utf8).write(to: probe.appendingPathComponent("manifest.json"))
        try Data(#"margin.command("shout", (text) => text.toUpperCase());"#.utf8).write(to: probe.appendingPathComponent("main.js"))
        for (path, text) in files { try Data(text.utf8).write(to: root.appendingPathComponent(path)) }
        try await Task.sleep(for: .milliseconds(20))
        try Data("warm\n".utf8).write(to: root.appendingPathComponent("Warm.md"))

        host = EditorHost(webRoot: try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web")))
        host.notesRoot = root
        host.pluginsOn = { ["probe"] }
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PluginHookTests-\(UUID().uuidString)"))
        model = AppModel(editor: host, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        // A save counts once native has written it.
        host.onSave = { [weak self, model] save in
            let result = await model?.save(save) ?? SaveResult(outcome: .failed)
            self?.saved.append(save.text)
            return result
        }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.sendMacros()
        _ = try await host.send(.setPlugins(PluginsMessage(plugins: [PluginSpec(name: "probe", commands: [.init(id: "shout", title: "Shout")], slash: [], blocks: [])])))
        // The frame answers once it is ready, which Warm.md shows by turning upper case.
        for _ in 0..<50 where read("Warm.md") != "WARM\n" {
            _ = try? await host.send(.runCommand(RunCommand(name: "plugin.probe.shout")))
            try await Task.sleep(for: .milliseconds(200))
        }
        XCTAssertEqual(read("Warm.md"), "WARM\n", "the probe plugin never started")
    }

    private func read(_ path: String) -> String {
        (try? String(contentsOf: root.appendingPathComponent(path), encoding: .utf8)) ?? ""
    }

    func testAMacroThatHoldsAPluginsCommandIsRefusedAsTheOpenHookSoOpeningLeavesTheFile() async throws {
        try await start([
            ".margin/macros/Tidy.json": #"{"commands": ["plugin.probe.shout"]}"#,
            ".margin/hooks.json": #"{"open": "macro.run.Tidy"}"#,
            "Quiet.md": "quiet words\n",
        ])
        await model.open(NoteID(relativePath: "Quiet.md"))
        try await Task.sleep(for: .seconds(2))
        XCTAssertEqual(read("Quiet.md"), "quiet words\n")
    }

    func testAPluginsCommandAsTheSaveHookPutsItsAnswerIntoTheSaveTheEditMade() async throws {
        try await start([
            ".margin/hooks.json": #"{"save": "plugin.probe.shout"}"#,
            "Quiet.md": "quiet words\n",
        ])
        await model.open(NoteID(relativePath: "Quiet.md"))
        saved.removeAll()
        _ = try await host.send(.runCommand(RunCommand(name: "editor.taskItem")))
        for _ in 0..<50 where saved.isEmpty { try await Task.sleep(for: .milliseconds(100)) }
        XCTAssertEqual(saved.first, "- [ ] QUIET WORDS\n")
        XCTAssertEqual(read("Quiet.md"), "- [ ] QUIET WORDS\n")
    }
}
