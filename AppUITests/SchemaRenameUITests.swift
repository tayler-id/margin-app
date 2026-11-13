import XCTest

/// M22.5: Rename Table or Column… in the real app, with the count of references in another note
/// before that note changes.
final class SchemaRenameUITests: XCTestCase {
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
    func testRenamingATableShowsTheCountAndUpdatesItsReferencesInAnotherNote() throws {
        let schema = "```sql\nCREATE TABLE users (id uuid);\n```\n"
        let orders = "Orders belong to users.\n\n```sql\nCREATE TABLE orders (user_id uuid REFERENCES users (id));\n```\n"
        let app = try launchMargin(notes: [
            (path: "Schema.md", text: schema, modified: Date()),
            (path: "Orders.md", text: orders, modified: Date(timeIntervalSinceNow: -3600)),
        ])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        let shown = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value CONTAINS 'CREATE TABLE users'"), object: editor)
        XCTAssertEqual(XCTWaiter().wait(for: [shown], timeout: 5), .completed, "Schema.md opened")
        editor.click()
        // To the end of the table's name: the note's start, its second line, then three words on.
        editor.typeKey(.upArrow, modifierFlags: .command)
        editor.typeKey(.downArrow, modifierFlags: [])
        for _ in 0..<3 { editor.typeKey(.rightArrow, modifierFlags: .option) }
        app.typeKey("p", modifierFlags: [.command, .shift])
        XCTAssertTrue(app.comboBoxes["Command"].waitForExistence(timeout: 5), "the palette opened")
        app.typeText("rename table")
        XCTAssertTrue(app.staticTexts["Rename Table or Column…"].waitForExistence(timeout: 5), "the palette lists the command")
        app.typeKey(.return, modifierFlags: [])

        let name = app.webViews.firstMatch.textFields["New name for the table users"]
        XCTAssertTrue(name.waitForExistence(timeout: 5), "the page asks for the new name")
        XCTAssertEqual(name.value as? String, "users", "with the old one filled in and selected")
        app.typeText("people")
        app.typeKey(.return, modifierFlags: [])

        let sheet = app.sheets.firstMatch
        XCTAssertTrue(sheet.waitForExistence(timeout: 5), "the sheet asks about the other note")
        XCTAssertTrue(sheet.staticTexts["Rename \"users\" to \"people\" in other notes?"].exists)
        XCTAssertTrue(sheet.staticTexts["1 reference in 1 other note names this table."].exists, "with the count, before the other note changes")
        XCTAssertTrue(try file(app, "Orders.md", holds: orders))
        let shot = XCTAttachment(screenshot: app.panel.screenshot())
        shot.name = "schema-rename-sheet"
        shot.lifetime = .keepAlways
        add(shot)
        sheet.buttons["Update References"].click()
        XCTAssertTrue(try file(app, "Orders.md", holds: "Orders belong to users.\n\n```sql\nCREATE TABLE orders (user_id uuid REFERENCES people (id));\n```\n"), "the other note's reference follows the table, and its prose keeps the word")
        XCTAssertTrue(try file(app, "Schema.md", holds: "```sql\nCREATE TABLE people (id uuid);\n```\n"), "and so does the definition, once saved")
    }
}
