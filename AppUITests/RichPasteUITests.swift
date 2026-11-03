import AppKit
import XCTest

final class RichPasteUITests: XCTestCase {
    override func setUp() {
        continueAfterFailure = false
    }

    /// ⌘V with HTML on the clipboard writes Markdown into the note, and ⌥⇧⌘V writes the plain text.
    @MainActor
    func testCommandVPastesMarkdownAndOptionShiftCommandVPastesPlainText() throws {
        let app = try launchMargin(notes: [(path: "Day.md", text: "", modified: Date())])
        let note = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent("Day.md")
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setString(#"<p>Ship <b>Friday</b> via <a href="https://example.com">the site</a></p>"#, forType: .html)
        NSPasteboard.general.setString("Ship Friday via the site", forType: .string)
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        editor.click()

        editor.typeKey("v", modifierFlags: .command)
        let markdown = "Ship **Friday** via [the site](https://example.com)"
        XCTAssertEqual(wait(for: note, toRead: markdown), .completed, "⌘V wrote Markdown")

        editor.typeKey(.return, modifierFlags: [])
        editor.typeKey("v", modifierFlags: [.command, .option, .shift])
        XCTAssertEqual(wait(for: note, toRead: markdown + "\nShip Friday via the site"), .completed, "⌥⇧⌘V wrote the plain text")
    }

    private func wait(for note: URL, toRead expected: String) -> XCTWaiter.Result {
        let written = NSPredicate { _, _ in (try? String(contentsOf: note, encoding: .utf8)) == expected }
        return XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: written, object: nil)], timeout: 5)
    }
}
