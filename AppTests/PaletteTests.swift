import AppKit
import XCTest
@testable import Margin

@MainActor
final class PaletteTests: XCTestCase {
    private final class Target: NSObject, NSMenuItemValidation {
        var ran: [String] = []
        var enabled = true
        @objc func newNote(_ sender: Any?) { ran.append("new") }
        func validateMenuItem(_ item: NSMenuItem) -> Bool { enabled }
    }

    private func menu(target: Target) -> NSMenu {
        let main = NSMenu()
        let top = NSMenuItem(title: "Note", action: nil, keyEquivalent: "")
        let note = NSMenu(title: "Note")
        note.addItem(withTitle: "New Note", action: #selector(Target.newNote(_:)), keyEquivalent: "n").target = target
        top.submenu = note
        main.addItem(top)
        return main
    }

    private func openPanel() -> PanelController {
        let panel = PanelController(editor: NSView(), list: NSView())
        panel.present = { _ in }
        panel.orderOut = { _ in }
        panel.activate = {}
        panel.yieldFocus = {}
        panel.open()
        addTeardownBlock { await panel.close().value }
        return panel
    }

    func testThePaletteHasItsKeyInTheMenu() throws {
        let command = try XCTUnwrap(NativeCommands.all().first { $0.id == "native.showPalette" })
        XCTAssertEqual(command.title, "Command Palette…")
        XCTAssertEqual(command.defaultKeys, [KeyChord(key: "p", mods: [.shift, .cmd])])
    }

    /// The owner chose ⇧⌘P for the palette, which was Pin Panel's key, so the pin moved to ⌃⌘P.
    /// It is Keep on Top since M40.2.
    func testKeepOnTopIsOnControlCommandP() throws {
        let command = try XCTUnwrap(NativeCommands.all().first { $0.id == "native.togglePin" })
        XCTAssertEqual(command.title, "Keep on Top")
        XCTAssertEqual(command.defaultKeys, [KeyChord(key: "p", mods: [.ctrl, .cmd])])
    }

    func testRunningACommandSendsItsMenuItemsAction() {
        let target = Target()
        XCTAssertTrue(NativeCommands.run("native.newNote", in: menu(target: target)))
        XCTAssertEqual(target.ran, ["new"])
    }

    func testADisabledCommandDoesNotRun() {
        let target = Target()
        target.enabled = false
        XCTAssertFalse(NativeCommands.run("native.newNote", in: menu(target: target)))
        XCTAssertEqual(target.ran, [])
    }

    func testAnUnknownCommandRunsNothing() {
        let target = Target()
        XCTAssertFalse(NativeCommands.run("native.gone", in: menu(target: target)))
        XCTAssertEqual(target.ran, [])
    }

    /// The page's field cannot take typing until the web view has the keyboard.
    func testThePaletteTakesTheKeyboardAndEscGivesItBackToTheSearchField() {
        let panel = openPanel()
        let page = NSTextView()
        panel.panel.contentView?.addSubview(page)
        panel.focusSearch()
        panel.giveKeysToPalette(page)
        XCTAssertTrue(panel.panel.firstResponder === page)
        panel.paletteClosed(restore: true)
        XCTAssertNotNil(panel.searchField.currentEditor(), "the search field has the keyboard again")
    }

    /// A command that ran in the page leaves the caret in the note.
    func testACommandRunInThePageLeavesTheKeyboardThere() {
        let panel = openPanel()
        let page = NSTextView()
        panel.panel.contentView?.addSubview(page)
        panel.focusSearch()
        panel.giveKeysToPalette(page)
        panel.paletteClosed(restore: false)
        XCTAssertTrue(panel.panel.firstResponder === page)
        XCTAssertNil(panel.searchField.currentEditor())
    }

    /// ⇧⌘P closing the palette must not record the page as where the keyboard came from.
    func testASecondOpenKeepsWhereTheKeyboardCameFrom() {
        let panel = openPanel()
        let page = NSTextView()
        panel.panel.contentView?.addSubview(page)
        panel.focusSearch()
        panel.giveKeysToPalette(page)
        panel.giveKeysToPalette(page)
        panel.paletteClosed(restore: true)
        XCTAssertNotNil(panel.searchField.currentEditor())
    }

    /// M13-P2-5: ⌘L while the palette is open moves the keyboard, and the page's close must not undo it.
    func testAMoveWhileThePaletteIsOpenStands() {
        let panel = openPanel()
        let page = NSTextView()
        let other = NSTextView()
        panel.panel.contentView?.addSubview(page)
        panel.panel.contentView?.addSubview(other)
        panel.focusSearch()
        panel.giveKeysToPalette(page)
        panel.panel.makeFirstResponder(other)
        panel.paletteClosed(restore: true)
        XCTAssertTrue(panel.panel.firstResponder === other)
    }

    /// M13-P2-4: a page in an ordered-out panel may never see a blur, so native closes the palette itself.
    func testThePanelClosingOverThePaletteTellsThePageAndForgetsTheKeyboard() async {
        let panel = openPanel()
        let page = NSTextView()
        panel.panel.contentView?.addSubview(page)
        var told = 0
        panel.onClosedOverPalette = { told += 1 }
        panel.focusSearch()
        panel.giveKeysToPalette(page)
        await panel.close().value
        XCTAssertEqual(told, 1)
        panel.open()
        await panel.close().value
        XCTAssertEqual(told, 1, "a close with no palette open says nothing")
    }

    func testThePagesCloseReachesTheHost() async throws {
        let host = EditorHost(webRoot: FileManager.default.temporaryDirectory.appendingPathComponent("no-web-\(UUID().uuidString)"))
        var closed: [PaletteClosed] = []
        host.onPaletteClosed = { closed.append($0) }
        _ = await host.receive(["type": "paletteClosed", "ran": "native", "id": "native.newNote"])
        _ = await host.receive(["type": "paletteClosed", "ran": "nothing"])
        XCTAssertEqual(closed, [PaletteClosed(ran: .native, id: "native.newNote"), PaletteClosed(ran: .nothing)])
    }
}
