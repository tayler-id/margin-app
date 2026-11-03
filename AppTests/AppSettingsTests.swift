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

    func testEditorSettingsStartAtTheSpecsDefaults() {
        XCTAssertEqual(AppSettings(defaults: MemorySettings()).editor, EditorSettings(profile: .all, fontFamily: .system, fontSize: 14, maxLineWidth: 72, lineNumbers: false, spellCheck: true, remoteImages: true))
    }

    func testEachEditorSettingIsKeptAndALineWidthTurnedOffStaysOff() {
        let storage = MemorySettings()
        for setting: AppSettings.EditorSetting in [.profile(.obsidian), .fontFamily(.serif), .fontSize(17), .maxLineWidth(nil), .lineNumbers(true), .spellCheck(false), .remoteImages(false)] {
            AppSettings(defaults: storage).apply(setting)
        }
        XCTAssertEqual(AppSettings(defaults: storage).editor, EditorSettings(profile: .obsidian, fontFamily: .serif, fontSize: 17, maxLineWidth: nil, lineNumbers: true, spellCheck: false, remoteImages: false))
        AppSettings(defaults: storage).apply(.maxLineWidth(80))
        XCTAssertEqual(AppSettings(defaults: storage).editor.maxLineWidth, 80)
    }

    func testSettingsInMemoryKeepEachValueForTheRun() {
        let storage = MemorySettings()
        AppSettings(defaults: storage).remoteImages = false
        XCTAssertEqual(AppSettings(defaults: storage).remoteImages, false)
        XCTAssertEqual(AppSettings(defaults: MemorySettings()).remoteImages, true)
    }
}
