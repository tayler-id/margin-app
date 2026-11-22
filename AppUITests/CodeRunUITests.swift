import XCTest

/// M35.3: a code block runs in the real app, under the real sandbox, and its output shows under it.
final class CodeRunUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testRunAsksOnceAndShowsTheOutputUnderTheBlock() throws {
        let app = try launchMargin(notes: [(path: "Squares.md", text: "# Squares\n\n```zsh\necho $((6 * 7))\n```\n\nAfter\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let page = app.webViews.firstMatch
        let run = page.buttons["Run"]
        XCTAssertTrue(run.waitForExistence(timeout: 5), "the block shows Run")
        run.click()
        let sheet = page.descendants(matching: .any)["Run Code"]
        XCTAssertTrue(sheet.waitForExistence(timeout: 5), "the first run asks")
        sheet.buttons["Run"].click()
        XCTAssertTrue(page.staticTexts["42"].waitForExistence(timeout: 10), "the output shows under the block")
        XCTAssertTrue(page.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'Exit 0'")).firstMatch.exists, "with its exit line")
        run.click()
        XCTAssertFalse(sheet.waitForExistence(timeout: 1), "a second run in the note asks nothing")
    }
}
