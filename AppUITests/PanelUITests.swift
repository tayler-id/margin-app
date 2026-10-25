import AppKit
import XCTest

final class PanelUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    private func launch() throws -> XCUIApplication {
        let saved = NSPasteboard.general.string(forType: .string)
        addTeardownBlock { @MainActor in
            NSPasteboard.general.clearContents()
            if let saved { NSPasteboard.general.setString(saved, forType: .string) }
        }
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("MarginUITests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        let app = XCUIApplication()
        app.launchArguments = ["-MarginNotesRoot", root.path]
        app.launch()
        addTeardownBlock { @MainActor in app.terminate() }
        XCTAssertTrue(app.statusItems["MarginStatusItem"].waitForExistence(timeout: 5), "status item exists")
        return app
    }

    @MainActor
    private func openPanel(_ app: XCUIApplication) {
        app.statusItems["MarginStatusItem"].click()
        XCTAssertTrue(app.windows["MarginPanel"].waitForExistence(timeout: 2), "panel opened")
    }

    @MainActor
    func testStatusItemTogglesPanel() throws {
        let app = try launch()
        let statusItem = app.statusItems["MarginStatusItem"]
        let panel = app.windows["MarginPanel"]
        XCTAssertFalse(panel.exists, "panel starts hidden")
        openPanel(app)
        app.typeText("focus")
        XCTAssertEqual(app.searchFields["SearchField"].value as? String, "focus", "search field has focus when the panel opens")
        statusItem.click()
        XCTAssertTrue(panel.waitForNonExistence(timeout: 2), "second click closes the panel")
        statusItem.click()
        XCTAssertTrue(panel.waitForExistence(timeout: 2), "third click opens it again")
    }

    @MainActor
    func testToggleURLTogglesPanel() throws {
        let app = try launch()
        let panel = app.windows["MarginPanel"]
        let toggle = try XCTUnwrap(URL(string: "margin://toggle"))
        app.open(toggle)
        XCTAssertTrue(panel.waitForExistence(timeout: 2), "margin://toggle opens the panel")
        app.open(toggle)
        XCTAssertTrue(panel.waitForNonExistence(timeout: 2), "margin://toggle closes the panel")
    }

    @MainActor
    func testEditShortcutsInSearchField() throws {
        let app = try launch()
        openPanel(app)
        let field = app.searchFields["SearchField"]
        field.typeText("alpha")
        field.typeKey("a", modifierFlags: .command)
        field.typeText("beta")
        XCTAssertEqual(field.value as? String, "beta", "⌘A selects all")

        field.typeKey("a", modifierFlags: .command)
        field.typeKey("c", modifierFlags: .command)
        field.typeKey(.rightArrow, modifierFlags: [])
        field.typeText(" ")
        field.typeKey("v", modifierFlags: .command)
        XCTAssertEqual(field.value as? String, "beta beta", "⌘C then ⌘V pastes")

        field.typeKey("a", modifierFlags: .command)
        field.typeKey("x", modifierFlags: .command)
        XCTAssertEqual(field.value as? String ?? "", "", "⌘X cuts")
        field.typeKey("v", modifierFlags: .command)
        XCTAssertEqual(field.value as? String, "beta beta", "⌘V pastes what ⌘X cut")

        field.typeKey("z", modifierFlags: .command)
        XCTAssertEqual(field.value as? String ?? "", "", "⌘Z undoes the paste")
        field.typeKey("z", modifierFlags: [.command, .shift])
        XCTAssertEqual(field.value as? String, "beta beta", "⇧⌘Z redoes it")
    }
}
