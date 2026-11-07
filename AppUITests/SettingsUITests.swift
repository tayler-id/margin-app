import SQLite3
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
        let rows = app.tables["NoteList"].noteRows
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

    /// U19: the window-only shots M12.14 looks at, in both appearances.
    @MainActor
    func testSettingsInBothAppearances() throws {
        for appearance in ["light", "dark"] {
            let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())], arguments: ["-MarginAppearance", appearance])
            app.send("margin://toggle")
            XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
            let settings = openSettings(app)
            let shot = XCTAttachment(screenshot: settings.screenshot())
            shot.name = "settings-\(appearance)"
            shot.lifetime = .keepAlways
            add(shot)
            app.terminate()
        }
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
        settings.descendants(matching: .any)["LimitLineWidth"].firstMatch.click()
        let width = settings.descendants(matching: .any)["LineWidth"].firstMatch
        for _ in 0..<6 { width.descendants(matching: .incrementArrow).firstMatch.exists ? width.descendants(matching: .decrementArrow).firstMatch.click() : width.typeKey(.downArrow, modifierFlags: []) }
        backToThePanel(app, from: settings)
        let after = app.panel.screenshot()
        for (name, shot) in [("system full width", before), ("monospaced narrower", after)] {
            let attachment = XCTAttachment(screenshot: shot)
            attachment.name = name
            attachment.lifetime = .keepAlways
            add(attachment)
        }
        XCTAssertNotEqual(before.pngRepresentation, after.pngRepresentation, "the panel looks different")
    }

    /// SPEC "Commands": the Shortcuts tab rebinds Bold, and the new key formats in the editor.
    @MainActor
    func testRebindingBoldInSettingsChangesTheKeyInTheEditor() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "word\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let settings = openSettings(app)
        settings.radioButtons["Shortcuts"].click()
        let field = settings.descendants(matching: .any)["Shortcut-editor.bold"].firstMatch
        XCTAssertTrue(field.waitForExistence(timeout: 5), "the Bold row is there")
        field.click()
        app.typeKey("j", modifierFlags: .command)
        backToThePanel(app, from: settings)
        app.typeKey(XCUIKeyboardKey.tab.rawValue, modifierFlags: [])
        app.typeKey("a", modifierFlags: .command)
        app.typeKey("j", modifierFlags: .command)
        XCTAssertTrue(app.staticTexts["**word**"].waitForExistence(timeout: 5) || app.panel.descendants(matching: .any).matching(NSPredicate(format: "value CONTAINS '**word**'")).firstMatch.waitForExistence(timeout: 5), "the new key formats the note")
    }

    /// SPEC "AI": each choice turns on from the AI tab, and Claude asks for a key that stays out of the window.
    @MainActor
    func testEachAIChoiceTurnsOn() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "word\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let settings = openSettings(app)
        settings.radioButtons["AI"].click()
        let choice = settings.descendants(matching: .any)["AIChoice"].firstMatch
        XCTAssertTrue(choice.waitForExistence(timeout: 5), "the AI tab shows the choice")
        choice.click()
        settings.menuItems["On this Mac"].click()
        XCTAssertTrue(settings.descendants(matching: .any)["AISentence"].firstMatch.waitForExistence(timeout: 5), "On this Mac says what it needs or where the text stays")
        choice.click()
        settings.menuItems["Claude"].click()
        XCTAssertTrue(settings.descendants(matching: .any)["AIKey"].firstMatch.waitForExistence(timeout: 5), "Claude asks for a key")
        XCTAssertTrue(settings.descendants(matching: .any)["ClaudeModel"].firstMatch.exists, "Claude offers a model")
        choice.click()
        settings.menuItems["Off"].click()
        XCTAssertTrue(settings.descendants(matching: .any)["AIKey"].firstMatch.waitForNonExistence(timeout: 5), "Off hides it")
    }

    /// SPEC "Agents": the switch starts off, turns on from the Agents tab, and the setup and the warning are there.
    @MainActor
    func testTheAgentsPaneTurnsOn() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "word\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let settings = openSettings(app)
        settings.radioButtons["Agents"].click()
        let toggle = settings.descendants(matching: .any)["AgentsOn"].firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 5), "the Agents tab shows the switch")
        XCTAssertEqual(toggle.value as? Int, 0, "Agents starts off")
        toggle.click()
        XCTAssertEqual(toggle.value as? Int, 1, "the switch turned on")
        XCTAssertFalse(settings.descendants(matching: .any)["AgentsProblem"].firstMatch.exists, "the socket opened")
        XCTAssertTrue(settings.descendants(matching: .any)["CopySetup-Claude Code"].firstMatch.exists, "the setup is there")
        XCTAssertTrue(settings.descendants(matching: .any)["AgentsNotALock"].firstMatch.exists, "the warning is there")
    }

    /// SPEC "Databases": a SQLite connection is added from the Databases tab, and Test reaches the file.
    @MainActor
    func testADatabaseConnectionIsAddedAndTested() throws {
        let path = NSTemporaryDirectory() + "margin-e2e-\(UUID().uuidString.prefix(8)).db"
        var db: OpaquePointer?
        XCTAssertEqual(sqlite3_open(path, &db), SQLITE_OK)
        sqlite3_exec(db, "CREATE TABLE t (a int)", nil, nil, nil)
        sqlite3_close(db)
        addTeardownBlock { try? FileManager.default.removeItem(atPath: path) }
        let app = try launchMargin(notes: [(path: "Plan.md", text: "word\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let settings = openSettings(app)
        settings.radioButtons["Databases"].click()
        let add = settings.descendants(matching: .any)["AddConnection"].firstMatch
        XCTAssertTrue(add.waitForExistence(timeout: 5), "the Databases tab shows Add")
        add.click()
        let name = settings.descendants(matching: .any)["ConnectionName"].firstMatch
        XCTAssertTrue(name.waitForExistence(timeout: 5), "the editor opened")
        name.click()
        name.typeText("local")
        let file = settings.descendants(matching: .any)["ConnectionFile"].firstMatch
        file.click()
        file.typeText(path)
        settings.descendants(matching: .any)["TestConnection"].firstMatch.click()
        let result = settings.descendants(matching: .any)["ConnectionResult"].firstMatch
        XCTAssertTrue(result.waitForExistence(timeout: 5), "Test answered")
        XCTAssertEqual(result.value as? String, "Connected.")
        settings.descendants(matching: .any)["SaveConnection"].firstMatch.click()
        XCTAssertTrue(settings.descendants(matching: .any)["Connection-local"].firstMatch.waitForExistence(timeout: 5), "the list shows it")
    }

    /// ⌘+ in the panel shows in Settings at once, even with Settings already open behind it.
    @MainActor
    func testTheTextSizeKeysShowInSettings() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let settings = openSettings(app)
        XCTAssertTrue(settings.staticTexts["15 pt"].waitForExistence(timeout: 5), "Settings shows the starting size")
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "the panel opened over Settings")
        app.panel.typeKey("=", modifierFlags: .command)
        XCTAssertTrue(settings.staticTexts["16 pt"].waitForExistence(timeout: 5), "Settings shows the size ⌘+ set")
    }

    /// U19: Show in Finder sits beside Choose…. -MarginFinderLog stands in for Finder.
    @MainActor
    func testShowInFinderOpensTheNotesFolder() throws {
        let log = FileManager.default.temporaryDirectory.appendingPathComponent("MarginFinder-\(UUID().uuidString).txt")
        addTeardownBlock { try? FileManager.default.removeItem(at: log) }
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())], arguments: ["-MarginFinderLog", log.path])
        let root = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).resolvingSymlinksInPath().path
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let settings = openSettings(app)
        settings.buttons["ShowNotesFolder"].click()
        let logged = { (try? String(contentsOf: log, encoding: .utf8))?.split(separator: "\n").map { URL(fileURLWithPath: String($0)).resolvingSymlinksInPath().path } ?? [] }
        let shown = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in logged() == [root] }, object: nil)
        XCTAssertEqual(XCTWaiter().wait(for: [shown], timeout: 5), .completed, "Finder was asked for the notes folder: \(logged())")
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
        XCTAssertEqual(app.tables["NoteList"].noteRows.count, 1, "only Plan before")
        let settings = openSettings(app)
        settings.checkBoxes["Extension-txt"].click()
        backToThePanel(app, from: settings)
        let listed = XCTNSPredicateExpectation(predicate: NSPredicate(format: "count == 2"), object: app.tables["NoteList"].noteRows)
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
