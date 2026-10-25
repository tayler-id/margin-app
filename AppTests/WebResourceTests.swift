import Foundation
import XCTest
@testable import Margin

final class WebResourceTests: XCTestCase {
    private var root: URL!
    private var outside: URL!

    override func setUpWithError() throws {
        let base = FileManager.default.temporaryDirectory.appendingPathComponent("WebResourceTests-\(UUID().uuidString)")
        root = base.appendingPathComponent("Web")
        outside = base.appendingPathComponent("secret.txt")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("assets"), withIntermediateDirectories: true)
        try Data("<p>page</p>".utf8).write(to: root.appendingPathComponent("index.html"))
        try Data("console.log(1)".utf8).write(to: root.appendingPathComponent("assets/index-abc.js"))
        try Data("secret".utf8).write(to: outside)
        try FileManager.default.createSymbolicLink(at: root.appendingPathComponent("escape.txt"), withDestinationURL: outside)
    }

    private func resolve(_ string: String) throws -> String? {
        let url = try XCTUnwrap(URL(string: string), string)
        return WebResource.resolve(url, in: root).map { String($0.path.dropFirst(root.resolvingSymlinksInPath().path.count)) }
    }

    func testFilesInsideTheRootResolve() throws {
        XCTAssertEqual(try resolve("margin-app://app/index.html"), "/index.html")
        XCTAssertEqual(try resolve("margin-app://app/"), "/index.html")
        XCTAssertEqual(try resolve("margin-app://app/assets/index-abc.js"), "/assets/index-abc.js")
    }

    func testPathsThatLeaveTheRootAreRefused() throws {
        XCTAssertNil(try resolve("margin-app://app/../secret.txt"))
        XCTAssertNil(try resolve("margin-app://app/%2e%2e/secret.txt"))
        XCTAssertNil(try resolve("margin-app://app/assets/%2E%2E%2F%2E%2E%2Fsecret.txt"))
        XCTAssertNil(try resolve("margin-app://app/escape.txt"), "symlink pointing outside the root")
    }

    func testOtherHostsSchemesDirectoriesAndMissingFilesAreRefused() throws {
        XCTAssertNil(try resolve("margin-app://evil/index.html"))
        XCTAssertNil(try resolve("https://app/index.html"))
        XCTAssertNil(try resolve("margin-app://app/assets"))
        XCTAssertNil(try resolve("margin-app://app/missing.js"))
    }

    func testMimeTypes() {
        XCTAssertEqual(WebResource.mimeType(for: URL(fileURLWithPath: "/a/index.html")), "text/html; charset=utf-8")
        XCTAssertEqual(WebResource.mimeType(for: URL(fileURLWithPath: "/a/x.js")), "text/javascript; charset=utf-8")
        XCTAssertEqual(WebResource.mimeType(for: URL(fileURLWithPath: "/a/x.css")), "text/css; charset=utf-8")
        XCTAssertEqual(WebResource.mimeType(for: URL(fileURLWithPath: "/a/x.png")), "image/png")
    }
}
