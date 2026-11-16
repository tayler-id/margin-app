import AppKit
import XCTest
@testable import Margin

/// M39.6: a friend's Margin showed nothing when macOS hid its status item, so Margin starts with a
/// Dock icon, and Settings turns it off for the menu bar alone.
@MainActor
final class DockPresenceTests: XCTestCase {
    func testMarginStartsInTheDockAndTheSwitchMovesItToTheMenuBarAloneAndBack() {
        let settings = AppSettings(defaults: MemorySettings())
        let dock = DockPresence(settings: settings)
        var policies: [NSApplication.ActivationPolicy] = []
        dock.setPolicy = { policies.append($0) }
        dock.apply()
        dock.set(false)
        XCTAssertTrue(AppSettings(defaults: MemorySettings()).showInDock, "a new install starts in the Dock")
        XCTAssertFalse(settings.showInDock)
        dock.set(true)
        XCTAssertEqual(policies, [.regular, .accessory, .regular])
        XCTAssertTrue(settings.showInDock)
    }
}
