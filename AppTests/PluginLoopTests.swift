import WebKit
import XCTest
@testable import Margin

/// M32.F3 in the real editor page, in a web view never put in a window: a plugin whose command
/// loops forever leaves the page answering, since the plugin runs on a thread of its own, and the
/// page starts it again once it has not answered within 2 seconds, so its other command works.
@MainActor
final class PluginLoopTests: XCTestCase {
    private var root: URL!

    override func tearDown() async throws {
        for url in [root, root?.appendingPathExtension("snapshots")] {
            if let url { try? FileManager.default.removeItem(at: url) }
        }
    }

    func testAPluginThatLoopsForeverLeavesThePageAnsweringAndIsStartedAgain() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("PluginLoopTests-\(UUID().uuidString)")
        let spin = root.appendingPathComponent(".margin/plugins/spin")
        try FileManager.default.createDirectory(at: spin, withIntermediateDirectories: true)
        try Data(#"{"name": "spin", "version": "1.0.0", "main": "main.js", "commands": [{"id": "ok", "title": "OK"}, {"id": "spin", "title": "Spin"}]}"#.utf8).write(to: spin.appendingPathComponent("manifest.json"))
        try Data(#"margin.command("ok", (text) => text.toUpperCase()); margin.command("spin", () => { for (;;) {} });"#.utf8).write(to: spin.appendingPathComponent("main.js"))
        try Data("quiet\n".utf8).write(to: root.appendingPathComponent("Quiet.md"))
        try await Task.sleep(for: .milliseconds(20))
        try Data("words\n".utf8).write(to: root.appendingPathComponent("Note.md"))

        let host = EditorHost(webRoot: try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web")))
        host.notesRoot = root
        host.pluginsOn = { ["spin"] }
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PluginLoopTests-\(UUID().uuidString)"))
        let model = AppModel(editor: host, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        host.onSave = { save in await model.save(save) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        _ = try await host.send(.setPlugins(PluginsMessage(plugins: [PluginSpec(name: "spin", commands: [.init(id: "ok", title: "OK"), .init(id: "spin", title: "Spin")], slash: [], blocks: [])])))
        let read = { (name: String) in (try? String(contentsOf: self.root.appendingPathComponent(name), encoding: .utf8)) ?? "" }
        for _ in 0..<50 where read("Note.md") != "WORDS\n" {
            _ = try? await host.send(.runCommand(RunCommand(name: "plugin.spin.ok")))
            try await Task.sleep(for: .milliseconds(200))
        }
        XCTAssertEqual(read("Note.md"), "WORDS\n", "the plugin never started")

        Task { @MainActor in _ = try? await host.send(.runCommand(RunCommand(name: "plugin.spin.spin"))) }
        try await Task.sleep(for: .milliseconds(300))
        let asked = Date()
        var answered = false
        Task { @MainActor in
            _ = try? await host.send(.flush)
            answered = true
        }
        for _ in 0..<20 where !answered { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertTrue(answered, "the page gave no answer to a flush within 1 second of the plugin's loop")
        guard answered else { return }
        XCTAssertLessThan(Date().timeIntervalSince(asked), 1)

        // Past the 2 second limit the page starts the plugin again, and its other command answers.
        await model.open(NoteID(relativePath: "Quiet.md"))
        for _ in 0..<40 where read("Quiet.md") != "QUIET\n" {
            _ = try? await host.send(.runCommand(RunCommand(name: "plugin.spin.ok")))
            try await Task.sleep(for: .milliseconds(250))
        }
        XCTAssertEqual(read("Quiet.md"), "QUIET\n")
    }
}
