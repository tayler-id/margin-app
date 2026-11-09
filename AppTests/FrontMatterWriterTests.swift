import XCTest
@testable import Margin

/// web/src/bases/front-matter-writer.test.ts reads the same file, so native's writer and the page's
/// write the same bytes for each case (M28.9).
final class FrontMatterWriterTests: XCTestCase {
    private struct Case: Decodable {
        let name: String
        let text: String
        let op: String
        let key: String
        let value: PropertyValue?
        let expected: String?
    }

    private struct Fixtures: Decodable { let cases: [Case] }

    private static func cases() throws -> [Case] {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("web/src/bases/writer-fixtures.json")
        return try JSONDecoder().decode(Fixtures.self, from: Data(contentsOf: file)).cases
    }

    func testEveryFixtureWritesWhatThePageWrites() throws {
        let cases = try Self.cases()
        XCTAssertGreaterThanOrEqual(cases.count, 60)
        for one in cases {
            let written = one.op == "set" ? FrontMatterWriter.set(one.text, key: one.key, value: try XCTUnwrap(one.value, one.name)) : FrontMatterWriter.remove(one.text, key: one.key)
            XCTAssertEqual(written, one.expected, one.name)
        }
    }

    func testARenamedKeyKeepsItsValueAndEverythingAroundIt() {
        let text = "---\n# lead\nstatus:   draft   # keep\n\"due date\": 2026-11-07\nlist:\n  - a\n---\nBody\n"
        XCTAssertEqual(FrontMatterWriter.rename(text, from: "status", to: "state"), text.replacingOccurrences(of: "status:", with: "state:"))
        XCTAssertEqual(FrontMatterWriter.rename(text, from: "due date", to: "due"), text.replacingOccurrences(of: "\"due date\":", with: "due:"))
        XCTAssertEqual(FrontMatterWriter.rename(text, from: "list", to: "two words"), text.replacingOccurrences(of: "list:", with: "\"two words\":"))
    }

    func testARenameThatWouldDuplicateAKeyOrFindsNoneChangesNothing() {
        let text = "---\nstatus: draft\nstate: done\n---\n"
        XCTAssertNil(FrontMatterWriter.rename(text, from: "status", to: "state"))
        XCTAssertNil(FrontMatterWriter.rename(text, from: "absent", to: "other"))
        XCTAssertNil(FrontMatterWriter.rename("+++\nstatus = 'x'\n+++\n", from: "status", to: "state"))
        XCTAssertNil(FrontMatterWriter.rename("No front matter\n", from: "status", to: "state"))
    }
}
