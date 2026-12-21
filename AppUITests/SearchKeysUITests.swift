import AppKit
import XCTest

/// The search field's keys in the real app: ↑ ↓, Enter, ⌘Enter, the Create row, Esc and ⌘L.
final class SearchKeysUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    private let notes: [(path: String, text: String, modified: Date)] = [
        (path: "Apple.md", text: "apple pie\n", modified: Date()),
        (path: "Apricot.md", text: "apricot jam\n", modified: Date(timeIntervalSinceNow: -3600)),
    ]

    /// Opens the panel and waits for the most recent note, Apple, in the editor.
    @MainActor
    private func openPanel(_ app: XCUIApplication) -> XCUIElement {
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        XCTAssertTrue(shows(editor, "apple pie"), "Apple.md opened")
        return editor
    }

    @MainActor
    private func shows(_ element: XCUIElement, _ text: String, timeout: TimeInterval = 5) -> Bool {
        let predicate = NSPredicate(format: "value CONTAINS %@", text)
        return XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: predicate, object: element)], timeout: timeout) == .completed
    }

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

    @MainActor
    func testDownAndUpMoveTheListAndShowEachNote() throws {
        let app = try launchMargin(notes: notes)
        let editor = openPanel(app)
        app.typeText("ap")
        app.typeKey(.downArrow, modifierFlags: [])
        XCTAssertTrue(shows(editor, "apricot jam"), "↓ shows the next note")
        app.typeKey(.upArrow, modifierFlags: [])
        XCTAssertTrue(shows(editor, "apple pie"), "↑ shows the one before")
    }

    /// U9: a key typed in the list goes to the search field, and the first match is highlighted.
    @MainActor
    func testTypingInTheListMovesToTheSearchFieldWithTheMatchSelected() throws {
        let app = try launchMargin(notes: [
            (path: "Plan.md", text: "plan\n", modified: Date()),
            (path: "Groceries.md", text: "milk\n", modified: Date(timeIntervalSinceNow: -3600)),
        ])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let rows = app.tables["NoteList"].noteRows
        rows.element(boundBy: 0).click()
        app.typeText("gro")
        let search = app.searchFields["SearchField"]
        let typed = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in search.value as? String == "gro" }, object: nil)
        XCTAssertEqual(XCTWaiter().wait(for: [typed], timeout: 5), .completed, "the keys reached the search field: \(search.value ?? "nil")")
        let filtered = XCTNSPredicateExpectation(predicate: NSPredicate(format: "count == 1"), object: rows)
        XCTAssertEqual(XCTWaiter().wait(for: [filtered], timeout: 5), .completed, "only Groceries matches")
        XCTAssertTrue(rows.firstMatch.staticTexts["Groceries"].exists, "and it is Groceries")
        XCTAssertTrue(rows.firstMatch.isSelected, "selected, so Return's target shows")
    }

    @MainActor
    func testEnterMovesFocusIntoTheEditor() throws {
        let app = try launchMargin(notes: notes)
        let editor = openPanel(app)
        app.typeKey(.return, modifierFlags: [])
        app.typeText("X")
        XCTAssertTrue(shows(editor, "Xapple pie"), "typing after Enter lands in the note")
        XCTAssertTrue(try file(app, "Apple.md", holds: "Xapple pie\n"), "and is saved")
    }

    @MainActor
    func testCommandEnterCreatesANoteFromTheSearchEvenWhenNotesMatch() throws {
        let app = try launchMargin(notes: notes)
        let editor = openPanel(app)
        app.typeText("ap")
        app.typeKey(.return, modifierFlags: .command)
        XCTAssertTrue(try file(app, "ap.md", holds: ""), "ap.md exists, empty")
        app.typeText("Z")
        XCTAssertTrue(shows(editor, "Z"))
        XCTAssertTrue(try file(app, "ap.md", holds: "Z"), "the new note has focus and saves")
    }

    @MainActor
    func testEnterOnTheCreateRowCreatesTheNote() throws {
        let app = try launchMargin(notes: notes)
        _ = openPanel(app)
        app.typeText("Brand new")
        app.typeKey(.downArrow, modifierFlags: [])
        app.typeKey(.return, modifierFlags: [])
        XCTAssertTrue(try file(app, "Brand new.md", holds: ""), "the Create row made Brand new.md")
    }

    @MainActor
    func testCommandNNamesANewNoteAndPutsTheCursorInIt() throws {
        let app = try launchMargin(notes: notes)
        let editor = openPanel(app)
        let search = app.searchFields["SearchField"]
        app.typeKey("n", modifierFlags: .command)
        XCTAssertEqual(search.placeholderValue, "Title for new note")
        app.typeText("Apple")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertTrue(try file(app, "Apple 2.md", holds: ""), "Apple is taken, so the new note is Apple 2.md, empty")
        app.typeText("crust")
        XCTAssertTrue(shows(editor, "crust"))
        XCTAssertTrue(try file(app, "Apple 2.md", holds: "crust"), "the cursor is in the new note")
        XCTAssertEqual(search.placeholderValue, "Search or create a note")
    }

    /// U9: AppKit only emphasizes the selection in a key window with the table first responder, so
    /// this reads the real panel's pixels in the row's empty corner before and after the click.
    @MainActor
    func testAClickedRowTakesTheFocusedFill() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let row = app.tables["NoteList"].noteRows.element(boundBy: 0)
        XCTAssertTrue(row.waitForExistence(timeout: 5), "the note has a row")
        let panel = app.panel.frame
        let spot = CGPoint(x: row.frame.maxX - 8 - panel.minX, y: row.frame.maxY - 8 - panel.minY)
        let brightness = { () throws -> CGFloat in
            let image = try XCTUnwrap(NSBitmapImageRep(data: app.panel.screenshot().pngRepresentation))
            let scale = CGFloat(image.pixelsWide) / panel.width
            let color = try XCTUnwrap(image.colorAt(x: Int(spot.x * scale), y: Int(spot.y * scale))?.usingColorSpace(.deviceRGB))
            return color.brightnessComponent
        }
        let searching = try brightness()
        row.click()
        let moved = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in (try? brightness()).map { abs($0 - searching) > 0.015 } ?? false }, object: nil)
        XCTAssertEqual(XCTWaiter().wait(for: [moved], timeout: 3), .completed, "the row's fill changed from \(searching) to \(String(describing: try? brightness()))")
    }

    @MainActor
    func testNewNoteInTheStatusMenuOpensThePanelForATitleAndCleansIt() throws {
        let app = try launchMargin(notes: notes)
        app.statusItems["MarginStatusItem"].rightClick()
        // The hidden main menu has a New Note item too, so the query stays inside the status item.
        let item = app.statusItems["MarginStatusItem"].descendants(matching: .menuItem)["New Note"]
        XCTAssertTrue(item.waitForExistence(timeout: 5), "the status menu offers New Note")
        item.click()
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "New Note opened the panel")
        XCTAssertEqual(app.searchFields["SearchField"].placeholderValue, "Title for new note")
        app.typeText("Trip: plans/ideas")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertTrue(try file(app, "Trip- plans-ideas.md", holds: ""), "/ and : became -")
    }

    @MainActor
    func testEscClearsTheSearchAndLeavesTheWindowOpen() throws {
        let app = try launchMargin(notes: notes)
        _ = openPanel(app)
        let search = app.searchFields["SearchField"]
        app.typeText("ap")
        XCTAssertEqual(search.value as? String, "ap")
        app.typeKey(.escape, modifierFlags: [])
        XCTAssertNotEqual(search.value as? String, "ap", "the first Esc clears the search")
        XCTAssertTrue(app.panel.exists, "and leaves the panel open")
        app.typeKey(.escape, modifierFlags: [])
        sleep(1)
        XCTAssertTrue(app.panel.exists, "the second Esc leaves the window open (M40.1)")
    }

    @MainActor
    func testCommandLFocusesTheSearchField() throws {
        let app = try launchMargin(notes: notes)
        let editor = openPanel(app)
        app.typeKey(.return, modifierFlags: [])
        app.typeText("X")
        XCTAssertTrue(shows(editor, "Xapple"), "focus is in the editor")
        app.typeKey("l", modifierFlags: .command)
        app.typeText("q")
        XCTAssertEqual(app.searchFields["SearchField"].value as? String, "q", "⌘L moved the caret to the search field")
    }
}
