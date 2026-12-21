import WebKit
import XCTest
@testable import Margin

/// M32.1: WebKit adds the bridge's handler "to all frames, available in the given WKContentWorld",
/// as WKUserContentController.h says, so native takes a message from the editor page's main frame alone.
@MainActor
final class MessageSenderTests: XCTestCase {
    func testOnlyTheEditorPagesMainFrameIsHeard() {
        XCTAssertTrue(MessageSender.accepts(isMainFrame: true, scheme: "margin-app", host: "app"))
        XCTAssertFalse(MessageSender.accepts(isMainFrame: false, scheme: "margin-app", host: "app"))
        XCTAssertFalse(MessageSender.accepts(isMainFrame: true, scheme: "margin-plugin", host: "app"))
        XCTAssertFalse(MessageSender.accepts(isMainFrame: true, scheme: "margin-app", host: "plugin"))
        XCTAssertFalse(MessageSender.accepts(isMainFrame: true, scheme: "", host: ""))
    }

    /// In the real host's web view, never put in a window, a child frame posts ready first, and the
    /// page posts its own once the frame says it has. Only the page's may count. The host's
    /// navigation policy cancels a child frame's load, so the frame has no src, and the page puts
    /// the frame's script into the frame's empty document, where it runs as the frame.
    func testAChildFramesMessageNeverReachesNative() async throws {
        let web = FileManager.default.temporaryDirectory.appendingPathComponent("MessageSenderTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: web, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: web) }
        let files = [
            "index.html": #"<!doctype html><meta charset="utf-8"><iframe></iframe><script src="page.js"></script>"#,
            "page.js": #"""
                addEventListener("message", (event) => { if (event.data === "frame posted") window.webkit.messageHandlers.margin.postMessage({ type: "ready", bundleHash: "from-the-page" }); });
                const inner = document.querySelector("iframe").contentDocument;
                const script = inner.createElement("script");
                script.src = "margin-app://app/frame.js";
                inner.head.appendChild(script);
                """#,
            "frame.js": #"window.webkit.messageHandlers.margin.postMessage({ type: "ready", bundleHash: "from-a-frame" }).catch(() => {}).finally(() => parent.postMessage("frame posted", "*"));"#,
        ]
        for (name, text) in files { try Data(text.utf8).write(to: web.appendingPathComponent(name)) }
        let host = EditorHost(webRoot: web)
        for _ in 0..<100 where host.loadedBundleHash == nil {
            try await Task.sleep(for: .milliseconds(100))
        }
        XCTAssertEqual(host.loadedBundleHash, "from-the-page")
    }
}
