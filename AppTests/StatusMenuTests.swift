import AppKit
import XCTest
@testable import Margin

@MainActor
final class StatusMenuTests: XCTestCase {
    /// The spec's right-click menu, with Browse Snapshots… beside the notes folder.
    func testTheRightClickMenuHasTheSpecsItems() {
        let target = NSObject()
        let menu = StatusMenu.make(target: target)
        XCTAssertEqual(menu.items.map(\.title), ["New Note", "Open Notes Folder in Finder", "Browse Snapshots…", "Browse Backups…", "Back Up Now", "", "Settings…", "Launch at Login", "Margin Help", "", "Quit Margin"])
        let actions: [String: Selector] = [
            "New Note": #selector(AppDelegate.newNote(_:)),
            "Open Notes Folder in Finder": #selector(AppDelegate.openNotesFolder(_:)),
            "Browse Snapshots…": #selector(AppDelegate.browseSnapshots(_:)),
            "Browse Backups…": #selector(AppDelegate.browseBackups(_:)),
            "Back Up Now": #selector(AppDelegate.backUpNow(_:)),
            "Settings…": #selector(AppDelegate.showSettings(_:)),
            "Launch at Login": #selector(AppDelegate.toggleLaunchAtLogin(_:)),
            "Margin Help": #selector(AppDelegate.showHelp(_:)),
            "Quit Margin": #selector(NSApplication.terminate(_:)),
        ]
        for item in menu.items where !item.isSeparatorItem {
            XCTAssertEqual(item.action, actions[item.title], item.title)
            if item.title != "Quit Margin" { XCTAssertTrue(item.target === target, "\(item.title) goes to its target") }
        }
    }
}
