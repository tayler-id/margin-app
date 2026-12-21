import XCTest
@testable import Margin

/// web/src/bases/properties.test.ts reads the same file, so native's reader and the page's agree on each case.
final class NotePropertiesTests: XCTestCase {
    private struct Case: Decodable {
        let name: String
        let text: String
        let properties: [String: PropertyValue]
        let tags: [String]
    }

    private struct Fixtures: Decodable { let cases: [Case] }

    private static func cases() throws -> [Case] {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("web/src/bases/properties-fixtures.json")
        return try JSONDecoder().decode(Fixtures.self, from: Data(contentsOf: file)).cases
    }

    func testEveryFixtureReadsAsItSays() throws {
        let cases = try Self.cases()
        XCTAssertGreaterThanOrEqual(cases.count, 14)
        for one in cases {
            XCTAssertEqual(NoteProperties.read(one.text), NoteProperties(properties: one.properties, tags: one.tags), one.name)
        }
    }

    func testAValueEncodesAsTheFixturesWriteIt() throws {
        let value = PropertyValue.list([.text("a"), .number(2), .bool(true), .date("2026-11-07")])
        let json = String(decoding: try JSONEncoder().encode(value), as: UTF8.self)
        XCTAssertEqual(json, #"{"list":[{"text":"a"},{"number":2},{"bool":true},{"date":"2026-11-07"}]}"#)
    }
}
