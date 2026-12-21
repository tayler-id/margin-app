import XCTest

/// Clicks in the real app's preview: a task checkbox toggles the task on disk, and a wikilink
/// opens the note it names.
final class PreviewClicksUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testATaskCheckboxTogglesTheNoteOnDiskAndAWikilinkOpensItsNote() throws {
        let app = try launchMargin(notes: [
            (path: "Today.md", text: "- [ ] water plants\n\nSee [[Plans]].\n", modified: Date()),
            (path: "Plans.md", text: "# Plans\n\nship it\n", modified: Date(timeIntervalSinceNow: -60)),
        ])
        let root = try XCTUnwrap(app.launchArguments.last)
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        app.typeKey("2", modifierFlags: .command)
        let web = app.webViews.firstMatch
        let preview = web.descendants(matching: .any)["Preview"]
        XCTAssertTrue(preview.waitForExistence(timeout: 5), "⌘2 shows the preview")

        let box = preview.checkBoxes.firstMatch
        XCTAssertTrue(box.waitForExistence(timeout: 5), "the task's checkbox is in the preview")
        box.click()
        let today = URL(fileURLWithPath: root).appendingPathComponent("Today.md")
        let toggled = NSPredicate { _, _ in (try? String(contentsOf: today, encoding: .utf8)) == "- [x] water plants\n\nSee [[Plans]].\n" }
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: toggled, object: nil)], timeout: 5), .completed, "the toggle reached disk")

        preview.links["Plans"].click()
        let editor = web.textViews.firstMatch
        let opened = NSPredicate(format: "value CONTAINS 'ship it'")
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: opened, object: editor)], timeout: 5), .completed, "the wikilink opened Plans.md")
    }
}
