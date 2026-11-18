import XCTest

/// M40.R's checks on screen: Margin's menus in the menu bar while its window is in front, and a
/// window minimized with ⌘M that ⌃⌥N brings back where it was (M40.F2, M40.F7).
final class WindowMenuUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testMarginsMenusShowInTheMenuBarWhileItsWindowIsInFront() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "the window opened")
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 5), "Margin is in front")
        let titles = app.menuBars.firstMatch.menuBarItems.allElementsBoundByIndex.map(\.title)
        XCTAssertEqual(titles, ["Apple", "Margin", "Edit", "Note", "View", "Window", "Help"])
        let window = app.menuBars.firstMatch.menuBarItems["Window"]
        window.click()
        XCTAssertTrue(window.menuItems["Minimize"].waitForExistence(timeout: 2), "the Window menu offers Minimize")
        app.typeKey(.escape, modifierFlags: [])
    }

    @MainActor
    func testCommandMMinimizesAndControlOptionNBringsTheWindowBackWhereItWas() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        app.send("margin://toggle")
        let panel = app.panel
        XCTAssertTrue(panel.waitForExistence(timeout: 5), "the window opened")
        // Dragged off center first, so a window put back in the middle would not pass for one put back where it was.
        let centered = panel.frame
        let bar = panel.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0)).withOffset(CGVector(dx: 0, dy: 14))
        bar.press(forDuration: 0.2, thenDragTo: bar.withOffset(CGVector(dx: 120, dy: 80)))
        let before = panel.frame
        XCTAssertNotEqual(before.origin, centered.origin, "the drag moved the window")
        app.typeKey("m", modifierFlags: .command)
        XCTAssertTrue(minimized(app), "⌘M minimized the window")
        let finder = XCUIApplication(bundleIdentifier: "com.apple.finder")
        finder.activate()
        XCTAssertTrue(finder.wait(for: .runningForeground, timeout: 5), "Finder is in front")
        finder.typeKey("n", modifierFlags: [.control, .option])
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 5), "⌃⌥N brought Margin forward")
        XCTAssertFalse(minimized(app, timeout: 1), "⌃⌥N took the window out of the Dock")
        XCTAssertEqual(panel.frame, before, "where it was")
        app.typeKey("w", modifierFlags: .command)
        XCTAssertTrue(panel.waitForNonExistence(timeout: 5), "⌘W closed it")
    }

    /// Whether the window reads as minimized within `timeout`. A minimized window stays in the
    /// accessibility tree, and XCUITest finds it not hittable, since it is in the Dock.
    @MainActor
    private func minimized(_ app: XCUIApplication, timeout: TimeInterval = 5) -> Bool {
        let deadline = Date(timeIntervalSinceNow: timeout)
        repeat {
            if app.panel.exists, !app.panel.isHittable { return true }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
        } while Date() < deadline
        return false
    }
}
