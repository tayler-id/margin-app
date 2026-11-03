import XCTest

/// The Settings window, in the real app.
final class SettingsUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    /// ⌘, shows the notes folder, and Choose… switches the list to another folder.
    @MainActor
    func testCommandCommaShowsTheNotesFolderAndChooseSwitchesToAnother() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        let root = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last))
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        try Data("gamma\n".utf8).write(to: other.appendingPathComponent("Gamma.md"))

        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        app.typeKey(",", modifierFlags: .command)
        let settings = app.windows["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5), "⌘, opened Settings")
        let path = settings.staticTexts["NotesFolderPath"]
        XCTAssertTrue(path.waitForExistence(timeout: 5))
        XCTAssertTrue((path.value as? String ?? path.label).hasSuffix(root.lastPathComponent), "Settings shows the notes folder")

        settings.buttons["ChooseNotesFolder"].click()
        // Margin's own panel also reads as a dialog, so the open panel is found by its button.
        let use = app.buttons["Use Folder"]
        XCTAssertTrue(use.waitForExistence(timeout: 5), "the open panel appeared")
        app.typeKey("g", modifierFlags: [.command, .shift])
        app.typeText(other.path + "\n")
        use.click()

        let switched = NSPredicate { _, _ in (path.value as? String ?? path.label).hasSuffix(other.lastPathComponent) }
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: switched, object: nil)], timeout: 5), .completed, "Settings shows the new folder")
        if !app.panel.exists { app.send("margin://toggle") }
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "the panel is open")
        let rows = app.tables["NoteList"].tableRows
        let listed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "count == 1"), object: rows)
        XCTAssertEqual(XCTWaiter().wait(for: [listed], timeout: 5), .completed, "the list holds the new folder's one note")
        XCTAssertTrue(rows.firstMatch.staticTexts["Gamma"].exists, "and it is Gamma")
    }

    /// Opens Settings over the open panel and returns the window.
    @MainActor
    private func openSettings(_ app: XCUIApplication) -> XCUIElement {
        app.typeKey(",", modifierFlags: .command)
        let settings = app.windows["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5), "⌘, opened Settings")
        return settings
    }

    /// Closes Settings and opens the panel again.
    @MainActor
    private func backToThePanel(_ app: XCUIApplication, from settings: XCUIElement) {
        settings.typeKey("w", modifierFlags: .command)
        XCTAssertTrue(settings.waitForNonExistence(timeout: 5), "Settings closed")
        if !app.panel.exists { app.send("margin://toggle") }
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "the panel is open")
    }

    /// Line numbers and the default flavor reach the open note as soon as Settings changes them.
    /// CodeMirror hides its gutter from accessibility, so the gutter shows in the screenshots.
    @MainActor
    func testLineNumbersAndTheDefaultFlavorReachTheOpenNote() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "==marked==\nsecond line\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        app.typeKey("2", modifierFlags: .command)
        XCTAssertTrue(app.panel.exists, "the panel is still open after ⌘2")
        let page = app.panel.webViews.firstMatch
        let literal = page.staticTexts.matching(NSPredicate(format: "value CONTAINS '==marked==' OR label CONTAINS '==marked=='"))
        XCTAssertTrue(page.staticTexts.matching(NSPredicate(format: "value CONTAINS 'marked' OR label CONTAINS 'marked'")).firstMatch.waitForExistence(timeout: 5), "the preview shows the note")
        XCTAssertEqual(literal.count, 0, "All renders ==marked== as a highlight")
        let before = app.panel.screenshot()

        let settings = openSettings(app)
        settings.descendants(matching: .any)["LineNumbers"].firstMatch.click()
        settings.popUpButtons["DefaultFlavor"].click()
        settings.menuItems["CommonMark"].click()
        backToThePanel(app, from: settings)
        XCTAssertTrue(literal.firstMatch.waitForExistence(timeout: 5), "CommonMark leaves ==marked== as text in the preview")
        let after = app.panel.screenshot()
        for (name, shot) in [("All, no line numbers", before), ("CommonMark, line numbers", after)] {
            let attachment = XCTAttachment(screenshot: shot)
            attachment.name = name
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        XCTAssertNotEqual(before.pngRepresentation, after.pngRepresentation, "the panel looks different")
    }

    /// The monospaced font and a narrower line width change what the panel shows.
    @MainActor
    func testTheFontAndLineWidthChangeThePanel() throws {
        let words = Array(repeating: "Margin keeps every note as a plain Markdown file in a folder.", count: 6).joined(separator: " ")
        let app = try launchMargin(notes: [(path: "Plan.md", text: words + "\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let before = app.panel.screenshot()
        let settings = openSettings(app)
        settings.popUpButtons["FontFamily"].click()
        settings.menuItems["Monospaced"].click()
        let width = settings.descendants(matching: .any)["LineWidth"].firstMatch
        for _ in 0..<6 { width.descendants(matching: .incrementArrow).firstMatch.exists ? width.descendants(matching: .decrementArrow).firstMatch.click() : width.typeKey(.downArrow, modifierFlags: []) }
        backToThePanel(app, from: settings)
        let after = app.panel.screenshot()
        for (name, shot) in [("system 72", before), ("monospaced narrower", after)] {
            let attachment = XCTAttachment(screenshot: shot)
            attachment.name = name
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        XCTAssertNotEqual(before.pngRepresentation, after.pngRepresentation, "the panel looks different")
    }

    /// ⌘+ in the panel shows in Settings at once, even with Settings already open behind it.
    @MainActor
    func testTheTextSizeKeysShowInSettings() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let settings = openSettings(app)
        XCTAssertTrue(settings.staticTexts["14 pt"].waitForExistence(timeout: 5), "Settings shows the starting size")
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "the panel opened over Settings")
        app.panel.typeKey("=", modifierFlags: .command)
        XCTAssertTrue(settings.staticTexts["15 pt"].waitForExistence(timeout: 5), "Settings shows the size ⌘+ set")
    }

    /// Turning on .txt lists a text note at once.
    @MainActor
    func testTurningOnTxtListsATextNote() throws {
        let app = try launchMargin(notes: [
            (path: "Plan.md", text: "plan\n", modified: Date()),
            (path: "Todo.txt", text: "todo\n", modified: Date(timeIntervalSinceNow: -60)),
        ])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        XCTAssertEqual(app.tables["NoteList"].tableRows.count, 1, "only Plan before")
        let settings = openSettings(app)
        settings.checkBoxes["Extension-txt"].click()
        backToThePanel(app, from: settings)
        let listed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "count == 2"), object: app.tables["NoteList"].tableRows)
        XCTAssertEqual(XCTWaiter().wait(for: [listed], timeout: 5), .completed, "Plan and Todo")
    }

    /// A window-only screenshot of Settings with the attachments field focused, for M8.8's check
    /// that focus shows no accent ring.
    @MainActor
    func testSettingsShowsFocusWithoutARing() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let settings = openSettings(app)
        settings.textFields["AttachmentsFolder"].click()
        let shot = XCTAttachment(screenshot: settings.screenshot())
        shot.name = "settings-focused"
        shot.lifetime = .keepAlways
        add(shot)
        let panelShot = XCTAttachment(screenshot: { () -> XCUIScreenshot in
            settings.typeKey("w", modifierFlags: .command)
            app.send("margin://toggle")
            _ = app.panel.waitForExistence(timeout: 5)
            return app.panel.screenshot()
        }())
        panelShot.name = "panel-search-focused"
        panelShot.lifetime = .keepAlways
        add(panelShot)
    }
}
