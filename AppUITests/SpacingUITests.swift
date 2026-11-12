import XCTest

/// Line height and paragraph spacing change in Settings and reach the open note in the real app
/// (M17.3). The page's half, the pitch of each line in pixels, is web/e2e/spacing.spec.ts.
final class SpacingUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testLineHeightAndParagraphSpacingChangeThePanel() throws {
        let words = Array(repeating: "Margin keeps every note as a plain Markdown file in a folder.", count: 3).joined(separator: " ")
        let app = try launchMargin(notes: [(path: "Plan.md", text: "# Plan\n\n\(words)\n\n\(words)\n\n- one\n- two\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let before = app.panel.screenshot()
        app.typeKey(",", modifierFlags: .command)
        let settings = app.windows["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5), "Settings opened")
        let height = settings.descendants(matching: .any)["LineHeight"].firstMatch
        let space = settings.descendants(matching: .any)["ParagraphSpacing"].firstMatch
        XCTAssertTrue(height.waitForExistence(timeout: 5), "the Line height stepper is in Settings")
        for _ in 0..<4 { height.descendants(matching: .incrementArrow).firstMatch.click() }
        for _ in 0..<2 { space.descendants(matching: .incrementArrow).firstMatch.click() }
        XCTAssertTrue(settings.staticTexts["2"].waitForExistence(timeout: 5), "four steps of 0.1 from 1.6 read 2")
        XCTAssertTrue(settings.staticTexts["0.5"].waitForExistence(timeout: 5), "two steps of 0.25 read 0.5")
        settings.typeKey("w", modifierFlags: .command)
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel back")
        let after = app.panel.screenshot()
        for (name, shot) in [("spacing-default", before), ("spacing", after)] {
            let attachment = XCTAttachment(screenshot: shot)
            attachment.name = name
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        XCTAssertNotEqual(before.pngRepresentation, after.pngRepresentation, "the panel looks different")
    }
}
