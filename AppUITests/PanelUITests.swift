import AppKit
import XCTest

final class PanelUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    private func openPanel(_ app: XCUIApplication) {
        app.statusItems["MarginStatusItem"].click()
        XCTAssertTrue(app.panel.waitForExistence(timeout: 2), "panel opened")
    }

    @MainActor
    func testStatusItemOpensTheWindowAndLeavesItOpen() throws {
        let app = try launchMargin()
        let statusItem = app.statusItems["MarginStatusItem"]
        let panel = app.panel
        XCTAssertFalse(panel.exists, "panel starts hidden")
        openPanel(app)
        app.typeText("focus")
        XCTAssertEqual(app.searchFields["SearchField"].value as? String, "focus", "search field has focus when the panel opens")
        statusItem.click()
        sleep(1)
        XCTAssertTrue(panel.exists, "a second click leaves the window open (M40.1)")
        app.typeKey("w", modifierFlags: .command)
        XCTAssertTrue(panel.waitForNonExistence(timeout: 2), "⌘W closes it")
        statusItem.click()
        XCTAssertTrue(panel.waitForExistence(timeout: 2), "the next click opens it again")
    }

    @MainActor
    func testToggleURLTogglesPanel() throws {
        let app = try launchMargin()
        let panel = app.panel
        app.send("margin://toggle")
        XCTAssertTrue(panel.waitForExistence(timeout: 2), "margin://toggle opens the panel")
        app.send("margin://toggle")
        XCTAssertTrue(panel.waitForNonExistence(timeout: 2), "margin://toggle closes the panel")
    }

    @MainActor
    func testEditShortcutsInSearchField() throws {
        let app = try launchMargin()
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
