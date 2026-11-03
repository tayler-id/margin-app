import KeyboardShortcuts
import XCTest
@testable import Margin

@MainActor
final class AppSettingsTests: XCTestCase {
    /// A test or make run passes its own notes folder, and whatever it changes in Settings stays in
    /// that run, so the user's settings never move.
    func testARunWithItsOwnFolderNeverWritesTheUsersSettings() {
        // A broken forRun writes the real settings, so the test puts them back whatever happens.
        let saved = ["fontSize", "notesRoot"].map { ($0, UserDefaults.standard.object(forKey: $0)) }
        defer { for (key, value) in saved { UserDefaults.standard.set(value, forKey: key) } }
        let before = UserDefaults.standard.object(forKey: "fontSize") as? Double
        let settings = AppSettings.forRun(isolated: true)
        settings.fontSize = (before ?? 14) + 3
        settings.notesRootPath = "/tmp/not-the-users-folder"
        XCTAssertEqual(settings.fontSize, (before ?? 14) + 3, "the run sees its own change")
        XCTAssertEqual(UserDefaults.standard.object(forKey: "fontSize") as? Double, before)
        XCTAssertNotEqual(UserDefaults.standard.string(forKey: "notesRoot"), "/tmp/not-the-users-folder")
    }

    func testTheHotkeyIsControlOptionNUntilChanged() {
        XCTAssertEqual(AppSettings(defaults: MemorySettings()).hotkey, KeyboardShortcuts.Shortcut(.n, modifiers: [.control, .option]))
    }

    func testAChangedHotkeyIsKeptAndTurningItOffStaysOff() {
        let storage = MemorySettings()
        let space = KeyboardShortcuts.Shortcut(.space, modifiers: [.command, .shift])
        AppSettings(defaults: storage).hotkey = space
        XCTAssertEqual(AppSettings(defaults: storage).hotkey, space)
        AppSettings(defaults: storage).hotkey = nil
        XCTAssertNil(AppSettings(defaults: storage).hotkey, "off stays off rather than returning to ⌃⌥N")
    }

    func testSettingsInMemoryKeepEachValueForTheRun() {
        let storage = MemorySettings()
        AppSettings(defaults: storage).remoteImages = false
        XCTAssertEqual(AppSettings(defaults: storage).remoteImages, false)
        XCTAssertEqual(AppSettings(defaults: MemorySettings()).remoteImages, true)
    }
}
