import XCTest

/// M16.8: Rename heading… in the real app, with the count of links before anything changes.
final class HeadingRenameUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    /// Polls the notes folder until `name` holds `text`.
    @MainActor
    private func file(_ app: XCUIApplication, _ name: String, holds text: String, timeout: TimeInterval = 5) throws -> Bool {
        let url = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent(name)
        let deadline = Date(timeIntervalSinceNow: timeout)
        while Date() < deadline {
            if (try? Data(contentsOf: url)).map({ String(decoding: $0, as: UTF8.self) }) == text { return true }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
        }
        return false
    }

    @MainActor
    func testRenameHeadingCountsItsLinksAndUpdatesThemWhenAsked() throws {
        let app = try launchMargin(notes: [
            (path: "Plan.md", text: "# Goals\nsee [[#Goals]]\n", modified: Date()),
            (path: "Ideas.md", text: "[[Plan#Goals]]\n", modified: Date(timeIntervalSinceNow: -3600)),
        ])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        let shown = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value CONTAINS 'see'"), object: editor)
        XCTAssertEqual(XCTWaiter().wait(for: [shown], timeout: 5), .completed, "Plan.md opened")
        editor.click()
        editor.typeKey(.upArrow, modifierFlags: .command)
        app.typeKey("p", modifierFlags: [.command, .shift])
        XCTAssertTrue(app.comboBoxes["Command"].waitForExistence(timeout: 5), "the palette opened")
        app.typeText("rename heading")
        app.typeKey(.return, modifierFlags: [])

        let sheet = app.sheets.firstMatch
        XCTAssertTrue(sheet.waitForExistence(timeout: 5), "the sheet asks for the new name")
        XCTAssertTrue(sheet.staticTexts["2 links in 2 notes point to \"Goals\"."].exists, "with the count, before anything changes")
        XCTAssertTrue(try file(app, "Ideas.md", holds: "[[Plan#Goals]]\n"))
        let field = sheet.textFields["HeadingName"]
        XCTAssertEqual(field.value as? String, "Goals")
        field.typeKey("a", modifierFlags: .command)
        field.typeText("Aims")
        sheet.buttons["Rename and Update Links"].click()
        XCTAssertTrue(try file(app, "Ideas.md", holds: "[[Plan#Aims]]\n"), "the other note's link follows the heading")
        XCTAssertTrue(try file(app, "Plan.md", holds: "# Aims\nsee [[#Aims]]\n"), "and so do the heading and the note's own link, once saved")
    }
}
