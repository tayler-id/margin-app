import AppKit
import XCTest
@testable import Margin

@MainActor
final class StatusMenuTests: XCTestCase {
    /// The spec's right-click menu, with Browse Snapshots… beside the notes folder.
    func testTheRightClickMenuHasTheSpecsItems() {
        let target = NSObject()
        let menu = StatusMenu.make(target: target)
        XCTAssertEqual(menu.items.map(\.title), ["New Note", "Open Notes Folder in Finder", "Browse Snapshots…", "", "Settings…", "Launch at Login", "", "Quit Margin"])
        let actions: [String: Selector] = [
            "New Note": #selector(AppDelegate.newNote(_:)),
            "Open Notes Folder in Finder": #selector(AppDelegate.openNotesFolder(_:)),
            "Browse Snapshots…": #selector(AppDelegate.browseSnapshots(_:)),
            "Settings…": #selector(AppDelegate.showSettings(_:)),
            "Launch at Login": #selector(AppDelegate.toggleLaunchAtLogin(_:)),
            "Quit Margin": #selector(NSApplication.terminate(_:)),
        ]
        for item in menu.items where !item.isSeparatorItem {
            XCTAssertEqual(item.action, actions[item.title], item.title)
            if item.title != "Quit Margin" { XCTAssertTrue(item.target === target, "\(item.title) goes to its target") }
        }
    }
}
