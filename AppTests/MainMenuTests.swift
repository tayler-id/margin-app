import AppKit
import XCTest
@testable import Margin

@MainActor
final class MainMenuTests: XCTestCase {
    /// ⌘+ and ⌘= make text bigger, ⌘- smaller and ⌘0 resets it, from anywhere in the panel.
    func testTextSizeKeysAreInTheViewMenu() throws {
        let view = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "View" }?.submenu)
        let keyed = { (key: String) in view.items.first { $0.keyEquivalent == key && $0.keyEquivalentModifierMask == .command }?.action }
        XCTAssertEqual(keyed("+"), #selector(AppDelegate.biggerText(_:)))
        XCTAssertEqual(keyed("="), #selector(AppDelegate.biggerText(_:)))
        XCTAssertEqual(keyed("-"), #selector(AppDelegate.smallerText(_:)))
        XCTAssertEqual(keyed("0"), #selector(AppDelegate.actualSizeText(_:)))
        XCTAssertEqual(keyed("/"), #selector(AppDelegate.showShortcuts(_:)))
    }

    /// ⌘W closes the panel and ⌘⇧P pins it.
    func testCloseAndPinKeysAreInTheWindowMenu() throws {
        let window = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "Window" }?.submenu)
        XCTAssertEqual(window.items.first { $0.keyEquivalent == "w" && $0.keyEquivalentModifierMask == .command }?.action, #selector(AppDelegate.closePanel(_:)))
        XCTAssertEqual(window.items.first { $0.keyEquivalent == "p" && $0.keyEquivalentModifierMask == [.command, .shift] }?.action, #selector(AppDelegate.togglePin(_:)))
    }
}
