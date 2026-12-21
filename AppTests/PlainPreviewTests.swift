import AppKit
import XCTest
@testable import Margin

/// SPEC "Panel anatomy", list rows (U4): a row's two lines are the note with its Markdown taken out.
final class PlainPreviewTests: XCTestCase {
    func testHeadingMarksGoAndTheTextStays() {
        XCTAssertEqual(plainPreview("# Plan\n\nShip the panel.\n", limit: 160), "Plan Ship the panel.")
    }

    func testListAndTaskMarkersGo() {
        XCTAssertEqual(plainPreview("- [ ] oat milk\n- [x] bread\n1. eggs\n  * nested\n2) tea\n", limit: 160), "oat milk bread eggs nested tea")
    }

    func testEmphasisMarksGoAndWordsWithUnderscoresStay() {
        XCTAssertEqual(
            plainPreview("A paragraph with **bold**, *italic*, _under_, ~~gone~~ and ==marked== words, and snake_case stays.\n", limit: 160),
            "A paragraph with bold, italic, under, gone and marked words, and snake_case stays."
        )
    }

    func testLinksKeepTheirTextAndLoseTheirTargets() {
        XCTAssertEqual(plainPreview("See [the docs](https://example.com) and [[Groceries|the list]] or [[Plan]].\n", limit: 160), "See the docs and the list or Plan.")
    }

    func testImagesGoEntirely() {
        XCTAssertEqual(plainPreview("Before ![a photo](attachments/a%20b.png) after ![[b.png]] end\n", limit: 160), "Before after end")
    }

    func testFrontMatterIsSkipped() {
        XCTAssertEqual(plainPreview("---\ntitle: x\ntags: [a]\n---\nBody line\n", limit: 160), "Body line")
    }

    func testFenceLinesAreSkippedAndTheCodeStays() {
        XCTAssertEqual(plainPreview("Intro\n```swift\nlet x = 1\n```\nOutro\n", limit: 160), "Intro let x = 1 Outro")
    }

    func testQuoteMarksAndCodeTicksGo() {
        XCTAssertEqual(plainPreview("> quoted *line*\n> more\n\nRun `make check` now\n", limit: 160), "quoted line more Run make check now")
    }

    func testThePreviewStopsAtTheLimit() {
        XCTAssertEqual(plainPreview(String(repeating: "word ", count: 100), limit: 20), "word word word word")
        XCTAssertEqual(plainPreview("", limit: 20), "")
    }

    /// An empty search shows the plain preview, and a search shows the snippet around its match.
    func testARowShowsThePreviewWithNoQueryAndTheMatchWithOne() {
        let body = "# Plan\n\nShip the **panel** today.\n"
        XCTAssertEqual(Snippet.forRow(body: body, query: ""), Snippet(text: "Plan Ship the panel today.", highlights: []))
        XCTAssertEqual(Snippet.forRow(body: body, query: "today"), Snippet(text: "Ship the **panel** today.", highlights: [NSRange(location: 19, length: 5)]))
        XCTAssertNil(Snippet.forRow(body: "", query: ""))
    }
}
