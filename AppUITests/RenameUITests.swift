import XCTest

/// Renaming through ⌘R and a double-click in the real app, with the offer to update links.
final class RenameUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    private let notes: [(path: String, text: String, modified: Date)] = [
        (path: "Plan.md", text: "goals\n", modified: Date()),
        (path: "Ideas.md", text: "see [[Plan]] and [p](Plan.md)\n", modified: Date(timeIntervalSinceNow: -3600)),
    ]

    /// Polls the notes folder until `name` holds `text`, or is gone when `text` is nil.
    @MainActor
    private func file(_ app: XCUIApplication, _ name: String, holds text: String?, timeout: TimeInterval = 5) throws -> Bool {
        let url = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent(name)
        let deadline = Date(timeIntervalSinceNow: timeout)
        while Date() < deadline {
            let data = try? Data(contentsOf: url)
            if data.map({ String(decoding: $0, as: UTF8.self) }) == text { return true }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
        }
        return false
    }

    /// Opens the panel and waits for the most recent note, Plan, in the editor.
    @MainActor
    private func openPanel(_ app: XCUIApplication) {
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        let shown = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value CONTAINS 'goals'"), object: editor)
        XCTAssertEqual(XCTWaiter().wait(for: [shown], timeout: 5), .completed, "Plan.md opened")
    }

    @MainActor
    func testCommandRRenamesTheOpenNoteAndUpdatesItsLinksWhenAsked() throws {
        let app = try launchMargin(notes: notes)
        openPanel(app)
        app.typeKey("r", modifierFlags: .command)
        XCTAssertEqual(app.searchFields["SearchField"].value as? String, "Plan", "the title is ready to edit")
        app.typeText("Roadmap")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertTrue(try file(app, "Roadmap.md", holds: "goals\n"), "the file has the new name")
        XCTAssertTrue(try file(app, "Plan.md", holds: nil), "and not the old one")
        let sheet = app.sheets.firstMatch
        XCTAssertTrue(sheet.waitForExistence(timeout: 5), "Margin offers to update the links")
        XCTAssertTrue(sheet.staticTexts["2 links in 1 note point to \"Plan\"."].exists, "with the count, before it changes anything")
        XCTAssertTrue(try file(app, "Ideas.md", holds: "see [[Plan]] and [p](Plan.md)\n"))
        sheet.buttons["Update Links"].click()
        XCTAssertTrue(try file(app, "Ideas.md", holds: "see [[Roadmap]] and [p](Roadmap.md)\n"), "both links point to the new name")
    }

    @MainActor
    func testDoubleClickRenamesARowAndDontUpdateLeavesLinksAlone() throws {
        let app = try launchMargin(notes: notes)
        openPanel(app)
        app.tables["NoteList"].tableRows.element(boundBy: 0).doubleClick()
        XCTAssertEqual(app.searchFields["SearchField"].value as? String, "Plan", "the double-clicked note's title is ready to edit")
        app.typeText("Goals")
        app.typeKey(.return, modifierFlags: [])
        let sheet = app.sheets.firstMatch
        XCTAssertTrue(sheet.waitForExistence(timeout: 5))
        sheet.buttons["Don't Update"].click()
        XCTAssertTrue(sheet.waitForNonExistence(timeout: 5))
        XCTAssertTrue(try file(app, "Goals.md", holds: "goals\n"))
        XCTAssertTrue(try file(app, "Ideas.md", holds: "see [[Plan]] and [p](Plan.md)\n"), "the links stay as they were")
    }
}
