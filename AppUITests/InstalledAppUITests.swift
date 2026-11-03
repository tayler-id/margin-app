import XCTest

/// M11.3's screenshot of the app installed in /Applications. It runs only when asked, with
/// TEST_RUNNER_MARGIN_SHOOT_INSTALLED=1, since it drives the user's own copy of Margin.
final class InstalledAppUITests: XCTestCase {
    @MainActor
    func testTheInstalledPanelOpensFromItsStatusItem() throws {
        let installed = URL(fileURLWithPath: "/Applications/Margin.app")
        try XCTSkipUnless(ProcessInfo.processInfo.environment["MARGIN_SHOOT_INSTALLED"] == "1", "asked for only by M11.3")
        XCTAssertTrue(FileManager.default.fileExists(atPath: installed.path), "Margin is in /Applications")
        let app = XCUIApplication(url: installed)
        if app.state != .runningForeground && app.state != .runningBackground { app.launch() }
        let item = app.statusItems["MarginStatusItem"]
        XCTAssertTrue(item.waitForExistence(timeout: 10), "the installed status item exists")
        item.click()
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "the installed panel opened")
        let shot = XCTAttachment(screenshot: app.panel.screenshot())
        shot.name = "installed"
        shot.lifetime = .keepAlways
        add(shot)
        item.click()
        XCTAssertTrue(app.panel.waitForNonExistence(timeout: 5), "and closed again")
    }
}
