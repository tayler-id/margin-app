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

    /// Keeps a shot of the panel's frame on screen under `name`, for a failure to show.
    @MainActor
    private func keepPanel(_ app: XCUIApplication, _ name: String) {
        let shot = XCTAttachment(screenshot: app.panel.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
    }

    /// SPEC "AI": a file in `.margin/commands/` runs through the real folder, bridge and provider seam.
    @MainActor
    func testASavedCommandRunsFromThePalette() throws {
        let command = Data("# Make a Haiku\n\nTurn this into a haiku.\n".utf8)
        let app = try launchMargin(
            // Lowercase words, since a capitalized word the reply drops reads as a changed name,
            // which Accept All leaves for the user.
            notes: [(path: "Plan.md", text: "some words\n", modified: Date())],
            arguments: ["-MarginAIReply", "short words"],
            files: [(path: ".margin/commands/Haiku.md", data: command)]
        )
        let root = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last))
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        app.noteRows.firstMatch.click()
        app.typeKey("p", modifierFlags: [.command, .shift])
        let field = app.comboBoxes["Command"]
        XCTAssertTrue(field.waitForExistence(timeout: 5), "the palette opened")
        app.typeText("Make a Haiku")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertTrue(app.buttons["Accept All"].waitForExistence(timeout: 5), "the reply came back as a proposal")
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Plan.md"), encoding: .utf8), "some words\n", "nothing changes before Accept")
        keepPanel(app, "saved-command-proposal")
        app.buttons["Accept All"].click()
        XCTAssertEqual(try text(of: "Plan.md", in: app, after: "some words\n"), "short words\n", "the note holds the reply")
    }

    /// M25.7: an AI command's reply is a proposal over the note, and Discard leaves the note as it was.
    /// The shots are the box's `ai-review` in each appearance.
    @MainActor
    func testAnAICommandsReplyIsAProposalThatDiscardLeavesUnapplied() throws {
        for appearance in ["light", "dark"] {
            let app = try launchMargin(notes: [(path: "Plan.md", text: "some words here\n", modified: Date())], arguments: ["-MarginAIReply", "some better words here", "-MarginAppearance", appearance])
            let root = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last))
            app.send("margin://toggle")
            XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
            app.noteRows.firstMatch.click()
            app.typeKey("p", modifierFlags: [.command, .shift])
            XCTAssertTrue(app.comboBoxes["Command"].waitForExistence(timeout: 5), "the palette opened")
            app.typeText("Fix Grammar")
            XCTAssertTrue(app.staticTexts["Fix Grammar"].waitForExistence(timeout: 5), "the palette lists the command")
            app.typeKey(.return, modifierFlags: [])
            XCTAssertTrue(app.buttons["Accept All"].waitForExistence(timeout: 5), "the reply came back as a proposal")
            XCTAssertTrue(app.buttons["Discard"].exists, "with Discard beside Accept All")
            keepPanel(app, "ai-review-\(appearance)")
            app.buttons["Discard"].click()
            XCTAssertTrue(app.buttons["Accept All"].waitForNonExistence(timeout: 5), "Discard closed the proposal")
            XCTAssertEqual(try String(contentsOf: root.appendingPathComponent("Plan.md"), encoding: .utf8), "some words here\n", "and the note is as it was")
            app.terminate()
        }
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
        app.typeKey("p", modifierFlags: [.command, .shift])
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
        // One changed line in each note.
        app.buttons["Apply 2 changes"].click()
        XCTAssertTrue(app.buttons["Undo"].waitForExistence(timeout: 5), "the set was applied")
        XCTAssertEqual(try read("A.md"), "same reply\n")
        XCTAssertEqual(try read("B.md"), "same reply\n")
        app.buttons["Undo"].click()
        XCTAssertTrue(app.staticTexts["Restored 2 notes."].waitForExistence(timeout: 5), "the set was undone")
        XCTAssertEqual(try read("A.md"), "first text\n")
        XCTAssertEqual(try read("B.md"), "second text\n")
    }

    /// M18.4: New Note from Template in the palette lists the templates, the search field asks for
    /// the new note's title, and the note is written from the template with its title filled.
    @MainActor
    func testNewNoteFromTemplateMakesANoteThatStartsFromTheTemplate() throws {
        let template = Data("# $TITLE retro\n\n${1:What went well}\n".utf8)
        let app = try launchMargin(notes: [(path: "Plan.md", text: "Words\n", modified: Date())], files: [(path: ".margin/templates/Retro.md", data: template)])
        let root = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last))
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        app.noteRows.firstMatch.click()
        app.typeKey("p", modifierFlags: [.command, .shift])
        let field = app.comboBoxes["Command"]
        XCTAssertTrue(field.waitForExistence(timeout: 5), "the palette opened")
        app.typeText("from template")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertTrue(app.staticTexts["New Retro"].waitForExistence(timeout: 5), "the palette lists the folder's template")
        keepPanel(app, "template-list")
        app.typeText("retro")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertFalse(field.waitForExistence(timeout: 1), "the palette closed")
        app.typeText("Sprint 12")
        app.typeKey(.return, modifierFlags: [])
        app.typeText("Fast builds")
        let note = root.appendingPathComponent("Sprint 12.md")
        let wanted = "# Sprint 12 retro\n\nFast builds\n"
        let deadline = Date(timeIntervalSinceNow: 5)
        while Date() < deadline, (try? String(contentsOf: note, encoding: .utf8)) != wanted { RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1)) }
        keepPanel(app, "template-note")
        XCTAssertEqual(try String(contentsOf: note, encoding: .utf8), wanted, "the note starts from the template, and typing took its first field's place")
    }
}
