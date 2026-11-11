import XCTest

/// M15.1: Share… in the note menu opens the share picker, which lists Mail, Messages and AirDrop,
/// and Esc closes it without sending anything.
final class ShareUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testShareOpensThePickerAndEscClosesIt() throws {
        let app = try launchMargin(notes: [(path: "Trip.md", text: "# Trip\n\nRent $5\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        // A pull-down NSPopUpButton reports itself as a menu button.
        let menu = app.panel.menuButtons["NoteMenu"]
        XCTAssertTrue(menu.waitForExistence(timeout: 5), "the note menu is there")
        menu.click()
        // The hidden main menu holds a Share… too.
        let share = menu.menuItems["Share…"]
        XCTAssertTrue(share.waitForExistence(timeout: 5), "the note menu has Share…")
        share.click()
        // The picker is a popover of buttons, drawn by the system's sharing process.
        let picker = app.popovers.firstMatch
        let mail = picker.buttons["Mail"]
        XCTAssertTrue(mail.waitForExistence(timeout: 5), "the share picker lists Mail")
        for title in ["Messages", "AirDrop"] {
            XCTAssertTrue(picker.buttons[title].exists, "the share picker lists \(title)")
        }
        app.typeKey(.escape, modifierFlags: [])
        XCTAssertTrue(mail.waitForNonExistence(timeout: 5), "Esc closes the share picker")
        XCTAssertTrue(app.panel.exists, "the panel stays open")
    }
}
