import AppKit
import XCTest
@testable import Margin

@MainActor
final class KeyBindingsTests: XCTestCase {
    private var folder: URL!
    private var file: URL!

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("KeyBindingsTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        file = folder.appendingPathComponent("keybindings.json")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
    }

    private func write(_ text: String) throws {
        try Data(text.utf8).write(to: file)
    }

    private let cmdJ = KeyChord(key: "j", mods: [.cmd])

    private func item(_ title: String, in menu: NSMenu) throws -> NSMenuItem {
        try XCTUnwrap(menu.items.flatMap { $0.submenu?.items ?? [] }.first { $0.title == title })
    }

    private func resolved(_ commands: [ResolvedCommand]) -> ResolvedKeys {
        ResolvedKeys(commands: commands, conflicts: [], textSystem: [])
    }

    private func command(_ id: String, keys: [KeyChord]) -> ResolvedCommand {
        ResolvedCommand(id: id, title: id, place: .panel, group: "Note", keys: keys, defaultKeys: [])
    }

    func testNoFileMeansTheDefaults() {
        XCTAssertEqual(KeyBindingsFile.read(file), .missing)
    }

    func testARebindAndAnUnbindAreRead() throws {
        try write(#"{"version": 1, "bindings": {"editor.bold": [{"key": "j", "mods": ["cmd"]}], "native.newNote": null}}"#)
        XCTAssertEqual(KeyBindingsFile.read(file), .bindings(["editor.bold": [cmdJ], "native.newNote": nil]))
    }

    func testABrokenFileSaysWhy() throws {
        for (text, reason) in [
            ("not json", "keybindings.json is not valid JSON."),
            (#"{"version": 1}"#, "keybindings.json has no bindings."),
            (#"{"bindings": {}}"#, "keybindings.json has no version."),
            (#"{"version": 2, "bindings": {}}"#, "keybindings.json is version 2, and Margin reads version 1."),
            (#"{"version": 1, "bindings": {"editor.bold": [{"key": "j", "mods": ["hyper"]}]}}"#, "keybindings.json has a bad value at bindings.editor.bold."),
            (#"{"version": 1, "bindings": {"editor.bold": "cmd+b"}}"#, "keybindings.json has a bad value at bindings.editor.bold."),
        ] {
            try write(text)
            XCTAssertEqual(KeyBindingsFile.read(file), .broken(reason), text)
        }
    }

    func testARebindMovesTheMenuKey() throws {
        let menu = MainMenu.make()
        NativeCommands.apply(resolved([command("native.newNote", keys: [cmdJ])]), to: menu)
        let new = try item("New Note", in: menu)
        XCTAssertEqual(NativeCommands.chord(new), cmdJ)
    }

    func testAnUnbindClearsTheMenuKey() throws {
        let menu = MainMenu.make()
        NativeCommands.apply(resolved([command("native.newNote", keys: [])]), to: menu)
        XCTAssertEqual(try item("New Note", in: menu).keyEquivalent, "")
    }

    func testEachSpecialKeyWritesTheWayTheMenuReadsIt() throws {
        let menu = MainMenu.make()
        for chord in [KeyChord(key: "Enter", mods: [.cmd]), KeyChord(key: "Backspace", mods: [.cmd]), KeyChord(key: "Tab", mods: [.ctrl]), KeyChord(key: "z", mods: [.shift, .cmd])] {
            NativeCommands.apply(resolved([command("native.newNote", keys: [chord])]), to: menu)
            XCTAssertEqual(NativeCommands.chord(try item("New Note", in: menu)), chord)
        }
    }

    func testAKeptDefaultIsLeftAloneSoAppKitsOwnChangesSurvive() throws {
        let menu = MainMenu.make()
        let item = try item("New Note", in: menu)
        item.keyEquivalentModifierMask = [.command]
        let keys = NativeCommands.all().map { ResolvedCommand(id: $0.id, title: $0.title, place: $0.place, group: $0.group, keys: $0.defaultKeys, defaultKeys: $0.defaultKeys) }
        let before = menu.items.flatMap { $0.submenu?.items ?? [] }.map(\.keyEquivalent)
        NativeCommands.apply(resolved(keys), to: menu)
        XCTAssertEqual(menu.items.flatMap { $0.submenu?.items ?? [] }.map(\.keyEquivalent), before)
    }

    func testMoreKeysThanItemsAddsAHiddenItem() throws {
        let menu = MainMenu.make()
        NativeCommands.apply(resolved([command("native.newNote", keys: [cmdJ, KeyChord(key: "k", mods: [.ctrl, .cmd])])]), to: menu)
        let items = menu.items.flatMap { $0.submenu?.items ?? [] }.filter { $0.title == "New Note" }
        XCTAssertEqual(items.compactMap(NativeCommands.chord), [cmdJ, KeyChord(key: "k", mods: [.ctrl, .cmd])])
        XCTAssertEqual(items.map(\.isHidden), [false, true])
        XCTAssertEqual(items.last?.allowsKeyEquivalentWhenHidden, true)
    }

    /// The panel's key monitor runs ahead of the menu, so it has to learn a rebind too.
    func testFullScreenFollowsARebindAndDropsTheOldKeys() throws {
        let panel = PanelController(editor: NSView(), list: NSView())
        panel.fullScreenChords = [cmdJ]
        let event = { (flags: NSEvent.ModifierFlags, letter: String) in
            try XCTUnwrap(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: flags, timestamp: 0, windowNumber: 0, context: nil, characters: letter, charactersIgnoringModifiers: letter, isARepeat: false, keyCode: letter == "j" ? 38 : 3))
        }
        XCTAssertTrue(panel.isFullScreenKey(try event(.command, "j")))
        XCTAssertFalse(panel.isFullScreenKey(try event([.control, .command], "f")))
        XCTAssertFalse(panel.isFullScreenKey(try event([.command, .shift], "j")))
    }

    func testTheModelSendsTheFileAndHandsBackThePagesAnswer() async throws {
        let editor = FakeEditor()
        editor.bindingsReply = resolved([command("native.newNote", keys: [cmdJ])])
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.bindingsFile = file
        var told: [(ResolvedKeys, String?)] = []
        model.onKeysResolved = { told.append(($0, $1)) }
        try write(#"{"version": 1, "bindings": {"native.newNote": [{"key": "j", "mods": ["cmd"]}]}}"#)
        await model.loadBindings()
        XCTAssertEqual(editor.sent, [.bindings(Bindings(bindings: ["native.newNote": [cmdJ]]))])
        XCTAssertEqual(told.map(\.0), [editor.bindingsReply])
        XCTAssertNil(told[0].1)
    }

    /// A file that was fine and then breaks must take its old bindings away, or the keys and Settings disagree.
    func testABrokenFileSendsTheDefaultsAndItsReason() async throws {
        let editor = FakeEditor()
        editor.bindingsReply = resolved([])
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.bindingsFile = file
        var problems: [String?] = []
        model.onKeysResolved = { problems.append($1) }
        try write("not json")
        await model.loadBindings()
        XCTAssertEqual(editor.sent, [.bindings(Bindings(bindings: [:]))])
        XCTAssertEqual(problems, ["keybindings.json is not valid JSON."])
    }

    func testIsolatedRunsSendNoBindings() async throws {
        let editor = FakeEditor()
        editor.bindingsReply = resolved([])
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        await model.loadBindings()
        XCTAssertEqual(editor.sent, [.bindings(Bindings(bindings: [:]))])
    }

    func testAChangeToTheFileIsPickedUp() async throws {
        let editor = FakeEditor()
        editor.bindingsReply = resolved([])
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.bindingsFile = file
        model.watchBindings()
        addTeardownBlock { await model.stopWatchingBindings() }
        try await Task.sleep(for: .milliseconds(300))
        try write(#"{"version": 1, "bindings": {"native.newNote": null}}"#)
        for _ in 0..<60 where editor.sent.isEmpty { try await Task.sleep(for: .milliseconds(50)) }
        XCTAssertEqual(editor.sent.first, .bindings(Bindings(bindings: ["native.newNote": nil])))
    }
}
