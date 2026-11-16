import AppKit
import ServiceManagement
import XCTest
@testable import Margin

// M24.396: what earlier reviews found in the native app, its menus and Settings.

@MainActor
final class AppAndSettingsTests: XCTestCase {
    private let screen = NSRect(x: 0, y: 0, width: 1440, height: 875)

    /// M7-P3-1: ⌘+ and ⌘= were two items of one title, so the View menu showed Bigger twice.
    func testTheViewMenuShowsBiggerOnceAndBothKeysStillWork() throws {
        let view = try XCTUnwrap(MainMenu.make().items.first { $0.submenu?.title == "View" }?.submenu)
        XCTAssertEqual(view.items.filter { $0.title == "Bigger" && !$0.isHidden }.map(\.keyEquivalent), ["+"])
        let equals = try XCTUnwrap(view.items.first { $0.keyEquivalent == "=" && $0.keyEquivalentModifierMask == .command })
        XCTAssertEqual([equals.isHidden, equals.allowsKeyEquivalentWhenHidden], [true, true])
        XCTAssertEqual(equals.action, #selector(AppDelegate.biggerText(_:)))
    }

    /// M33.1: Edit Without Marks shows its checkmark, and waits on hidden syntax, which it takes a step further.
    func testEditWithoutMarksShowsItsStateAndIsDimmedWhileHiddenSyntaxIsOff() async throws {
        let delegate = try XCTUnwrap(NSApp.delegate as? AppDelegate)
        let items = NSApp.mainMenu?.items.compactMap(\.submenu).flatMap(\.items) ?? []
        let item = try XCTUnwrap(items.first { $0.action == #selector(AppDelegate.toggleEditWithoutMarks(_:)) })
        let hide = try XCTUnwrap(items.first { $0.action == #selector(AppDelegate.toggleHideSyntax(_:)) })
        let settle = { try await Task.sleep(for: .milliseconds(300)) }
        _ = delegate.validateMenuItem(hide)
        if hide.state == .off { delegate.toggleHideSyntax(nil); try await settle() }
        XCTAssertTrue(delegate.validateMenuItem(item), "on while hidden syntax is on")
        let before = item.state
        delegate.toggleEditWithoutMarks(nil)
        try await settle()
        _ = delegate.validateMenuItem(item)
        XCTAssertNotEqual(item.state, before)
        delegate.toggleEditWithoutMarks(nil)
        try await settle()
        _ = delegate.validateMenuItem(item)
        XCTAssertEqual(item.state, before)
        delegate.toggleHideSyntax(nil)
        try await settle()
        XCTAssertFalse(delegate.validateMenuItem(item), "dimmed while hidden syntax is off")
        delegate.toggleHideSyntax(nil)
        try await settle()
    }

    /// M12b-P2-6: the checkmark beside Hide Markdown Syntax was never read by a test.
    func testHideMarkdownSyntaxShowsItsStateInTheViewMenu() async throws {
        let delegate = try XCTUnwrap(NSApp.delegate as? AppDelegate)
        let item = try XCTUnwrap(NSApp.mainMenu?.items.compactMap(\.submenu).flatMap(\.items).first { $0.action == #selector(AppDelegate.toggleHideSyntax(_:)) })
        _ = delegate.validateMenuItem(item)
        let before = item.state
        delegate.toggleHideSyntax(nil)
        try await Task.sleep(for: .milliseconds(300))
        _ = delegate.validateMenuItem(item)
        XCTAssertNotEqual(item.state, before)
        delegate.toggleHideSyntax(nil)
        try await Task.sleep(for: .milliseconds(300))
        _ = delegate.validateMenuItem(item)
        XCTAssertEqual(item.state, before)
    }

    /// M8-P2-4: the unit test host ran the real app delegate against the user's settings.
    func testTheTestHostsSettingsAreItsOwnInMemory() throws {
        let delegate = try XCTUnwrap(NSApp.delegate as? AppDelegate)
        XCTAssertTrue(delegate.settingsInMemory)
    }

    /// M8-P3-1: a refused name and its sentence were still there when Settings opened again.
    func testOpeningSettingsAgainShowsTheSavedNameAndNoSentence() {
        let model = SettingsModel()
        model.show(attachmentsFolder: "attachments", extraExtensions: [])
        XCTAssertEqual(model.attachmentsDraft, "attachments")
        model.attachmentsDraft = "a/b"
        model.submit(attachmentsFolder: model.attachmentsDraft)
        XCTAssertNotNil(model.attachmentsProblem)
        model.show(attachmentsFolder: "attachments", extraExtensions: [])
        XCTAssertEqual(model.attachmentsDraft, "attachments")
        XCTAssertNil(model.attachmentsProblem)
    }

    /// M8-P3-2: one failed registration kept the first launch from ever trying again.
    func testAFailedFirstRegistrationIsTriedAgainNextLaunch() throws {
        final class Refusing: LoginItem {
            var isEnabled = false
            var awaitsApproval = false
            var tries = 0
            func setEnabled(_ on: Bool) throws {
                tries += 1
                throw CocoaError(.featureUnsupported)
            }
        }
        let settings = AppSettings(defaults: MemorySettings())
        let item = Refusing()
        let installed = URL(fileURLWithPath: "/Applications/Margin.app")
        LoginItemDefault.applyOnce(to: item, settings: settings, bundle: installed)
        LoginItemDefault.applyOnce(to: item, settings: settings, bundle: installed)
        XCTAssertEqual(item.tries, 2)
        XCTAssertFalse(settings.loginItemDefaulted)
    }

    /// M8-P3-2: a registration waiting for approval read as off, so the switch snapped back with no word.
    func testARegistrationThatWaitsForApprovalSaysWhereToAllowIt() {
        let service = SystemLoginItem.Service(register: {}, unregister: {}, status: { .requiresApproval })
        let item = SystemLoginItem(bundle: URL(fileURLWithPath: "/Applications/Margin.app"), service: service)
        XCTAssertTrue(item.awaitsApproval)
        XCTAssertEqual(LoginItemDefault.sentence(for: item), "Allow Margin in System Settings, under General and then Login Items.")
        let waiting = MemoryLoginItem()
        XCTAssertNil(LoginItemDefault.sentence(for: waiting))
    }

    private func panelOffScreen() -> PanelController {
        let panel = PanelController(editor: NSView(), list: NSView())
        let screen = screen
        panel.screenFrame = { _ in screen }
        panel.activate = {}
        panel.yieldFocus = {}
        return panel
    }

    /// M8-P3-5: a second hotkey press while the panel closed closed it again, and it stayed hidden.
    func testAToggleWhileThePanelClosesOpensItAgain() async throws {
        let panel = panelOffScreen()
        var presented = 0
        var orderedOut = 0
        panel.present = { _ in presented += 1 }
        panel.orderOut = { _ in orderedOut += 1 }
        panel.visible = { true }
        panel.beforeClose = { try? await Task.sleep(for: .milliseconds(100)) }
        panel.close()
        panel.toggle(below: nil)
        try await Task.sleep(for: .milliseconds(400))
        XCTAssertEqual([presented, orderedOut], [1, 0])
    }

    /// M8-P3-5: a fade that ends after the panel opened again took it off the screen.
    func testAFadeThatEndsAfterThePanelOpenedAgainLeavesItAlone() {
        let panel = MarginPanel(contentRect: NSRect(x: 0, y: 0, width: 400, height: 300), styleMask: [.nonactivatingPanel], backing: .buffered, defer: true)
        panel.alphaValue = 0.4
        panel.openings = 2
        PanelController.finishFadeOut(panel, resting: NSRect(x: 50, y: 50, width: 400, height: 300), since: 1)
        XCTAssertEqual(panel.alphaValue, 0.4, accuracy: 0.001)
        XCTAssertEqual(panel.frame.origin, .zero)
        PanelController.finishFadeOut(panel, resting: NSRect(x: 50, y: 50, width: 400, height: 300), since: 2)
        XCTAssertEqual(panel.alphaValue, 1, accuracy: 0.001)
        XCTAssertEqual(panel.frame.origin, CGPoint(x: 50, y: 50))
    }

    /// M13-P3-3: a full screen chord with Shift on a digit, or with Return, never matched, since
    /// the key read was the one Shift makes.
    func testAFullScreenChordWithShiftOnADigitOrWithReturnMatches() throws {
        let panel = panelOffScreen()
        panel.fullScreenChords = [KeyChord(key: "8", mods: [.shift, .cmd]), KeyChord(key: "Enter", mods: [.ctrl, .cmd])]
        let star = try XCTUnwrap(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [.shift, .command], timestamp: 0, windowNumber: 0, context: nil, characters: "*", charactersIgnoringModifiers: "*", isARepeat: false, keyCode: 28))
        let enter = try XCTUnwrap(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [.control, .command], timestamp: 0, windowNumber: 0, context: nil, characters: "\r", charactersIgnoringModifiers: "\r", isARepeat: false, keyCode: 36))
        XCTAssertEqual([panel.isFullScreenKey(star), panel.isFullScreenKey(enter)], [true, true])
    }

    /// M13-P3-5: the keyboard went to the page before the palette was asked for, and stayed there
    /// when the ask failed.
    func testAPaletteThePageCouldNotShowGivesTheKeyboardBack() async {
        let panel = panelOffScreen()
        panel.present = { _ in }
        panel.orderOut = { _ in }
        panel.open(below: nil)
        let page = NSTextView()
        panel.panel.contentView?.addSubview(page)
        panel.focusSearch()
        await panel.showPalette(page) { throw CocoaError(.featureUnsupported) }
        XCTAssertNotNil(panel.searchField.currentEditor(), "the search field has the keyboard again")
        await panel.close().value
    }

    /// M13-P3-4: a palette Enter on a command that could not run closed the palette and said nothing.
    func testACommandThatCannotRunNowIsNamed() {
        final class Target: NSObject, NSMenuItemValidation {
            var enabled = false
            @objc func renameNote(_ sender: Any?) {}
            func validateMenuItem(_ item: NSMenuItem) -> Bool { enabled }
        }
        let target = Target()
        let main = NSMenu()
        let top = NSMenuItem(title: "Note", action: nil, keyEquivalent: "")
        let note = NSMenu(title: "Note")
        note.addItem(withTitle: "Rename Note", action: #selector(Target.renameNote(_:)), keyEquivalent: "r").target = target
        top.submenu = note
        main.addItem(top)
        XCTAssertEqual(NativeCommands.unavailable("native.renameNote", in: main), "Rename Note can't be used right now.")
        target.enabled = true
        XCTAssertNil(NativeCommands.unavailable("native.renameNote", in: main))
        XCTAssertNil(NativeCommands.unavailable("native.gone", in: main))
    }
}

/// M13-P2-6: the header's mode buttons, New Note's tooltip, the row menu and the empty folder's
/// hints showed the keys Margin ships with after a rebind.
@MainActor
final class KeyLabelTests: XCTestCase {
    private func command(_ id: String, _ key: String, _ mods: [KeyMod]) -> ResolvedCommand {
        ResolvedCommand(id: id, title: id, place: .panel, group: "Note", keys: [KeyChord(key: key, mods: mods)], defaultKeys: [], fixed: nil)
    }

    private var rebound: KeyLabels {
        KeyLabels(ResolvedKeys(commands: [
            command("native.newNote", "n", [.shift, .cmd]),
            command("native.showEditor", "1", [.alt, .cmd]),
            command("native.showEditorAndPreview", "2", [.alt, .cmd]),
            command("native.showPreview", "3", [.alt, .cmd]),
            command("native.renameNote", "e", [.alt, .cmd]),
            command("native.togglePinNote", "p", [.alt, .cmd]),
            command("native.revealNote", "r", [.shift, .cmd]),
            command("native.trashNote", "Backspace", [.cmd]),
            command("native.showShortcuts", "/", [.alt, .cmd]),
            command("native.showSettings", ",", [.cmd]),
        ], conflicts: [], textSystem: []))
    }

    func testTheLabelsComeFromTheResolvedTable() {
        XCTAssertEqual([rebound.label("native.newNote"), rebound.label("native.trashNote"), rebound.label("native.gone")], ["⇧⌘N", "⌘⌫", nil])
    }

    func testNewNotesTooltipAndTheModeButtonsShowTheReboundKeys() {
        let footer = ListFooter()
        footer.showKeys(rebound)
        XCTAssertEqual(footer.newNote.toolTip, "New Note ⇧⌘N")
        let header = EditorHeader()
        header.showKeys(rebound)
        XCTAssertEqual(header.modes.map(\.toolTip), ["Editor ⌥⌘1", "Split ⌥⌘2", "Preview ⌥⌘3"])
    }

    func testTheRowMenuShowsTheReboundKeys() throws {
        let list = NoteListController()
        list.show([NoteMeta(id: NoteID(relativePath: "A.md"), title: "A", folder: "", modified: Date(timeIntervalSince1970: 0), size: 1, created: nil)], query: "A")
        list.rowKeys = rebound
        list.fillRowMenu(list.rowMenu, row: 0)
        let rename = try XCTUnwrap(list.rowMenu.items.first { $0.title == "Rename…" })
        XCTAssertEqual(rename.keyEquivalent, "e")
        XCTAssertEqual(rename.keyEquivalentModifierMask, [.option, .command])
    }

    func testTheEmptyFoldersHintsShowTheReboundKeys() {
        let view = EmptyFolderView(hotkey: nil, keys: rebound)
        XCTAssertEqual(view.hints.map(\.keys.keys), [["⌥", "⌘", "/"], ["⌘", ","]])
    }
}

/// What earlier reviews found in how Margin keeps database connections.
@MainActor
final class DatabaseFindingsTests: XCTestCase {
    private var folder: URL!
    private var file: URL { folder.appendingPathComponent("connections.json") }

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("DatabaseFindingsTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
    }

    private func connection(_ name: String = "staging", writes: Bool = false) -> Connection {
        Connection(id: UUID(), name: name, engine: .sqlite, host: "", port: nil, database: folder.appendingPathComponent("test.db").path, user: nil, environment: .development, allowWrites: writes)
    }

    /// The Keychain's items by account, with an add and an update that fail when told to.
    private final class FakeKeychain: @unchecked Sendable {
        var items: [String: Data] = [:]
        var failing: OSStatus?

        var calls: KeychainPasswords.Calls {
            var calls = KeychainPasswords.Calls()
            let account = { (query: CFDictionary) in ((query as NSDictionary)[kSecAttrAccount as String] as? String) ?? "" }
            calls.add = { [self] query in
                if let failing { return failing }
                guard items[account(query)] == nil else { return errSecDuplicateItem }
                items[account(query)] = (query as NSDictionary)[kSecValueData as String] as? Data
                return errSecSuccess
            }
            calls.update = { [self] query, changes in
                if let failing { return failing }
                guard items[account(query)] != nil else { return errSecItemNotFound }
                items[account(query)] = (changes as NSDictionary)[kSecValueData as String] as? Data
                return errSecSuccess
            }
            calls.delete = { [self] query in items.removeValue(forKey: account(query)) == nil ? errSecItemNotFound : errSecSuccess }
            return calls
        }
    }

    /// M27-P3-4: a write deleted the saved password before it added the new one, so a failed add lost it.
    func testAPasswordWriteThatFailsKeepsTheOneSaved() throws {
        let keychain = FakeKeychain()
        var passwords = KeychainPasswords()
        passwords.calls = keychain.calls
        let id = UUID()
        try passwords.write("old", for: id)
        keychain.failing = errSecInteractionNotAllowed
        XCTAssertThrowsError(try passwords.write("new", for: id))
        XCTAssertEqual(keychain.items[id.uuidString], Data("old".utf8))
        keychain.failing = nil
        try passwords.write("new", for: id)
        XCTAssertEqual(keychain.items[id.uuidString], Data("new".utf8))
    }

    /// M27-P3-4: a remove whose Keychain delete failed said the connection could not be saved, though it was gone.
    func testARemoveThatLeavesThePasswordSaysSo() throws {
        final class Stuck: ConnectionPasswords, @unchecked Sendable {
            func read(_ id: UUID) -> String? { nil }
            func write(_ password: String, for id: UUID) throws {}
            func delete(_ id: UUID) throws { throw CocoaError(.fileWriteNoPermission) }
        }
        let store = ConnectionStore(file: file, passwords: Stuck())
        let saved = connection()
        try store.add(saved, password: nil)
        XCTAssertEqual(DatabaseController(store: store).remove(saved.id), "Margin removed the connection, and could not delete its password from the Keychain.")
        XCTAssertEqual(try store.load(), [])
    }

    /// M27-P3-5: a damaged connections.json answered "No connection named staging on this Mac."
    func testADamagedConnectionsFileIsNamedWhereANoteAsksForAConnection() async throws {
        try Data("not json".utf8).write(to: file)
        let runner = DatabaseRunner(store: ConnectionStore(file: file, passwords: MemoryPasswords()))
        let said = "Margin cannot read connections.json, so it does not know staging. Settings, under Databases, says why."
        XCTAssertEqual(runner.target(named: "staging"), QueryTargetReply(target: nil, problem: said))
        let run = await runner.run(RunQuery(connection: "staging", sql: "SELECT 1", confirmed: false))
        XCTAssertEqual(run.failure, said)
        let schema = await runner.schema(named: "staging")
        XCTAssertEqual(schema.failure, said)
    }

    /// M27-P3-6: a removed connection, or one whose writes went off, kept its session open on its server.
    func testARemovedOrChangedConnectionLetsItsSessionGo() async throws {
        final class Box: @unchecked Sendable { var closed = 0 }
        final class Driver: DatabaseDriver, @unchecked Sendable {
            let box: Box
            init(_ box: Box) { self.box = box }
            deinit { box.closed += 1 }
            func open(_ connection: Connection, password: String?) async throws {}
            func run(_ sql: String, limit: Int, timeout: Duration) async throws -> QueryResult { QueryResult(columns: ["1"], rows: [["1"]]) }
            func cancel() async {}
            func schema() async throws -> String { "" }
        }
        let store = ConnectionStore(file: file, passwords: MemoryPasswords())
        let saved = connection(writes: true)
        try store.add(saved, password: nil)
        let box = Box()
        let runner = DatabaseRunner(store: store)
        runner.makeDriver = { _ in Driver(box) }
        _ = await runner.run(RunQuery(connection: "staging", sql: "UPDATE t SET a = 1", confirmed: true))
        _ = await runner.run(RunQuery(connection: "staging", sql: "SELECT 1", confirmed: false))
        var edited = saved
        edited.allowWrites = false
        try store.update(edited, password: nil)
        runner.prune()
        XCTAssertEqual(box.closed, 1, "the write session goes, and the read-only one stays")
        try store.remove(saved.id)
        runner.prune()
        XCTAssertEqual(box.closed, 2)
    }

    /// M27-P3-9: Remove took a connection and its password with no question.
    func testRemoveAsksFirstAndANoKeepsTheConnection() async {
        let window = SettingsModel()
        let saved = connection()
        window.show(connections: [saved], problem: nil)
        var removed: [UUID] = []
        var asked: [String] = []
        window.onRemoveConnection = { removed.append($0) }
        window.onConfirmRemove = { name in
            asked.append(name)
            return false
        }
        await window.removeConnection(saved.id)
        XCTAssertEqual([asked, removed.map(\.uuidString)], [["staging"], []])
        window.onConfirmRemove = { _ in true }
        await window.removeConnection(saved.id)
        XCTAssertEqual(removed, [saved.id])
    }
}
