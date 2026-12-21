import XCTest

/// The folder menu above the list, in the real app.
final class FolderScopeUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testCommandBackslashHidesAndShowsTheNoteList() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let list = app.tables["NoteList"]
        XCTAssertTrue(list.waitForExistence(timeout: 5))
        app.typeKey("\\", modifierFlags: .command)
        XCTAssertTrue(list.waitForNonExistence(timeout: 5), "⌘\\ hid the list")
        app.typeKey("\\", modifierFlags: .command)
        XCTAssertTrue(list.waitForExistence(timeout: 5), "and showed it again")
    }

    @MainActor
    func testTheFolderMenuScopesTheListAndANewNoteGoesIntoTheFolder() throws {
        let app = try launchMargin(notes: [
            (path: "Plan.md", text: "plan\n", modified: Date()),
            (path: "Projects/Spec.md", text: "spec\n", modified: Date(timeIntervalSinceNow: -60)),
            (path: "Projects/Deep/Idea.md", text: "idea\n", modified: Date(timeIntervalSinceNow: -120)),
        ])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let rows = app.tables["NoteList"].noteRows
        XCTAssertEqual(rows.count, 3)
        let menu = app.panel.popUpButtons["FolderScope"]
        XCTAssertEqual((menu.value as? String)?.components(separatedBy: ", ").first, "All Notes")
        menu.click()
        app.menuItems["Projects"].click()
        let scoped = XCTNSPredicateExpectation(predicate: NSPredicate(format: "count == 2"), object: rows)
        XCTAssertEqual(XCTWaiter().wait(for: [scoped], timeout: 5), .completed, "Spec and Idea, not Plan")
        app.typeKey("n", modifierFlags: .command)
        app.typeText("Brief")
        app.typeKey(.return, modifierFlags: [])
        let brief = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent("Projects/Brief.md")
        let made = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in FileManager.default.fileExists(atPath: brief.path) }, object: nil)
        XCTAssertEqual(XCTWaiter().wait(for: [made], timeout: 5), .completed, "the new note went into Projects")
    }

    /// U6: the folder menu ends with Show Notes Folder in Finder. -MarginFinderLog stands in for
    /// Finder, so the test reads the folder Margin asked it to show.
    @MainActor
    func testShowNotesFolderInFinderFromTheFolderMenuShowsTheNotesFolder() throws {
        let log = FileManager.default.temporaryDirectory.appendingPathComponent("MarginFinder-\(UUID().uuidString).txt")
        addTeardownBlock { try? FileManager.default.removeItem(at: log) }
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())], arguments: ["-MarginFinderLog", log.path])
        let root = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).resolvingSymlinksInPath().path
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let menu = app.panel.popUpButtons["FolderScope"]
        menu.click()
        app.menuItems["Show Notes Folder in Finder"].click()
        let logged = { (try? String(contentsOf: log, encoding: .utf8))?.split(separator: "\n").map { URL(fileURLWithPath: String($0)).resolvingSymlinksInPath().path } ?? [] }
        let shown = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in logged() == [root] }, object: nil)
        XCTAssertEqual(XCTWaiter().wait(for: [shown], timeout: 5), .completed, "Finder was asked for the notes folder once: \(logged())")
        XCTAssertEqual((menu.value as? String)?.components(separatedBy: ", ").first, "All Notes", "the menu goes back to the scope it showed, with the folder as its subtitle")
    }
}
