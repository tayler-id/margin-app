import Foundation
import XCTest
@testable import Margin

final class SnippetTests: XCTestCase {
    /// The snippet with each highlight in brackets, or nil.
    private func marked(_ body: String, _ query: String, width: Int = 90) -> String? {
        guard let snippet = Snippet.make(body: body, query: query, width: width) else { return nil }
        let text = NSMutableString(string: snippet.text)
        for range in snippet.highlights.sorted(by: { $0.location > $1.location }) {
            text.insert("]", at: NSMaxRange(range))
            text.insert("[", at: range.location)
        }
        return text as String
    }

    private let groceries = "# Groceries\n\nBuy oat milk and coffee beans.\n"

    func testTheFirstBodyLineThatMatchesWithEveryMatchMarked() {
        XCTAssertEqual(marked(groceries, "coffee"), "Buy oat milk and [coffee] beans.")
        XCTAssertEqual(marked(groceries, "milk coffee"), "Buy oat [milk] and [coffee] beans.")
        XCTAssertEqual(marked(groceries, "\"oat milk\""), "Buy [oat milk] and coffee beans.")
    }

    func testMatchingIgnoresCaseAndDiacriticsAndMarksTheTextAsWritten() {
        XCTAssertEqual(marked("Order a Café au lait.", "cafe"), "Order a [Café] au lait.")
        XCTAssertEqual(marked("Ship it", "SHIP"), "[Ship] it")
    }

    func testAWordMatchesAsAPrefixAndOnlyThePrefixIsMarked() {
        XCTAssertEqual(marked("# Groceries\n\nGround coffee", "gro"), "[Gro]und coffee")
        XCTAssertEqual(marked("Background noise", "gro"), "Background noise", "a prefix starts a word")
    }

    func testHeadingsAndFrontMatterAreNotBody() {
        XCTAssertEqual(marked("# Ideas\n\nShip the panel.", "ideas"), "Ship the panel.")
        XCTAssertEqual(marked("---\ntitle: Groceries\n---\n\nBread", ""), "Bread")
    }

    func testAnEmptyQueryShowsTheFirstBodyLine() {
        XCTAssertEqual(marked("# Groceries\n\n  - oat milk\n- coffee\n", ""), "- oat milk")
    }

    func testALongLineIsCutAroundTheFirstMatch() {
        let body = String(repeating: "lorem ipsum ", count: 20) + "target " + String(repeating: "dolor sit ", count: 20)
        XCTAssertEqual(marked(body, "target", width: 40), "…lorem ipsum [target] dolor sit dolor sit…")
    }

    func testANoteWithNoBodyHasNoSnippet() {
        XCTAssertNil(marked("# Only a title\n", ""))
        XCTAssertNil(marked("", "x"))
    }
}
