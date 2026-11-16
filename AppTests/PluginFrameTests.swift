import WebKit
import XCTest
@testable import Margin

/// M32.3 in the real host's web view, never put in a window: a plugin frame served from
/// margin-plugin://probe/ reports what it could reach, and the page passes the report to native in
/// its ready message. The page makes the frame with no sandbox attribute, so the sandbox here is
/// native's own policy header. The addresses tried end in .invalid, which never resolves, so
/// nothing leaves the Mac even if a refusal failed.
@MainActor
final class PluginFrameTests: XCTestCase {
    func testAPluginFrameReachesNoNetworkNoImageNoPageNoStorageAndNoNative() async throws {
        let place = FileManager.default.temporaryDirectory.appendingPathComponent("PluginFrameTests-\(UUID().uuidString)")
        let web = place.appendingPathComponent("Web")
        let probe = place.appendingPathComponent("Notes/.margin/plugins/probe")
        try FileManager.default.createDirectory(at: web, withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: probe, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: place) }
        let files: [(URL, String)] = [
            (web.appendingPathComponent("index.html"), #"<!doctype html><meta charset="utf-8"><script src="page.js"></script>"#),
            (web.appendingPathComponent("page.js"), #"""
                addEventListener("message", (event) => window.webkit.messageHandlers.margin.postMessage({ type: "ready", bundleHash: "from-the-page|" + event.data }));
                const frame = document.createElement("iframe");
                frame.src = "margin-plugin://probe/";
                document.documentElement.append(frame);
                """#),
            (web.appendingPathComponent("plugin-api.js"), "\n"),
            (probe.appendingPathComponent("manifest.json"), #"{"name": "probe", "version": "1.0.0", "main": "main.js"}"#),
            (probe.appendingPathComponent("main.js"), #"""
                const refused = new Set();
                document.addEventListener("securitypolicyviolation", (event) => refused.add(event.effectiveDirective));
                fetch("https://margin.invalid/").catch(() => {});
                new Image().src = "https://margin.invalid/x.png";
                let page = "parent refused";
                try { void parent.document.title; page = "parent reached"; } catch {}
                let storage = "storage refused";
                try { void localStorage.length; storage = "storage reached"; } catch {}
                const native = window.webkit
                  ? window.webkit.messageHandlers.margin.postMessage({ type: "ready", bundleHash: "from-a-plugin" }).then(() => "webkit reached", () => "webkit dropped")
                  : Promise.resolve("no webkit");
                setTimeout(async () => parent.postMessage([[...refused].sort().join(" "), page, storage, await native].join("|"), "*"), 500);
                """#),
        ]
        for (url, text) in files { try Data(text.utf8).write(to: url) }
        let host = EditorHost(webRoot: web)
        host.notesRoot = place.appendingPathComponent("Notes")
        host.pluginsOn = { ["probe"] }
        for _ in 0..<100 where host.loadedBundleHash == nil {
            try await Task.sleep(for: .milliseconds(100))
        }
        XCTAssertEqual(host.loadedBundleHash, "from-the-page|connect-src img-src|parent refused|storage refused|webkit dropped")
    }
}
