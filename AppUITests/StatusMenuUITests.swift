import XCTest

/// The status item's right-click menu, in the real app. Launch at login is a stand-in here, since
/// a test run has its own notes folder, so nothing registers with the system.
final class StatusMenuUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testTheMenuHasTheSpecsItemsAndLaunchAtLoginShowsInSettings() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        let item = app.statusItems["MarginStatusItem"]
        item.rightClick()
        for title in ["New Note", "Open Notes Folder in Finder", "Browse Snapshots…", "Settings…", "Launch at Login", "Quit Margin"] {
            XCTAssertTrue(app.menuItems[title].waitForExistence(timeout: 5), "the menu has \(title)")
        }
        app.menuItems["Launch at Login"].click()
        item.rightClick()
        XCTAssertTrue(app.menuItems["Settings…"].waitForExistence(timeout: 5))
        app.menuItems["Settings…"].click()
        let settings = app.windows["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5), "Settings… opened Settings")
        let toggle = settings.descendants(matching: .any)["LaunchAtLogin"].firstMatch
        XCTAssertTrue(toggle.waitForExistence(timeout: 5))
        XCTAssertEqual(toggle.value as? Int, 1, "the menu turned launch at login on, and Settings shows it")
    }
}
