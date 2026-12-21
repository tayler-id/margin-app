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

    /// M13.F5: the list starts 11 points below the Filter field, 10 of space and a hairline, so a
    /// scrolled row is cut clear of the field and does not read as drawn under it. The window sits
    /// off screen and is never ordered in.
    func testTheListStartsClearOfTheFilterField() throws {
        let model = SettingsModel()
        model.show(shortcuts: ResolvedKeys(commands: (0..<40).map { row("editor.c\($0)", "Command \($0)") }, conflicts: [], textSystem: []), problem: nil)
        let host = NSHostingView(rootView: ShortcutsPane(model: model).frame(width: 480))
        let window = NSWindow(contentRect: NSRect(x: -4000, y: -4000, width: 480, height: 560), styleMask: [.borderless], backing: .buffered, defer: false)
        window.contentView = host
        host.layoutSubtreeIfNeeded()
        RunLoop.main.run(until: Date().addingTimeInterval(0.2))
        let field = try XCTUnwrap(host.descendants.compactMap { $0 as? NSTextField }.first { ($0.placeholderString ?? $0.placeholderAttributedString?.string) == "Filter" })
        let list = try XCTUnwrap(host.descendants.compactMap { $0 as? NSScrollView }.first)
        let gap = list.convert(list.bounds, to: host).minY - field.convert(field.bounds, to: host).maxY
        XCTAssertEqual(gap, 11, accuracy: 0.5)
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

    /// M13-P2-1: Reset All must not be the way a hand-written file disappears.
    func testResetAllMovesABrokenFileAsideRatherThanDeletingIt() throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("{ my notes".utf8).write(to: file)
        try KeyBindingsFile.removeAll(in: file)
        XCTAssertEqual(KeyBindingsFile.read(file), .missing)
        XCTAssertEqual(try String(contentsOf: file.appendingPathExtension("bad"), encoding: .utf8), "{ my notes")
    }

    /// M13-P2-2: a second broken file keeps the first one's copy.
    func testASecondBrokenFileLeavesTheFirstCopyAlone() throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data("first".utf8).write(to: file)
        try KeyBindingsFile.apply(.keys([cmdJ]), to: "editor.bold", in: file)
        try Data("second".utf8).write(to: file)
        try KeyBindingsFile.apply(.keys([cmdJ]), to: "editor.bold", in: file)
        XCTAssertEqual(try String(contentsOf: file.appendingPathExtension("bad"), encoding: .utf8), "first")
        XCTAssertEqual(try String(contentsOf: file.appendingPathExtension("bad2"), encoding: .utf8), "second")
    }

    /// M13-P2-3: an uppercase letter is Shift to the menu and plain to the page, so it reads as one thing.
    func testAHandWrittenKeyReadsTheSameInTheMenuAndThePage() throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(#"{"version": 1, "bindings": {"editor.bold": [{"key": "B", "mods": ["cmd"]}]}}"#.utf8).write(to: file)
        XCTAssertEqual(KeyBindingsFile.read(file), .bindings(["editor.bold": [cmdB]]))
    }

    func testAKeyNameNobodyKnowsSaysSo() throws {
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(#"{"version": 1, "bindings": {"editor.bold": [{"key": "return", "mods": ["cmd"]}]}}"#.utf8).write(to: file)
        XCTAssertEqual(KeyBindingsFile.read(file), .broken("keybindings.json has a bad value at bindings.editor.bold."))
    }

    /// M13-P2-7: recording takes only the Settings window's keys, and a click elsewhere ends it.
    func testRecordingLeavesOtherWindowsKeysAlone() throws {
        var ended: [KeyBindingsFile.Change?] = []
        let session = ChordSession(window: NSWindow()) { ended.append($0) }
        let event = try press(38, "j", .command)
        XCTAssertTrue(session.key(event) === event, "a key in another window passes through")
        XCTAssertTrue(ended.isEmpty)
    }

    func testRecordingEndsWithAChordAClearOrEsc() throws {
        var ended: [KeyBindingsFile.Change?] = []
        let session = ChordSession(window: nil) { ended.append($0) }
        XCTAssertNil(session.key(try press(38, "j", .command)))
        XCTAssertNil(session.key(try press(51, "\u{7F}")))
        XCTAssertNil(session.key(try press(53, "\u{1B}")))
        XCTAssertEqual(ended, [.keys([cmdJ]), .unbind, nil])
    }

    func testAPlainKeyIsSwallowedAndRecordingGoesOn() throws {
        var ended: [KeyBindingsFile.Change?] = []
        let session = ChordSession(window: nil) { ended.append($0) }
        XCTAssertNil(session.key(try press(38, "j")))
        XCTAssertTrue(ended.isEmpty)
    }

    func testAClickEndsRecordingAndStillLands() throws {
        var ended: [KeyBindingsFile.Change?] = []
        let session = ChordSession(window: nil) { ended.append($0) }
        let click = try XCTUnwrap(NSEvent.mouseEvent(with: .leftMouseDown, location: .zero, modifierFlags: [], timestamp: 0, windowNumber: 0, context: nil, eventNumber: 0, clickCount: 1, pressure: 1))
        XCTAssertTrue(session.click(click) === click)
        XCTAssertEqual(ended, [nil])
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
