import Foundation
import XCTest

final class BuildInfoTests: XCTestCase {
    func testInfoPlistNamesTheCommitItWasBuiltFrom() throws {
        let repo = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent()
        let head = try git(["rev-parse", "--short", "HEAD"], in: repo).output
        let dirty = try git(["diff", "--quiet", "HEAD"], in: repo).status != 0
        let embedded = Bundle.main.object(forInfoDictionaryKey: "MarginGitSHA") as? String
        XCTAssertEqual(embedded, dirty ? "\(head)-dirty" : head)
    }

    func testInfoPlistDeclaresAMenuBarAgent() {
        XCTAssertEqual(Bundle.main.bundleIdentifier, "com.tayler.margin")
        XCTAssertEqual(Bundle.main.object(forInfoDictionaryKey: "LSUIElement") as? Bool, true)
    }

    private func git(_ arguments: [String], in repo: URL) throws -> (status: Int32, output: String) {
        let process = Process()
        let pipe = Pipe()
        process.executableURL = URL(fileURLWithPath: "/usr/bin/git")
        process.arguments = ["-C", repo.path] + arguments
        process.standardOutput = pipe
        try process.run()
        let data = pipe.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        let output = String(decoding: data, as: UTF8.self).trimmingCharacters(in: .whitespacesAndNewlines)
        return (process.terminationStatus, output)
    }
}
