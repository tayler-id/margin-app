import AppKit
import SwiftUI
import XCTest
@testable import Margin

@MainActor
final class ShortcutsPaneTests: XCTestCase {
    private var folder: URL!
    private var file: URL!
    private let cmdJ = KeyChord(key: "j", mods: [.cmd])
    private let cmdB = KeyChord(key: "b", mods: [.cmd])

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("ShortcutsPaneTests-\(UUID().uuidString)")
        file = folder.appendingPathComponent("Margin/keybindings.json")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
    }

    private func press(_ keyCode: UInt16, _ letter: String, _ flags: NSEvent.ModifierFlags = []) throws -> NSEvent {
        try XCTUnwrap(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags, timestamp: 0, windowNumber: 0, context: nil, characters: letter, charactersIgnoringModifiers: letter, isARepeat: false, keyCode: keyCode))
    }

    private func row(_ id: String, _ title: String, group: String = "Format", keys: [KeyChord] = [], defaults: [KeyChord] = [], fixed: Bool? = nil) -> ResolvedCommand {
        ResolvedCommand(id: id, title: title, place: .editor, group: group, keys: keys, defaultKeys: defaults, fixed: fixed)
    }

    private func written() throws -> String {
        try String(contentsOf: file, encoding: .utf8)
    }

    /// The same table as keys.test.ts, so the pane and the sheet write a chord the same way.
    func testAChordWritesTheWayMacMenusWriteIt() {
        for (chord, label) in [
            (KeyChord(key: "b", mods: [.cmd]), "⌘B"),
            (KeyChord(key: "x", mods: [.shift, .cmd]), "⇧⌘X"),
            (KeyChord(key: "1", mods: [.cmd, .alt]), "⌥⌘1"),
            (KeyChord(key: "f", mods: [.ctrl, .cmd]), "⌃⌘F"),
            (KeyChord(key: "v", mods: [.cmd, .alt, .shift]), "⌥⇧⌘V"),
            (KeyChord(key: "Enter", mods: [.cmd]), "⌘↩"),
            (KeyChord(key: "Backspace", mods: []), "⌫"),
            (KeyChord(key: "Tab", mods: [.shift]), "⇧Tab"),
            (KeyChord(key: "Escape", mods: []), "Esc"),
            (KeyChord(key: "ArrowDown", mods: []), "↓"),
            (KeyChord(key: " ", mods: [.alt]), "⌥Space"),
            (KeyChord(key: "f", mods: [.fn]), "fn F"),
        ] {
            XCTAssertEqual(chord.label, label)
        }
    }

    func testACapturedKeyIsAChord() throws {
        XCTAssertEqual(ChordRecorder.capture(try press(38, "j", .command)), .chord(cmdJ))
        XCTAssertEqual(ChordRecorder.capture(try press(38, "j", [.command, .option])), .chord(KeyChord(key: "j", mods: [.alt, .cmd])))
        XCTAssertEqual(ChordRecorder.capture(try press(36, "\r", .command)), .chord(KeyChord(key: "Enter", mods: [.cmd])))
        XCTAssertEqual(ChordRecorder.capture(try press(123, "\u{F702}", [.control, .command])), .chord(KeyChord(key: "ArrowLeft", mods: [.ctrl, .cmd])))
        XCTAssertEqual(ChordRecorder.capture(try press(49, " ", .option)), .chord(KeyChord(key: " ", mods: [.alt])))
    }

    /// AppKit says ⇧8 is "*", and the page's keymap and the menu both want the key under the Shift.
    func testAShiftedKeyRecordsTheKeyUnderTheShift() throws {
        XCTAssertEqual(ChordRecorder.capture(try press(28, "*", [.shift, .command])), .chord(KeyChord(key: "8", mods: [.shift, .cmd])))
        XCTAssertEqual(ChordRecorder.capture(try press(38, "J", [.shift, .command])), .chord(KeyChord(key: "j", mods: [.shift, .cmd])))
    }

    func testEscCancelsDeleteClearsAndAPlainKeyIsNotAShortcut() throws {
        XCTAssertEqual(ChordRecorder.capture(try press(53, "\u{1B}")), .cancel)
        XCTAssertEqual(ChordRecorder.capture(try press(51, "\u{7F}")), .clear)
        XCTAssertEqual(ChordRecorder.capture(try press(38, "j")), .ignore)
        XCTAssertEqual(ChordRecorder.capture(try press(38, "J", .shift)), .ignore)
    }

    func testThePaneHidesFixedRowsKeepsTheOrderAndFilters() {
        let model = SettingsModel()
        model.show(shortcuts: ResolvedKeys(commands: [
            row("native.newNote", "New Note", group: "Note"),
            row("search.next", "Select the next note", group: "Search field", fixed: true),
            row("editor.bold", "Bold"),
            row("editor.cafe", "Café", group: "Blocks"),
        ], conflicts: [], textSystem: []), problem: nil)
        XCTAssertEqual(model.shortcutGroups(matching: "").map(\.name), ["Note", "Format", "Blocks"])
        XCTAssertEqual(model.shortcutGroups(matching: "").flatMap(\.commands).map(\.title), ["New Note", "Bold", "Café"])
        XCTAssertEqual(model.shortcutGroups(matching: "BOLD").flatMap(\.commands).map(\.title), ["Bold"])
        XCTAssertEqual(model.shortcutGroups(matching: "cafe").flatMap(\.commands).map(\.title), ["Café"])
        XCTAssertEqual(model.shortcutGroups(matching: "zzz").count, 0)
    }

    func testAConflictNamesBothCommandsAndAThirdIsNamedToo() {
        let model = SettingsModel()
        let commands = [row("editor.bold", "Bold"), row("editor.italic", "Italic"), row("editor.link", "Link")]
        model.show(shortcuts: ResolvedKeys(commands: commands, conflicts: [KeyConflict(chord: cmdJ, ids: ["editor.bold", "editor.italic"])], textSystem: []), problem: nil)
        XCTAssertEqual(model.shortcutWarnings, ["⌘J is on both Bold and Italic."])
        model.show(shortcuts: ResolvedKeys(commands: commands, conflicts: [KeyConflict(chord: cmdJ, ids: ["editor.bold", "editor.italic", "editor.link"])], textSystem: []), problem: nil)
        XCTAssertEqual(model.shortcutWarnings, ["⌘J is on Bold, Italic and Link."])
    }

    func testAKeyMacOSKeepsIsNamed() {
        let model = SettingsModel()
        let left = KeyChord(key: "ArrowLeft", mods: [.cmd])
        model.show(shortcuts: ResolvedKeys(commands: [row("editor.bold", "Bold")], conflicts: [], textSystem: [TextSystemLoss(chord: left, id: "editor.bold")]), problem: nil)
        XCTAssertEqual(model.shortcutWarnings, ["macOS keeps ⌘← in the editor, so it does not run Bold."])
    }

    func testARebindAnUnbindAndAResetAreWritten() throws {
        try KeyBindingsFile.apply(.keys([cmdJ]), to: "editor.bold", in: file)
        XCTAssertEqual(KeyBindingsFile.read(file), .bindings(["editor.bold": [cmdJ]]))
        try KeyBindingsFile.apply(.unbind, to: "native.newNote", in: file)
        XCTAssertEqual(KeyBindingsFile.read(file), .bindings(["editor.bold": [cmdJ], "native.newNote": nil]))
        let text = try written()
        XCTAssertTrue(text.contains(#""native.newNote" : null"#), text)
        try KeyBindingsFile.apply(.reset, to: "editor.bold", in: file)
        XCTAssertEqual(KeyBindingsFile.read(file), .bindings(["native.newNote": nil]))
    }

    func testResettingTheLastBindingRemovesTheFile() throws {
        try KeyBindingsFile.apply(.keys([cmdJ]), to: "editor.bold", in: file)
        try KeyBindingsFile.apply(.reset, to: "editor.bold", in: file)
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
        XCTAssertEqual(KeyBindingsFile.read(file), .missing)
    }

    /// The user may have hand-written that file, so a broken one moves aside and is never overwritten.
    func testABrokenFileMovesAsideRatherThanBeingOverwritten() throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("{ my notes".utf8).write(to: file)
        try KeyBindingsFile.apply(.keys([cmdJ]), to: "editor.bold", in: file)
        XCTAssertEqual(try String(contentsOf: file.appendingPathExtension("bad"), encoding: .utf8), "{ my notes")
        XCTAssertEqual(KeyBindingsFile.read(file), .bindings(["editor.bold": [cmdJ]]))
    }

    func testAChangeWritesTheFileAndReadsItBack() async throws {
        let editor = FakeEditor()
        editor.bindingsReply = ResolvedKeys(commands: [], conflicts: [], textSystem: [])
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.bindingsFile = file
        await model.changeShortcut("editor.bold", .keys([cmdJ]))
        XCTAssertEqual(KeyBindingsFile.read(file), .bindings(["editor.bold": [cmdJ]]))
        XCTAssertEqual(editor.sent, [.bindings(Bindings(bindings: ["editor.bold": [cmdJ]]))])
    }

    func testResetAllRemovesEveryBinding() async throws {
        let editor = FakeEditor()
        editor.bindingsReply = ResolvedKeys(commands: [], conflicts: [], textSystem: [])
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.bindingsFile = file
        await model.changeShortcut("editor.bold", .keys([cmdJ]))
        editor.sent = []
        await model.resetShortcuts()
        XCTAssertEqual(KeyBindingsFile.read(file), .missing)
        XCTAssertEqual(editor.sent, [.bindings(Bindings(bindings: [:]))])
    }

    func testTheModelTellsNativeWhatChanged() {
        let model = SettingsModel()
        var told: [String] = []
        model.onShortcutChange = { id, change in told.append("\(id) \(change)") }
        model.onResetShortcuts = { told.append("reset all") }
        model.changeShortcut("editor.bold", .unbind)
        model.resetShortcuts()
        XCTAssertEqual(told, ["editor.bold unbind", "reset all"])
    }
}
