import AppKit
import XCTest
@testable import Margin

@MainActor
final class StatusMenuTests: XCTestCase {
    /// The spec's right-click menu, with Browse Snapshots… beside the notes folder.
    func testTheRightClickMenuHasTheSpecsItems() {
        let target = NSObject()
        let menu = StatusMenu.make(target: target)
        XCTAssertEqual(menu.items.map(\.title), ["New Note", "Open Notes Folder in Finder", "Workspace", "Browse Snapshots…", "Browse Backups…", "Back Up Now", "", "Settings…", "Launch at Login", "Margin Help", "About Margin", "Check for Updates…", "", "Quit Margin"])
        let actions: [String: Selector] = [
            "New Note": #selector(AppDelegate.newNote(_:)),
            "Open Notes Folder in Finder": #selector(AppDelegate.openNotesFolder(_:)),
            "Browse Snapshots…": #selector(AppDelegate.browseSnapshots(_:)),
            "Browse Backups…": #selector(AppDelegate.browseBackups(_:)),
            "Back Up Now": #selector(AppDelegate.backUpNow(_:)),
            "Settings…": #selector(AppDelegate.showSettings(_:)),
            "Launch at Login": #selector(AppDelegate.toggleLaunchAtLogin(_:)),
            "Margin Help": #selector(AppDelegate.showHelp(_:)),
            "About Margin": #selector(AppDelegate.showAbout(_:)),
            "Check for Updates…": #selector(AppDelegate.checkForUpdates(_:)),
            "Quit Margin": #selector(NSApplication.terminate(_:)),
        ]
        // Workspace holds a submenu, which WorkspaceMenuTests checks.
        for item in menu.items where !item.isSeparatorItem && item.submenu == nil {
            XCTAssertEqual(item.action, actions[item.title], item.title)
            if item.title != "Quit Margin" { XCTAssertTrue(item.target === target, "\(item.title) goes to its target") }
        }
    }

    /// M39.8: an update Sparkle found puts Update to x.y.z… first in the menu, and it goes when the update does.
    func testAFoundUpdateLeadsTheMenuAndGoesWithIt() {
        let target = NSObject()
        let menu = StatusMenu.make(target: target)
        StatusMenu.show(UpdateOffer(version: "0.1.7"), in: menu, target: target)
        StatusMenu.show(UpdateOffer(version: "0.1.8"), in: menu, target: target)
        XCTAssertEqual(menu.items.prefix(3).map(\.title), ["Update to 0.1.8…", "", "New Note"])
        XCTAssertEqual(menu.items.first?.action, #selector(AppDelegate.checkForUpdates(_:)))
        XCTAssertTrue(menu.items.first?.target === target)
        StatusMenu.show(nil, in: menu, target: target)
        XCTAssertEqual(menu.items.first?.title, "New Note")
    }
}
