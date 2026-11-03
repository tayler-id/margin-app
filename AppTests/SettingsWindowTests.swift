import AppKit
import SwiftUI
import XCTest
@testable import Margin

@MainActor
final class SettingsWindowTests: XCTestCase {
    func testTheFolderPathWritesTheHomeFolderAsATilde() {
        let model = SettingsModel()
        model.folder = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Documents/Margin", isDirectory: true)
        XCTAssertEqual(model.folderPath, "~/Documents/Margin")
        model.folder = URL(fileURLWithPath: "/Volumes/Stick/Notes", isDirectory: true)
        XCTAssertEqual(model.folderPath, "/Volumes/Stick/Notes")
    }

    /// The window is built once and stays hidden until ⌘, shows it.
    func testTheWindowIsCalledSettingsAndHoldsTheSwiftUIView() {
        let settings = SettingsWindow(model: SettingsModel())
        XCTAssertEqual(settings.window.title, "Settings")
        XCTAssertEqual(settings.window.identifier?.rawValue, "Settings")
        XCTAssertTrue(settings.window.contentViewController is NSHostingController<SettingsView>)
        XCTAssertFalse(settings.window.isVisible)
        XCTAssertFalse(settings.window.isReleasedWhenClosed, "closing keeps the window for the next ⌘,")
    }
}
