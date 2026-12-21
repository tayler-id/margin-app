import XCTest

/// Line height and paragraph spacing change in Settings and reach the open note in the real app
/// (M17.3). The page's half, the pitch of each line in pixels, is web/e2e/spacing.spec.ts.
final class SpacingUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    /// How far apart the tops of the note's two list lines are, read from the panel's own text elements.
    @MainActor
    private func listPitch(_ app: XCUIApplication) throws -> CGFloat {
        let texts = app.webViews.firstMatch.staticTexts
        let line = { (word: String) in texts.matching(NSPredicate(format: "value == %@ OR label == %@ OR title == %@", word, word, word)).firstMatch }
        let (one, two) = (line("one"), line("two"))
        XCTAssertTrue(one.waitForExistence(timeout: 5), "the panel shows the list line one")
        XCTAssertTrue(two.waitForExistence(timeout: 5), "the panel shows the list line two")
        return two.frame.minY - one.frame.minY
    }

    @MainActor
    func testLineHeightAndParagraphSpacingChangeThePanel() throws {
        let words = Array(repeating: "Margin keeps every note as a plain Markdown file in a folder.", count: 3).joined(separator: " ")
        let app = try launchMargin(notes: [(path: "Plan.md", text: "# Plan\n\n\(words)\n\n\(words)\n\n- one\n- two\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let before = app.panel.screenshot()
        let pitchBefore = try listPitch(app)
        app.typeKey(",", modifierFlags: .command)
        let settings = app.windows["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5), "Settings opened")
        let height = settings.descendants(matching: .any)["LineHeight"].firstMatch
        let space = settings.descendants(matching: .any)["ParagraphSpacing"].firstMatch
        XCTAssertTrue(height.waitForExistence(timeout: 5), "the Line height stepper is in Settings")
        // The labels are written in the Mac's own number format, as Settings writes them, so "0.5"
        // is "0,5" where the decimal mark is a comma. Neither label is there before the clicks.
        let two = 2.0.formatted(.number.precision(.fractionLength(0...2)))
        let half = 0.5.formatted(.number.precision(.fractionLength(0...2)))
        XCTAssertFalse(settings.staticTexts[two].exists, "nothing in Settings reads \(two) before the line height changes")
        XCTAssertFalse(settings.staticTexts[half].exists, "nothing in Settings reads \(half) before the spacing changes")
        for _ in 0..<4 { height.descendants(matching: .incrementArrow).firstMatch.click() }
        for _ in 0..<2 { space.descendants(matching: .incrementArrow).firstMatch.click() }
        XCTAssertTrue(settings.staticTexts[two].waitForExistence(timeout: 5), "four steps of 0.1 from 1.6 read \(two)")
        XCTAssertTrue(settings.staticTexts[half].waitForExistence(timeout: 5), "two steps of 0.25 read \(half)")
        settings.typeKey("w", modifierFlags: .command)
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel back")
        let after = app.panel.screenshot()
        // The Settings labels come from the stepper itself, so they prove nothing about the note. The
        // distance between two list lines in the panel does: the text is 15 points, so a line is 24
        // points at the default 1.6 and 30 at 2.0.
        XCTAssertEqual(pitchBefore, 24, accuracy: 0.5, "a list line is 24 points before the change")
        XCTAssertEqual(try listPitch(app), 30, accuracy: 0.5, "and 30 points once the line height is 2.0")
        for (name, shot) in [("spacing-default", before), ("spacing", after)] {
            let attachment = XCTAttachment(screenshot: shot)
            attachment.name = name
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        XCTAssertNotEqual(before.pngRepresentation, after.pngRepresentation, "the panel looks different")
    }
}
