import XCTest

/// ⌘⌫ in the real app: from the search field or the list it moves the note to the Trash, with an
/// Undo toast and ⌘Z; in the editor it deletes to the start of the line.
final class TrashUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    private let notes: [(path: String, text: String, modified: Date)] = [
        (path: "Apple.md", text: "apple pie\n", modified: Date()),
        (path: "Apricot.md", text: "apricot jam\n", modified: Date(timeIntervalSinceNow: -3600)),
    ]

    /// Polls the notes folder until `name` holds `text`, or is gone when `text` is nil.
    @MainActor
    private func file(_ app: XCUIApplication, _ name: String, holds text: String?, timeout: TimeInterval = 5) throws -> Bool {
        let url = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent(name)
        let deadline = Date(timeIntervalSinceNow: timeout)
        while Date() < deadline {
            if (try? Data(contentsOf: url)).map({ String(decoding: $0, as: UTF8.self) }) == text { return true }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
        }
        return false
    }

    @MainActor
    private func openPanel(_ app: XCUIApplication) -> XCUIElement {
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        let shown = XCTNSPredicateExpectation(predicate: NSPredicate(format: "value CONTAINS 'apple pie'"), object: editor)
        XCTAssertEqual(XCTWaiter().wait(for: [shown], timeout: 5), .completed, "Apple.md opened")
        return editor
    }

    @MainActor
    func testCommandDeleteInTheSearchFieldTrashesTheNoteAndUndoBringsItBack() throws {
        let app = try launchMargin(notes: notes)
        _ = openPanel(app)
        app.typeKey(.delete, modifierFlags: .command)
        XCTAssertTrue(try file(app, "Apple.md", holds: nil), "Apple.md left the notes folder")
        let trash = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathExtension("trash")
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: trash.path).filter { $0.hasSuffix("Apple.md") }.count, 1, "and is in the Trash")
        XCTAssertTrue(app.panel.staticTexts["Moved \"Apple\" to Trash"].waitForExistence(timeout: 5), "the toast names the note")
        app.panel.buttons["Undo"].click()
        XCTAssertTrue(try file(app, "Apple.md", holds: "apple pie\n"), "Undo put it back")
    }

    /// M3-P2-5: with the open note left out of the list by a search and no row selected, ⌘⌫
    /// moved the open note to the Trash, which was nowhere on screen. A search that finds a note
    /// chooses its row, so the search here finds none.
    @MainActor
    func testCommandDeleteWithTheOpenNoteSearchedOutOfTheListLeavesItAlone() throws {
        let app = try launchMargin(notes: notes)
        _ = openPanel(app)
        app.typeText("zebra")
        let rows = app.tables["NoteList"].noteRows
        let emptied = XCTNSPredicateExpectation(predicate: NSPredicate(format: "count == 0"), object: rows)
        XCTAssertEqual(XCTWaiter().wait(for: [emptied], timeout: 5), .completed, "the search leaves no note in the list")
        app.typeKey(.delete, modifierFlags: .command)
        XCTAssertFalse(try file(app, "Apple.md", holds: nil, timeout: 2), "the open note stayed in the folder")
        XCTAssertTrue(try file(app, "Apricot.md", holds: "apricot jam\n"), "and so did the other note")
    }

    @MainActor
    func testCommandZInTheListBringsTheTrashedNoteBack() throws {
        let app = try launchMargin(notes: notes)
        _ = openPanel(app)
        app.tables["NoteList"].noteRows.element(boundBy: 1).click()
        app.typeKey(.delete, modifierFlags: .command)
        XCTAssertTrue(try file(app, "Apricot.md", holds: nil), "the selected note went to the Trash")
        app.typeKey("z", modifierFlags: .command)
        XCTAssertTrue(try file(app, "Apricot.md", holds: "apricot jam\n"), "⌘Z in the list restored it")
    }

    @MainActor
    func testCommandDeleteInThePreviewLeavesTheNoteAlone() throws {
        let app = try launchMargin(notes: notes)
        _ = openPanel(app)
        app.typeKey("3", modifierFlags: .command)
        let preview = app.webViews.firstMatch.staticTexts["apple pie"]
        XCTAssertTrue(preview.waitForExistence(timeout: 5), "the preview shows the note")
        preview.click()
        app.typeKey(.delete, modifierFlags: .command)
        RunLoop.current.run(until: Date(timeIntervalSinceNow: 1))
        XCTAssertTrue(try file(app, "Apple.md", holds: "apple pie\n"), "⌘⌫ with the preview focused moves nothing to the Trash")
        XCTAssertFalse(app.panel.staticTexts["Moved \"Apple\" to Trash"].exists)
    }

    @MainActor
    func testCommandDeleteInTheEditorDeletesToTheStartOfTheLine() throws {
        let app = try launchMargin(notes: notes)
        let editor = openPanel(app)
        app.typeKey(.return, modifierFlags: [])
        app.typeKey(.rightArrow, modifierFlags: .command)
        app.typeKey(.delete, modifierFlags: .command)
        XCTAssertTrue(try file(app, "Apple.md", holds: "\n"), "the line's text is gone and the note stays")
        XCTAssertTrue(editor.exists)
    }
}
