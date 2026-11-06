import XCTest

/// SPEC "Commands". Playwright covers the palette itself, so this runs the half it cannot: a native
/// command from the real menu, reached with the keyboard from the search field.
final class PaletteUITests: XCTestCase {
    @MainActor
    func testThePaletteRunsANativeCommandFromTheSearchField() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "Words\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        XCTAssertTrue(app.noteRows.firstMatch.waitForExistence(timeout: 5), "the list shows the note")
        app.typeKey("p", modifierFlags: [.command, .shift])
        let field = app.comboBoxes["Command"]
        XCTAssertTrue(field.waitForExistence(timeout: 5), "the palette opened")
        app.typeText("show or hide")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertFalse(field.waitForExistence(timeout: 1), "the palette closed")
        XCTAssertTrue(app.noteRows.firstMatch.waitForNonExistence(timeout: 5), "Show or Hide Note List ran")
    }

    /// SPEC "AI": a file in `.margin/commands/` runs through the real folder, bridge and provider seam.
    @MainActor
    func testASavedCommandRunsFromThePalette() throws {
        let command = Data("# Make a Haiku\n\nTurn this into a haiku.\n".utf8)
        let app = try launchMargin(
            notes: [(path: "Plan.md", text: "Words\n", modified: Date())],
            arguments: ["-MarginAIReply", "Short words"],
            files: [(path: ".margin/commands/Haiku.md", data: command)]
        )
        let root = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last))
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        app.noteRows.firstMatch.click()
        app.typeKey("j", modifierFlags: .command)
        let field = app.comboBoxes["Command"]
        XCTAssertTrue(field.waitForExistence(timeout: 5), "the palette opened")
        app.typeText("Make a Haiku")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertTrue(app.buttons["Accept All"].waitForExistence(timeout: 5), "the reply came back as a proposal")
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Plan.md"), encoding: .utf8), "Words\n", "nothing changes before Accept")
        app.buttons["Accept All"].click()
        let written = expectation(description: "the note holds the reply")
        Task {
            while (try? String(contentsOf: root.appendingPathComponent("Plan.md"), encoding: .utf8)) != "Short words\n" { try await Task.sleep(for: .milliseconds(100)) }
            written.fulfill()
        }
        wait(for: [written], timeout: 10)
    }

    /// SPEC "AI": one Undo restores every note of a change across notes, through the real store.
    @MainActor
    func testOneUndoRestoresAChangeAcrossNotes() throws {
        let app = try launchMargin(
            notes: [(path: "A.md", text: "first text\n", modified: Date()), (path: "B.md", text: "second text\n", modified: Date())],
            arguments: ["-MarginAIReply", "same reply"]
        )
        let root = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last))
        let read = { (name: String) in try String(contentsOf: root.appendingPathComponent(name), encoding: .utf8) }
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        app.noteRows.firstMatch.click()
        app.typeKey("j", modifierFlags: .command)
        let field = app.comboBoxes["Command"]
        XCTAssertTrue(field.waitForExistence(timeout: 5), "the palette opened")
        app.typeText("Change Across")
        app.typeKey(.return, modifierFlags: [])
        app.typeText("Make these the same")
        app.typeKey(.return, modifierFlags: [])
        for name in ["A.md", "B.md"] {
            let row = app.checkBoxes[name]
            XCTAssertTrue(row.waitForExistence(timeout: 5), "\(name) is listed")
            row.click()
        }
        app.buttons["Review 2 notes"].click()
        XCTAssertTrue(app.buttons["Accept All"].waitForExistence(timeout: 10), "both replies came back")
        XCTAssertEqual(try read("A.md"), "first text\n", "nothing changes before Apply")
        app.buttons["Accept All"].click()
        app.buttons["Apply 4 changes"].click()
        XCTAssertTrue(app.buttons["Undo"].waitForExistence(timeout: 5), "the set was applied")
        XCTAssertEqual(try read("A.md"), "same reply\n")
        XCTAssertEqual(try read("B.md"), "same reply\n")
        app.buttons["Undo"].click()
        XCTAssertTrue(app.staticTexts["Restored 2 notes."].waitForExistence(timeout: 5), "the set was undone")
        XCTAssertEqual(try read("A.md"), "first text\n")
        XCTAssertEqual(try read("B.md"), "second text\n")
    }
}
