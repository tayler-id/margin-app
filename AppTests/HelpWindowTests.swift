import AppKit
import WebKit
import XCTest
@testable import Margin

/// M39.3: Margin Help is the bundled help.html in a window of its own. These tests load the built
/// page in a web view whose window is never put on screen, and open no browser.
@MainActor
final class HelpWindowTests: XCTestCase {
    private var opened: [URL] = []
    private var presented: [NSWindow] = []

    private func help() throws -> HelpWindow {
        let web = try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web"))
        let help = HelpWindow(webRoot: web) { [weak self] url in self?.opened.append(url) }
        help.present = { [weak self] window in self?.presented.append(window) }
        return help
    }

    private func title(of help: HelpWindow, becoming wanted: String) async throws -> String {
        var title = ""
        for _ in 0..<200 {
            title = (try? await help.webView.evaluateJavaScript("document.title") as? String) ?? ""
            if title == wanted { break }
            try await Task.sleep(for: .milliseconds(25))
        }
        return title
    }

    func testARequestWithASlugLoadsThatPageOfTheBundledGuide() async throws {
        let help = try help()
        help.show("schema-blocks")
        XCTAssertEqual(help.webView.url?.absoluteString, "margin-app://app/help.html#/schema-blocks")
        let title = try await title(of: help, becoming: "SQL schema blocks - Margin Help")
        XCTAssertEqual(title, "SQL schema blocks - Margin Help")
        let window = try XCTUnwrap(help.window)
        XCTAssertEqual(window.title, "Margin Help")
        XCTAssertEqual(window.contentLayoutRect.size, CGSize(width: 1100, height: 760))
        XCTAssertTrue(window.styleMask.contains(.resizable))
        XCTAssertFalse(window.isVisible, "the test never puts it on screen")
    }

    func testASecondRequestBringsTheSameWindowForwardAtTheAskedPage() async throws {
        let help = try help()
        help.show("schema-blocks")
        _ = try await title(of: help, becoming: "SQL schema blocks - Margin Help")
        help.show("tables")
        let title = try await title(of: help, becoming: "Tables - Margin Help")
        XCTAssertEqual(title, "Tables - Margin Help")
        XCTAssertEqual(presented.count, 2)
        XCTAssertTrue(presented.first === presented.last, "one window")
        XCTAssertTrue(help.window === presented.last)
    }

    /// Margin Help from a menu names no page, so it brings the window forward where the reader left it.
    func testARequestWithNoPageKeepsThePageTheWindowShows() async throws {
        let help = try help()
        help.show("tables")
        _ = try await title(of: help, becoming: "Tables - Margin Help")
        help.show()
        try await Task.sleep(for: .milliseconds(300))
        let title = (try? await help.webView.evaluateJavaScript("document.title") as? String) ?? ""
        XCTAssertEqual([help.webView.url?.absoluteString ?? "", title], ["margin-app://app/help.html#/tables", "Tables - Margin Help"])
        XCTAssertEqual(presented.count, 2)
    }

    func testOpenInBrowserOpensTheSamePageOnTheDocsSite() async throws {
        XCTAssertEqual(HelpWindow.docsURL(for: URL(string: "margin-app://app/help.html#/schema-blocks/naming")).absoluteString, "https://tayler-id.github.io/margin-releases/#/schema-blocks/naming")
        XCTAssertEqual(HelpWindow.docsURL(for: URL(string: "margin-app://app/help.html")).absoluteString, "https://tayler-id.github.io/margin-releases/#/")
        let help = try help()
        help.show("tables")
        _ = try await title(of: help, becoming: "Tables - Margin Help")
        help.openInBrowser(nil)
        XCTAssertEqual(opened.map(\.absoluteString), ["https://tayler-id.github.io/margin-releases/#/tables"])
    }

    func testALinkThatLeavesTheGuideGoesToTheBrowserAndTheWindowStays() async throws {
        let help = try help()
        help.show("privacy")
        _ = try await title(of: help, becoming: "Privacy and network use - Margin Help")
        _ = try? await help.webView.evaluateJavaScript("location.assign('https://docs.invalid/margin'); true")
        for _ in 0..<200 where opened.isEmpty { try await Task.sleep(for: .milliseconds(25)) }
        XCTAssertEqual(opened.map(\.absoluteString), ["https://docs.invalid/margin"])
        XCTAssertEqual(help.webView.url?.absoluteString, "margin-app://app/help.html#/privacy", "nothing outside the guide loads in the window")
    }
}
