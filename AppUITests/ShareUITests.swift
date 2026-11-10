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
        let menu = app.panel.popUpButtons["NoteMenu"]
        XCTAssertTrue(menu.waitForExistence(timeout: 5), "the note menu is there")
        menu.click()
        let share = app.menuItems["Share…"]
        XCTAssertTrue(share.waitForExistence(timeout: 5), "the note menu has Share…")
        share.click()
        let mail = app.menuItems["Mail"]
        XCTAssertTrue(mail.waitForExistence(timeout: 5), "the share picker lists Mail")
        for title in ["Messages", "AirDrop"] {
            XCTAssertTrue(app.menuItems[title].exists, "the share picker lists \(title)")
        }
        app.typeKey(.escape, modifierFlags: [])
        XCTAssertTrue(mail.waitForNonExistence(timeout: 5), "Esc closes the share picker")
        XCTAssertTrue(app.panel.exists, "the panel stays open")
    }
}
