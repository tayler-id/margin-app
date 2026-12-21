import WebKit
import XCTest
@testable import Margin

/// M38.F1: an HTML block's script that never yields stops the page answering. The watchdog notices,
/// the host ends the page's process and loads the page again, and the page answers once more.
@MainActor
final class PageWatchdogTests: XCTestCase {
    func testAPageThatStopsAnsweringIsEndedAndLoadedAgain() async throws {
        let web = FileManager.default.temporaryDirectory.appendingPathComponent("PageWatchdogTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: web, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: web) }
        try Data(#"<!doctype html><meta charset="utf-8"><script src="page.js"></script>"#.utf8).write(to: web.appendingPathComponent("index.html"))
        try Data(#"window.webkit.messageHandlers.margin.postMessage({ type: "ready", bundleHash: "watchdog" });"#.utf8).write(to: web.appendingPathComponent("page.js"))
        let host = EditorHost(webRoot: web, watch: .init(interval: .milliseconds(200), limit: .seconds(1)))
        await host.waitUntilReady()
        let hung = expectation(description: "the watchdog said the page hung")
        let back = expectation(description: "the page loaded again")
        host.onHung = { hung.fulfill() }
        host.onReloaded = { back.fulfill() }
        // The host outlives the test, and its watchdog would go on asking the page, so a later test on
        // a busy Mac saw it fulfill this test's expectation again and XCTest stopped the run.
        defer {
            host.watching = { false }
            host.onHung = nil
            host.onReloaded = nil
        }
        _ = try await host.webView.callAsyncJavaScript("setTimeout(() => { for (;;) {} }, 100); return 1", contentWorld: .page)
        await fulfillment(of: [hung, back], timeout: 20, enforceOrder: true)
        let answer = try await host.webView.callAsyncJavaScript("return 6 * 7", contentWorld: .page)
        XCTAssertEqual(answer as? Int, 42)
    }

    func testAWatchdogThatIsNotWatchingAsksNothing() async throws {
        var asked = 0
        let dog = PageWatchdog(timing: .init(interval: .milliseconds(50), limit: .milliseconds(200)), ping: { asked += 1 }, watching: { false }, hung: { XCTFail("no page was asked, so none hung") })
        dog.start()
        try await Task.sleep(for: .milliseconds(400))
        dog.stop()
        XCTAssertEqual(asked, 0)
    }
}
