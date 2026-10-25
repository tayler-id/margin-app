import AppKit
import XCTest
@testable import Margin

@MainActor
final class StatusMenuTests: XCTestCase {
    func testTheRightClickMenuOffersBrowseSnapshotsAndQuit() {
        let menu = StatusMenu.make(target: nil)
        XCTAssertEqual(menu.items.map(\.title), ["Browse Snapshots…", "", "Quit Margin"])
        XCTAssertEqual(menu.items.first?.action, #selector(AppDelegate.browseSnapshots(_:)))
        XCTAssertEqual(menu.items.last?.action, #selector(NSApplication.terminate(_:)))
    }
}
