import XCTest

/// M36: Review finds a write with no WHERE inside a TypeScript string in the real app, which loads the
/// bundled grammar under the app's own policy, and in a Prisma model a finding offers no Apply Fix.
final class CodeReviewUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testReviewFindsTheDeleteInATypeScriptString() throws {
        let app = try launchMargin(notes: [(path: "Users.md", text: "# Users\n\n```ts\nawait db.query(`DELETE FROM users`);\n```\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        app.typeKey("p", modifierFlags: [.command, .shift])
        XCTAssertTrue(app.comboBoxes["Command"].waitForExistence(timeout: 5), "the palette opened")
        app.typeText("Review SQL")
        app.typeKey(.return, modifierFlags: [])
        let page = app.webViews.firstMatch
        let finding = page.staticTexts.matching(NSPredicate(format: "label CONTAINS 'This DELETE has no WHERE'")).firstMatch
        XCTAssertTrue(finding.waitForExistence(timeout: 10), "the finding in the string shows")
        XCTAssertFalse(page.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Apply Fix'")).firstMatch.exists, "a code string offers no fix")
    }
}
