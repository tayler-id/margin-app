import Foundation
import XCTest
@testable import Margin

final class PageSecurityTests: XCTestCase {
    private var root: URL!
    private var outside: URL!

    override func setUpWithError() throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("PageSecurityTests-\(UUID().uuidString)")
        root = base.appendingPathComponent("notes")
        outside = base.appendingPathComponent("outside")
        for folder in [root.appendingPathComponent("attachments"), root.appendingPathComponent("folder"), outside!] {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        }
        try Data("png".utf8).write(to: root.appendingPathComponent("attachments/photo.png"))
        try Data("png".utf8).write(to: root.appendingPathComponent("Café.png"))
        try Data("secret".utf8).write(to: outside.appendingPathComponent("secret.png"))
        try FileManager.default.createSymbolicLink(at: root.appendingPathComponent("link-out.png"), withDestinationURL: outside.appendingPathComponent("secret.png"))
        try FileManager.default.createSymbolicLink(at: root.appendingPathComponent("link-in.png"), withDestinationURL: root.appendingPathComponent("attachments/photo.png"))
    }

    /// The resolved file's path under the root, or nil when refused.
    private func served(_ string: String) throws -> String? {
        // The resolver compares paths through URL.resolvingSymlinksInPath, which turns /private/var
        // into /var where realpath keeps it, so the relative path is measured from the same base.
        let base = root.standardizedFileURL.resolvingSymlinksInPath().path
        return NoteFileResource.resolve(try XCTUnwrap(URL(string: string)), in: root).map { String($0.path.dropFirst(base.count + 1)) }
    }

    func testFilesUnderTheNotesRootAreServedWithPercentEncodedNames() throws {
        XCTAssertEqual(try served("margin-file:///attachments/photo.png"), "attachments/photo.png")
        XCTAssertEqual(try served("margin-file:///Caf%C3%A9.png"), "Café.png")
        XCTAssertEqual(try served("margin-file:///link-in.png"), "attachments/photo.png", "a symlink that stays inside the root is followed")
    }

    func testPathsThatLeaveTheRootOrAreNotFilesAreRefused() throws {
        XCTAssertNil(try served("margin-file:///../outside/secret.png"), "dot-dot")
        XCTAssertNil(try served("margin-file:///attachments/%2E%2E/%2E%2E/outside/secret.png"), "percent-encoded dot-dot")
        XCTAssertNil(try served("margin-file:///link-out.png"), "a symlink out of the root")
        XCTAssertNil(try served("margin-file:///folder"), "a folder")
        XCTAssertNil(try served("margin-file:///missing.png"), "a missing file")
        XCTAssertNil(try served("margin-file://host/attachments/photo.png"), "a host")
        XCTAssertNil(try served("margin-app://app/attachments/photo.png"), "another scheme")
    }

    func testTheContentSecurityPolicyDropsRemoteImagesWhenTheyAreOff() {
        XCTAssertEqual(
            ContentSecurityPolicy.header(remoteImages: true),
            "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' margin-file: data: https:; media-src margin-file:; font-src 'self'; connect-src 'none'; frame-src margin-plugin: 'self'"
        )
        XCTAssertEqual(
            ContentSecurityPolicy.header(remoteImages: false),
            "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' margin-file: data:; media-src margin-file:; font-src 'self'; connect-src 'none'; frame-src margin-plugin: 'self'"
        )
    }

    func testTheEditorPageServesItsHTMLWithThePolicyHeader() throws {
        let headers = AppSchemeHandler.headers(for: URL(fileURLWithPath: "/web/index.html"), length: 10, remoteImages: false)
        XCTAssertEqual(headers["Content-Security-Policy"], ContentSecurityPolicy.header(remoteImages: false))
        XCTAssertNil(AppSchemeHandler.headers(for: URL(fileURLWithPath: "/web/main.js"), length: 10, remoteImages: true)["Content-Security-Policy"])
    }

    func testNavigationStaysOnThePageAndHandsLinksOut() throws {
        let page = try XCTUnwrap(URL(string: "margin-app://app/index.html"))
        let decide = { (string: String, mainFrame: Bool) in NavigationDecision.decide(URL(string: string), isMainFrame: mainFrame, page: page) }
        XCTAssertEqual(decide("margin-app://app/index.html", true), .allow, "the page itself")
        XCTAssertEqual(decide("margin-app://app/index.html#next-step", true), .allow, "an anchor on the page")
        XCTAssertEqual(decide("https://commonmark.org/help/", true), .openExternally(try XCTUnwrap(URL(string: "https://commonmark.org/help/"))))
        XCTAssertEqual(decide("mailto:a@b.co", true), .openExternally(try XCTUnwrap(URL(string: "mailto:a@b.co"))))
        XCTAssertEqual(decide("margin-app://app/Projects/Plan%20B.md", true), .openNote("Projects/Plan B.md"), "a relative link to a note")
        XCTAssertEqual(decide("javascript:alert(1)", true), .cancel)
        XCTAssertEqual(decide("file:///etc/hosts", true), .cancel)
        XCTAssertEqual(decide("margin-file:///attachments/photo.png", true), .cancel)
        XCTAssertEqual(decide("margin-app://app/assets/other.html", true), .cancel)
        XCTAssertEqual(decide("https://example.com/", false), .cancel, "a frame never navigates")
        XCTAssertEqual(NavigationDecision.decide(nil, isMainFrame: true, page: page), .cancel)
    }

    /// M38.2: an HTML block's frame loads the shell beside the page, under a sandbox the page cannot leave out.
    func testAnHTMLBlocksShellIsSandboxedAndTheOnlyPageAFrameLoadsBesideTheEditor() throws {
        let headers = AppSchemeHandler.headers(for: URL(fileURLWithPath: "/web/html-frame.html"), length: 10, remoteImages: true)
        XCTAssertEqual(headers["Content-Security-Policy"], "sandbox allow-scripts")
        XCTAssertEqual(headers["Content-Type"], "text/html; charset=utf-8")
        let page = try XCTUnwrap(URL(string: "margin-app://app/index.html"))
        let frame = { (string: String) in NavigationDecision.decide(URL(string: string), isMainFrame: false, page: page) }
        XCTAssertEqual(frame("margin-app://app/html-frame.html"), .allow)
        XCTAssertEqual(frame("margin-app://app/html-frame.html?x=1"), .cancel)
        XCTAssertEqual(frame("margin-app://app/index.html"), .cancel, "a frame never holds the editor page")
        XCTAssertEqual(frame("margin-app://app/help.html"), .cancel)
        XCTAssertEqual(frame("margin-app://other/html-frame.html"), .cancel)
        XCTAssertEqual(frame("https://example.com/"), .cancel, "a block's link opens through the page, never in its frame")
    }
}
