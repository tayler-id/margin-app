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
        // Go to Folder is a sheet on the open panel. Keys typed before its field is up are lost, and
        // Return before the field holds the whole path goes nowhere and leaves the sheet over Use Folder.
        let open = app.dialogs["open-panel"]
        app.typeKey("g", modifierFlags: [.command, .shift])
        let goTo = open.sheets.firstMatch.textFields.firstMatch
        XCTAssertTrue(goTo.waitForExistence(timeout: 5), "Go to Folder opened")
        app.typeText(other.path)
        let held = NSPredicate { _, _ in (goTo.value as? String) == other.path }
        let wait = XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: held, object: nil)], timeout: 5)
        XCTAssertEqual(wait, .completed, "the field holds the whole path")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertTrue(open.sheets.firstMatch.waitForNonExistence(timeout: 5), "Go to Folder closed")
        // The app holds two buttons titled Use Folder while the open panel is up, so the panel's own is asked for by its id.
        open.buttons["OKButton"].click()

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

    /// Keeps a shot of the Settings window in the result bundle under `name`.
    @MainActor
    private func keep(_ settings: XCUIElement, _ name: String) {
        let shot = XCTAttachment(screenshot: settings.screenshot())
        shot.name = name
        shot.lifetime = .keepAlways
        add(shot)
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

    /// M8-P3-7: VoiceOver read "Line width 72 characters" as the stepper's name, with no value it
    /// could change.
    @MainActor
    func testTheLineWidthStepperHasItsNumberAsItsValue() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        let settings = openSettings(app)
        let limit = settings.descendants(matching: .any)["LimitLineWidth"].firstMatch
        XCTAssertTrue(limit.waitForExistence(timeout: 5), "the Limit line width switch")
        if (limit.value as? Int) != 1 { limit.click() }
        let width = settings.descendants(matching: .any)["LineWidth"].firstMatch
        XCTAssertTrue(width.waitForExistence(timeout: 5), "the line width stepper")
        // SwiftUI keeps an NSStepper's number as its value, so the unit is in the name.
        XCTAssertEqual(width.label, "Line width in characters", "the element is \(width.debugDescription)")
        XCTAssertEqual(width.value as? Int, 72, "the element is \(width.debugDescription)")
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
        keep(settings, "settings-shortcuts")
        backToThePanel(app, from: settings)
        // Return opens the selected note and puts focus in the editor.
        app.typeKey(.return, modifierFlags: [])
        app.typeKey("a", modifierFlags: .command)
        app.typeKey("j", modifierFlags: .command)
        // The note's file, since hidden syntax draws no marks and a query over the page's every
        // element outlasts XCTest's snapshot limit.
        XCTAssertEqual(try text(of: "Plan.md", in: app, after: "word\n"), "**word**\n", "the new key formats the note")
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
        keep(settings, "settings-ai")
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
        keep(settings, "settings-agents")
    }

    /// M32.2: the Plugins tab lists the folder's plugins, each off, turns a sound one on, and cannot
    /// turn on one whose manifest does not read.
    @MainActor
    func testThePluginsPaneListsAndTurnsOnAPlugin() throws {
        let manifest = #"{"name": "wordcount", "version": "1.2.0", "main": "main.js", "commands": [{"id": "count", "title": "Count Words"}]}"#
        let app = try launchMargin(notes: [
            (path: "Plan.md", text: "word\n", modified: Date()),
            (path: ".margin/plugins/wordcount/manifest.json", text: manifest, modified: Date()),
            (path: ".margin/plugins/wordcount/main.js", text: "export {};\n", modified: Date()),
            (path: ".margin/plugins/broken/manifest.json", text: "{", modified: Date()),
        ])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let settings = openSettings(app)
        settings.radioButtons["Plugins"].click()
        let toggle = settings.descendants(matching: .any)["Plugin-wordcount"].firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 5), "the Plugins tab lists wordcount")
        XCTAssertEqual(toggle.value as? Int, 0, "a plugin starts off")
        toggle.click()
        XCTAssertEqual(toggle.value as? Int, 1, "the switch turned on")
        XCTAssertFalse(settings.descendants(matching: .any)["Plugin-broken"].firstMatch.isEnabled, "a plugin whose manifest does not read cannot be turned on")
        keep(settings, "settings-plugins")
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
        keep(settings, "settings-databases")
    }

    /// M27.8: PostgreSQL in the connection sheet asks for a server, with 5432 as the port's hint.
    @MainActor
    func testThePostgreSQLConnectionSheetAsksForAServer() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "word\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let settings = openSettings(app)
        settings.radioButtons["Databases"].click()
        let add = settings.descendants(matching: .any)["AddConnection"].firstMatch
        XCTAssertTrue(add.waitForExistence(timeout: 5), "the Databases tab shows Add")
        add.click()
        let engine = settings.descendants(matching: .any)["ConnectionEngine"].firstMatch
        XCTAssertTrue(engine.waitForExistence(timeout: 5), "the editor shows the engine")
        engine.click()
        settings.menuItems["PostgreSQL"].click()
        let port = settings.descendants(matching: .any)["ConnectionPort"].firstMatch
        XCTAssertTrue(port.waitForExistence(timeout: 5), "PostgreSQL asks for a port")
        XCTAssertEqual(port.placeholderValue, "5432")
        for field in ["ConnectionHost", "ConnectionDatabase", "ConnectionUser", "ConnectionPassword", "ConnectionSSH"] {
            XCTAssertTrue(settings.descendants(matching: .any)[field].firstMatch.exists, "PostgreSQL asks for \(field)")
        }
        XCTAssertFalse(settings.descendants(matching: .any)["ConnectionFile"].firstMatch.exists, "a server has no file")
        for control in ["ConnectionPassword", "ConnectionSSH", "TestConnection", "SaveConnection"] {
            XCTAssertTrue(settings.descendants(matching: .any)[control].firstMatch.isHittable, "the sheet shows \(control) without scrolling")
        }
        let sheet = settings.sheets.firstMatch
        keep(sheet.exists ? sheet : settings, "settings-postgres")
        // M27.9: MySQL asks for the same server fields, with its own port.
        engine.click()
        settings.menuItems["MySQL"].click()
        let mysqlPort = NSPredicate(format: "placeholderValue == '3306'")
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: mysqlPort, object: port)], timeout: 5), .completed, "MySQL's port hint is 3306")
        keep(sheet.exists ? sheet : settings, "settings-mysql")
    }

    /// M14.22: the General tab's Math section starts with notation on, automatic places and no
    /// definitions note.
    @MainActor
    func testTheMathSectionShowsItsDefaults() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "word\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let settings = openSettings(app)
        let notation = settings.descendants(matching: .any)["CalcNotation"].firstMatch
        XCTAssertTrue(notation.waitForExistence(timeout: 5), "the General tab holds the Math section")
        for _ in 0..<12 where !notation.isHittable {
            settings.scrollViews.firstMatch.scroll(byDeltaX: 0, deltaY: -120)
        }
        XCTAssertTrue(notation.isHittable, "the Math section scrolled into view")
        XCTAssertEqual(notation.value as? Int, 1, "large answers show as 1.5M")
        XCTAssertEqual(settings.descendants(matching: .any)["CalcPlaces"].firstMatch.value as? String, "Automatic")
        XCTAssertTrue(settings.staticTexts["None"].exists, "no definitions note")
        keep(settings, "settings-math")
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
