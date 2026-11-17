import AppKit
import XCTest
@testable import Margin

@MainActor
final class ShortcutSheetTests: XCTestCase {
    private let snapshot = URL(fileURLWithPath: #filePath)
        .deletingLastPathComponent().deletingLastPathComponent()
        .appendingPathComponent("bridge/native-commands.json")

    /// The file the page's tests read, so what they check is what native sends. `make native-commands` rewrites it.
    func testTheSnapshotIsWhatNativePublishes() throws {
        let encoder = JSONEncoder()
        encoder.outputFormatting = [.prettyPrinted, .sortedKeys, .withoutEscapingSlashes]
        if ProcessInfo.processInfo.environment["UPDATE_NATIVE_COMMANDS"] != nil {
            try (encoder.encode(NativeCommands.all()) + Data("\n".utf8)).write(to: snapshot)
        }
        XCTAssertEqual(try JSONDecoder().decode([NativeCommand].self, from: Data(contentsOf: snapshot)), NativeCommands.all())
    }

    func testEveryMenuItemIsACommandAndItsKeyIsAChord() throws {
        let menu = MainMenu.make()
        let commands = NativeCommands.list(menu: menu, field: NoteListController.fieldShortcuts.map(\.command))
        for command in [
            NativeCommand(id: "native.focusSearch", title: "Find Notes", place: .panel, group: "Note", defaultKeys: [KeyChord(key: "l", mods: [.cmd])]),
            NativeCommand(id: "native.createFromSearch", title: "Create Note from Search", place: .panel, group: "Note", defaultKeys: [KeyChord(key: "Enter", mods: [.cmd])]),
            NativeCommand(id: "native.trashNote", title: "Move to Trash", place: .panel, group: "Note", defaultKeys: [KeyChord(key: "Backspace", mods: [.cmd])]),
            NativeCommand(id: "native.redo", title: "Redo", place: .panel, group: "Edit", defaultKeys: [KeyChord(key: "z", mods: [.shift, .cmd])]),
            NativeCommand(id: "native.pasteAsPlainText", title: "Paste and Match Style", place: .panel, group: "Edit", defaultKeys: [KeyChord(key: "v", mods: [.alt, .shift, .cmd])]),
            NativeCommand(id: "native.biggerText", title: "Bigger", place: .panel, group: "View", defaultKeys: [KeyChord(key: "+", mods: [.cmd]), KeyChord(key: "=", mods: [.cmd])]),
            NativeCommand(id: "native.showShortcuts", title: "Keyboard Shortcuts", place: .panel, group: "View", defaultKeys: [KeyChord(key: "/", mods: [.cmd])]),
            NativeCommand(id: "native.exportNote", title: "Export…", place: .panel, group: "Note", defaultKeys: []),
        ] {
            XCTAssertTrue(commands.contains(command), "\(command)")
        }
        let items = menu.items.flatMap { $0.submenu?.items ?? [] }.filter { !$0.isSeparatorItem }
        for item in items {
            XCTAssertTrue(commands.contains { $0.title == item.title && $0.place == .panel }, "\(item.title) is a command")
        }
        XCTAssertEqual(Array(commands.drop { $0.place != .search }), NoteListController.fieldShortcuts.map(\.command))
    }

    /// AppKit adds Start Dictation and Emoji & Symbols to the live menu, and the table lists only what Margin binds.
    func testTheTableListsOnlyTheCommandsMarginBinds() {
        let titles = NativeCommands.all().map(\.title)
        XCTAssertFalse(titles.contains("Emoji & Symbols"))
        XCTAssertFalse(titles.contains("Start Dictation"))
        XCTAssertTrue(titles.contains("New Note"))
    }

    /// Globe-F and ⌘⇧F sit on hidden items of their own, and all three are one command.
    func testFullScreenIsOneCommandWithAllItsKeys() {
        let commands = NativeCommands.list(menu: MainMenu.make(), field: []).filter { $0.title == "Enter Full Screen" }
        XCTAssertEqual(commands.map(\.defaultKeys), [[KeyChord(key: "f", mods: [.ctrl, .cmd]), KeyChord(key: "f", mods: [.fn]), KeyChord(key: "f", mods: [.shift, .cmd])]])
    }

    func testAnItemWithNoKeyHasNoChord() {
        XCTAssertNil(NativeCommands.chord(NSMenuItem(title: "Export…", action: nil, keyEquivalent: "")))
    }

    /// A page that reloads has lost native's rows, so every ready gets them again.
    func testTheCommandsGoToThePage() async {
        let editor = FakeEditor()
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        await model.sendCommands()
        XCTAssertEqual(editor.sent, [.commands(Commands(list: NativeCommands.all()))])
    }

    /// The sheet and Margin Help read these titles, and Esc has closed nothing since M40.1.
    func testTheSearchFieldsKeysSayWhatTheyDo() {
        XCTAssertEqual(NoteListController.fieldShortcuts.map(\.command.title), ["Select the next note", "Select the previous note", "Open the note, or create one", "Clear the search"])
    }

    func testEverySearchFieldKeyTheSheetListsIsOneTheFieldHandles() {
        let list = NoteListController()
        let field = NSSearchField()
        field.delegate = list
        for (selector, command) in NoteListController.fieldShortcuts {
            XCTAssertTrue(list.control(field, textView: NSTextView(), doCommandBy: selector), command.title)
            XCTAssertEqual(command.group, "Search field")
            XCTAssertEqual(command.fixed, true)
        }
    }
}
