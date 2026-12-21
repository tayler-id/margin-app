import WebKit
import XCTest
@testable import Margin

/// M32.3 and M32.F3 in the real host's web view, never put in a window: a plugin served from
/// margin-plugin://probe/ runs in the worker its frame starts through the real shim, reports what it
/// could reach, and the page passes the report to native in its ready message. The page makes the
/// frame with no sandbox attribute, so the sandbox here is native's own policy header, which the
/// worker keeps. A fetch of the plugin's own file is one native would serve, so only the policy
/// refuses it. WebKit fires no policy violation in a worker, so the report holds what each try gave.
@MainActor
final class PluginFrameTests: XCTestCase {
    func testAPluginReachesNoNetworkNoPageNoStorageAndNoNative() async throws {
        let place = FileManager.default.temporaryDirectory.appendingPathComponent("PluginFrameTests-\(UUID().uuidString)")
        let web = place.appendingPathComponent("Web")
        let probe = place.appendingPathComponent("Notes/.margin/plugins/probe")
        try FileManager.default.createDirectory(at: web, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: probe, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: place) }
        let files: [(URL, String)] = [
            (web.appendingPathComponent("index.html"), #"<!doctype html><meta charset="utf-8"><script src="page.js"></script>"#),
            (web.appendingPathComponent("page.js"), #"""
                addEventListener("message", (event) => {
                  if (typeof event.data === "string") window.webkit.messageHandlers.margin.postMessage({ type: "ready", bundleHash: "from-the-page|" + event.data });
                });
                const frame = document.createElement("iframe");
                frame.src = "margin-plugin://probe/";
                document.documentElement.append(frame);
                """#),
            (probe.appendingPathComponent("manifest.json"), #"{"name": "probe", "version": "1.0.0", "main": "main.js"}"#),
            (probe.appendingPathComponent("main.js"), #"""
                const own = fetch("margin-plugin://probe/main.js").then(() => "own file reached", () => "own file refused");
                const page = typeof document === "undefined" && typeof parent === "undefined" ? "no page" : "page reached";
                const storage = new Promise((resolve) => {
                  try {
                    const opening = indexedDB.open("probe");
                    opening.onsuccess = () => resolve("storage reached");
                    opening.onerror = () => resolve("storage refused");
                  } catch {
                    resolve("storage refused");
                  }
                });
                const native = typeof webkit === "undefined" ? "no webkit" : "webkit reached";
                setTimeout(async () => postMessage([await own, page, await storage, native].join("|")), 500);
                """#),
        ]
        for (url, text) in files { try Data(text.utf8).write(to: url) }
        try FileManager.default.copyItem(at: try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web/plugin-api.js")), to: web.appendingPathComponent("plugin-api.js"))
        let host = EditorHost(webRoot: web)
        host.notesRoot = place.appendingPathComponent("Notes")
        host.pluginsOn = { ["probe"] }
        for _ in 0..<100 where host.loadedBundleHash == nil {
            try await Task.sleep(for: .milliseconds(100))
        }
        XCTAssertEqual(host.loadedBundleHash, "from-the-page|own file refused|no page|storage refused|no webkit")
    }
}
