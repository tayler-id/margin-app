import XCTest

/// A base's table in the real app. A cell writes one key of another note's front matter, and ⌘Z
/// puts that note's bytes back (M28.6).
final class BasesUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    private let work = "# Work\n\n```base\nfilters:\n  and:\n    - file.hasTag(\"work\")\nviews:\n  - type: table\n    name: Open work\n    order: [file.name, status]\n```\n"
    private let plan = "---\ntags: [work]\nstatus: draft\n---\nPlan body\n"

    /// Polls the notes folder until `name` holds `text`.
    @MainActor
    private func file(_ app: XCUIApplication, _ name: String, holds text: String, timeout: TimeInterval = 5) throws -> Bool {
        let url = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent(name)
        let deadline = Date(timeIntervalSinceNow: timeout)
        while Date() < deadline {
            if let data = try? Data(contentsOf: url), String(decoding: data, as: UTF8.self) == text { return true }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
        }
        return false
    }

    /// M28.8: a .base file is a saved search in the folder menu, and choosing it scopes the list.
    @MainActor
    func testASavedSearchFromTheFolderMenuShowsTheNotesItsFilterMatches() throws {
        let app = try launchMargin(notes: [
            (path: "Plan.md", text: plan, modified: Date()),
            (path: "Home.md", text: "Paint the hall\n", modified: Date(timeIntervalSinceNow: -60)),
            (path: "Open work.base", text: "filters:\n  and:\n    - file.hasTag(\"work\")\n", modified: Date(timeIntervalSinceNow: -120)),
        ])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let rows = app.tables["NoteList"].noteRows
        XCTAssertEqual(rows.count, 3)
        let menu = app.panel.popUpButtons["FolderScope"]
        menu.click()
        app.menuItems["Open work"].click()
        let scoped = XCTNSPredicateExpectation(predicate: NSPredicate(format: "count == 1"), object: rows)
        XCTAssertEqual(XCTWaiter().wait(for: [scoped], timeout: 5), .completed, "Plan alone carries the work tag")
        XCTAssertEqual((menu.value as? String)?.components(separatedBy: ", ").first, "Open work")
    }

    @MainActor
    func testACellWritesItsNotesFrontMatter_andUndoPutsItBack() throws {
        let app = try launchMargin(notes: [
            (path: "Work.md", text: work, modified: Date()),
            (path: "Plan.md", text: plan, modified: Date(timeIntervalSinceNow: -3600)),
        ])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let page = app.webViews.firstMatch
        let cell = page.buttons["status of Plan"]
        XCTAssertTrue(cell.waitForExistence(timeout: 10), "the base drew Plan's row from the index")
        cell.click()
        let field = page.textFields["status of Plan"]
        XCTAssertTrue(field.waitForExistence(timeout: 5), "the cell opened a field")
        field.typeText("done\r")
        XCTAssertTrue(try file(app, "Plan.md", holds: plan.replacingOccurrences(of: "status: draft", with: "status: done")), "the cell wrote that one key")
        XCTAssertTrue(page.buttons["status of Plan"].waitForExistence(timeout: 5), "the table drew again")
        app.typeKey("z", modifierFlags: .command)
        XCTAssertTrue(try file(app, "Plan.md", holds: plan), "Undo put Plan's bytes back")
        XCTAssertTrue(try file(app, "Work.md", holds: work), "the base's own note never changed")
    }
}
