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

    /// M15.5: after a rich paste a menu under the caret offers the paste's three readings, and choosing
    /// one puts it in place of the paste. The shots are the box's `paste-menu` in each appearance.
    @MainActor
    func testARichPasteShowsItsMenuAndEachChoiceRewritesThePaste() throws {
        for appearance in ["light", "dark"] {
            let app = try launchMargin(notes: [(path: "Day.md", text: "", modified: Date())], arguments: ["-MarginAppearance", appearance])
            let note = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent("Day.md")
            NSPasteboard.general.clearContents()
            NSPasteboard.general.setString(#"<p>Ship <b>Friday</b> via <a href="https://example.com/download">the site</a></p>"#, forType: .html)
            NSPasteboard.general.setString("Ship Friday via the site", forType: .string)
            app.send("margin://toggle")
            XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
            let web = app.webViews.firstMatch
            let editor = web.textViews.firstMatch
            XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
            editor.click()
            editor.typeKey("v", modifierFlags: .command)
            XCTAssertEqual(wait(for: note, toRead: "Ship **Friday** via [the site](https://example.com/download)"), .completed, "⌘V wrote Markdown, not \(written(note))")
            // Each choice says whether it is the chosen one, and the Mac reads such a button as a checkbox.
            let clean = web.checkBoxes["Clean Markdown"]
            XCTAssertTrue(clean.waitForExistence(timeout: 5), "the paste menu opened")
            XCTAssertTrue(web.checkBoxes["Keep Formatting"].exists, "with Keep Formatting")
            XCTAssertTrue(web.checkBoxes["Plain Text"].exists, "and Plain Text")
            let shot = XCTAttachment(screenshot: app.panel.screenshot())
            shot.name = "paste-menu-\(appearance)"
            shot.lifetime = .keepAlways
            add(shot)
            clean.click()
            XCTAssertEqual(wait(for: note, toRead: "Ship Friday via [the site](https://example.com/download)"), .completed, "Clean Markdown kept the link and dropped the bold, not \(written(note))")
            web.checkBoxes["Plain Text"].click()
            XCTAssertEqual(wait(for: note, toRead: "Ship Friday via the site"), .completed, "Plain Text wrote the clipboard's own text, not \(written(note))")
            app.terminate()
        }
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
