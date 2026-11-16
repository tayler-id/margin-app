import XCTest

/// M33.5 in the real panel, which `make shot` cannot show, since it types nothing: `:` and two
/// letters list emoji, and Return puts in the shortcode.
final class WithoutMarksUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    private func keep(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.panel.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    @MainActor
    private func waitForFile(_ app: XCUIApplication, _ name: String, toRead expected: String) throws {
        let url = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent(name)
        let written = NSPredicate { _, _ in (try? String(contentsOf: url, encoding: .utf8)) == expected }
        let waited = XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: written, object: nil)], timeout: 5)
        XCTAssertEqual(waited, .completed, "\(name) reads \(String(describing: try? String(contentsOf: url, encoding: .utf8)))")
    }

    @MainActor
    func testAColonAndTwoLettersListEmojiAndReturnPutsInTheShortcode() throws {
        let text = "---\nflavor: github\n---\nParty "
        let app = try launchMargin(notes: [(path: "Party.md", text: text, modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let web = app.webViews.firstMatch
        let editor = web.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        editor.click()
        editor.typeKey(.downArrow, modifierFlags: .command)
        editor.typeText(":tad")
        let tada = web.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS ':tada:' OR value CONTAINS ':tada:' OR title CONTAINS ':tada:'")).firstMatch
        XCTAssertTrue(tada.waitForExistence(timeout: 5), "the list shows :tada:")
        keep(app, "emoji-list")
        editor.typeKey(.return, modifierFlags: [])
        try waitForFile(app, "Party.md", toRead: text + ":tada:")
    }
}
