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
        NSPasteboard.general.setString(#"<p>Ship <b>Friday</b> via <a href="https://example.com/download">the site</a></p>"#, forType: .html)
        NSPasteboard.general.setString("Ship Friday via the site", forType: .string)
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        editor.click()

        editor.typeKey("v", modifierFlags: .command)
        let markdown = "Ship **Friday** via [the site](https://example.com/download)"
        XCTAssertEqual(wait(for: note, toRead: markdown), .completed, "⌘V wrote Markdown, not \(written(note))")

        editor.typeKey(.return, modifierFlags: [])
        editor.typeKey("v", modifierFlags: [.command, .option, .shift])
        XCTAssertEqual(wait(for: note, toRead: markdown + "\nShip Friday via the site"), .completed, "⌥⇧⌘V wrote the plain text, not \(written(note))")
    }

    /// The note's text, with each character outside ASCII written as U+XXXX so an invisible one shows.
    private func written(_ note: URL) -> String {
        guard let text = try? String(contentsOf: note, encoding: .utf8) else { return "nothing" }
        return text.unicodeScalars.map { $0.isASCII ? String($0) : String(format: "<U+%04X>", $0.value) }.joined().debugDescription
    }

    private func wait(for note: URL, toRead expected: String) -> XCTWaiter.Result {
        let start = Date()
        while Date().timeIntervalSince(start) < 10 {
            if (try? String(contentsOf: note, encoding: .utf8)) == expected {
                print("rich paste: \(note.lastPathComponent) read as expected after \(String(format: "%.2f", Date().timeIntervalSince(start))) s")
                return .completed
            }
            RunLoop.current.run(until: Date().addingTimeInterval(0.1))
        }
        return .timedOut
    }
}
