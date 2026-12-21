import AppKit
import XCTest

/// M11.6 and M11.7. The open panel makes Margin the active app, so dictation, the emoji picker and
/// Writing Tools reach it, and ⌃⌘F, the Window menu's Enter Full Screen, fills the screen.
final class PanelFocusUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testMarginIsInFrontWhileTheWindowIsOpenAndFinderIsAfterCommandW() throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        let finder = XCUIApplication(bundleIdentifier: "com.apple.finder")
        finder.activate()
        XCTAssertTrue(finder.wait(for: .runningForeground, timeout: 5), "Finder is in front")
        finder.typeKey("n", modifierFlags: [.control, .option])
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "⌃⌥N opened the panel over Finder")
        XCTAssertTrue(front("com.tayler.margin"), "Margin is the active app while the panel is open")
        app.typeKey("w", modifierFlags: .command)
        XCTAssertTrue(app.panel.waitForNonExistence(timeout: 5), "⌘W closed the window, which Esc no longer does (M40.1)")
        XCTAssertTrue(front("com.apple.finder"), "Finder is in front again")
    }

    /// Whether the app macOS calls frontmost becomes `bundle`. XCUIApplication's own state reads
    /// foreground for Margin with or without the panel activating it.
    private func front(_ bundle: String) -> Bool {
        let deadline = Date(timeIntervalSinceNow: 5)
        while Date() < deadline {
            if NSWorkspace.shared.frontmostApplication?.bundleIdentifier == bundle { return true }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
        }
        return false
    }

    @MainActor
    func testControlCommandFFillsTheScreenAndPutsThePanelBack() throws {
        try fillsTheScreen(with: [.control, .command], named: "⌃⌘F")
    }

    /// XCUITest synthesizes this event, so a physical press is still M11.8's own proof.
    @MainActor
    func testGlobeFFillsTheScreenAndPutsThePanelBack() throws {
        try fillsTheScreen(with: .function, named: "Globe-F")
    }

    @MainActor
    private func fillsTheScreen(with flags: XCUIElement.KeyModifierFlags, named name: String) throws {
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())])
        app.statusItems["MarginStatusItem"].click()
        let panel = app.panel
        XCTAssertTrue(panel.waitForExistence(timeout: 5), "the status item opened the panel")
        let resting = panel.frame
        let screen = try XCTUnwrap(NSScreen.main, "a screen to fill")
        // XCUITest's frames start at the main screen's top left. The runner reads the Dock's edge
        // two points higher than Margin does, 77 against 75 on 2026-11-18, so the bottom edge is
        // held within two points and the other three exactly.
        let visible = screen.visibleFrame
        let top = screen.frame.maxY - visible.maxY
        let bottom = screen.frame.maxY - visible.minY
        let filled = { (frame: CGRect) in frame.minX == visible.minX && frame.width == visible.width && frame.minY == top && abs(frame.maxY - bottom) <= 2 }
        app.typeKey("f", modifierFlags: flags)
        let reached = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in filled(panel.frame) }, object: nil)
        _ = XCTWaiter().wait(for: [reached], timeout: 2)
        XCTAssertTrue(filled(panel.frame), "\(name) filled the screen's visible frame, \(visible), but the panel is at \(panel.frame)")
        app.typeKey("f", modifierFlags: flags)
        XCTAssertEqual(wait(panel, toBe: resting.size), resting.size, "\(name) again put the panel back")
        XCTAssertEqual(panel.frame, resting, "where it was")
        app.typeKey("w", modifierFlags: .command)
        XCTAssertTrue(panel.waitForNonExistence(timeout: 5), "⌘W closed the window")
    }

    /// The panel's size once it reaches `size`, or its last size after two seconds.
    @MainActor
    private func wait(_ panel: XCUIElement, toBe size: CGSize) -> CGSize {
        let reached = XCTNSPredicateExpectation(predicate: NSPredicate { _, _ in panel.frame.size == size }, object: nil)
        _ = XCTWaiter().wait(for: [reached], timeout: 2)
        return panel.frame.size
    }
}
