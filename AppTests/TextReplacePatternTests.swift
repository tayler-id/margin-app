import XCTest
@testable import Margin

/// M24.201: a pattern in Replace in Notes reads as the find bar's pattern reads, and its
/// replacement expands from each match as the find bar's does.
final class TextReplacePatternTests: XCTestCase {
    private struct Case: Decodable {
        let text: String
        let source: String
        let template: String
        let expected: String
    }

    private struct Fixtures: Decodable { let cases: [Case] }

    /// web/src/editor/pattern.test.ts reads the same file, and each expected text is what
    /// JavaScript's own replace gives.
    private static func cases() throws -> [Case] {
        let file = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("web/src/editor/pattern-fixtures.json")
        return try JSONDecoder().decode(Fixtures.self, from: Data(contentsOf: file)).cases
    }

    private func pattern(_ source: String) throws -> TextReplace.Finder {
        try XCTUnwrap(TextReplace.Finder(source, pattern: true), source)
    }

    private func found(_ source: String, _ text: String) throws -> [String] {
        try XCTUnwrap(TextReplace.edits(pattern(source), in: text, with: "")).map { String(text[$0.range]) }
    }

    func testEveryFixtureReplacesAsTheFindBarDoes() throws {
        let cases = try Self.cases()
        XCTAssertEqual(cases.count, 42)
        for one in cases {
            let edits = try XCTUnwrap(TextReplace.edits(pattern(one.source), in: one.text, with: one.template))
            XCTAssertEqual(TextReplace.replaced(one.text, edits: edits), one.expected, "\(one.source) with \(one.template)")
        }
    }

    func testAPatternIgnoresCaseKeepsDiacriticsReadsAnchorsAtEachLineAndSkipsEmptyMatches() throws {
        XCTAssertEqual(try found("cat", "Cat cat CAT"), ["Cat", "cat", "CAT"])
        XCTAssertEqual(try found("cafe", "Café cafe"), ["cafe"])
        XCTAssertEqual(try found("^one$", "one\ntwo one\none"), ["one", "one"])
        XCTAssertEqual(try found("a*", "bab"), ["a"])
        XCTAssertEqual(try found("^", "one\ntwo"), [])
    }

    func testAPatternThatDoesNotCompileIsRefusedAndTextIsNever() {
        XCTAssertNil(TextReplace.Finder("(", pattern: true))
        XCTAssertNotNil(TextReplace.Finder("(", pattern: false))
    }

    /// A match that crosses a line break shows with the lines it spans, the break marked ⏎.
    func testAMatchAcrossLinesShowsWithTheLinesItSpans() throws {
        let text = "zero\none two\nthree four\nfive\n"
        let edits = try XCTUnwrap(TextReplace.edits(pattern("two\\nthree"), in: text, with: "2-3"))
        XCTAssertEqual(TextReplace.replaced(text, edits: edits), "zero\none 2-3 four\nfive\n")
        XCTAssertEqual(TextReplace.lines(of: text, edits: edits), [[.kept("one "), .removed("two⏎three"), .added("2-3"), .kept(" four")]])
    }

    /// (a+)+b backtracks through every split of the a's, which takes about a minute for thirty.
    func testAPatternStillRunningAtItsDeadlineGivesNoEdits() throws {
        let start = ContinuousClock.now
        XCTAssertNil(TextReplace.edits(try pattern("(a+)+b"), in: String(repeating: "a", count: 30), with: "", before: start + .milliseconds(200)))
        XCTAssertLessThan(ContinuousClock.now - start, .seconds(5))
        XCTAssertEqual(try XCTUnwrap(TextReplace.edits(pattern("b"), in: "ab", with: "", before: ContinuousClock.now + .seconds(1))).count, 1)
    }

    func testTextStillMatchesAsTheFindBarsPlainFindDoes() throws {
        let finder = try XCTUnwrap(TextReplace.Finder("a.c", pattern: false))
        let edits = try XCTUnwrap(TextReplace.edits(finder, in: "a.c abc A.C", with: "$1"))
        XCTAssertEqual(TextReplace.replaced("a.c abc A.C", edits: edits), "$1 abc $1")
    }
}
