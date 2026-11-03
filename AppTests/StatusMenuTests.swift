import AppKit
import XCTest
@testable import Margin

@MainActor
final class StatusMenuTests: XCTestCase {
    func testTheRightClickMenuOffersNewNoteBrowseSnapshotsAndQuit() {
        let target = NSObject()
        let menu = StatusMenu.make(target: target)
        XCTAssertEqual(menu.items.map(\.title), ["New Note", "Browse Snapshots…", "", "Quit Margin"])
        XCTAssertEqual(menu.items.first?.action, #selector(AppDelegate.newNote(_:)))
        XCTAssertTrue(menu.items.first?.target === target)
        XCTAssertEqual(menu.items[1].action, #selector(AppDelegate.browseSnapshots(_:)))
        XCTAssertEqual(menu.items.last?.action, #selector(NSApplication.terminate(_:)))
    }
}
