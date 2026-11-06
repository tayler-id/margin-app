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
        panel.open(below: nil)
        addTeardownBlock { await panel.close().value }
        return panel
    }

    func testThePaletteHasItsKeyInTheMenu() throws {
        let command = try XCTUnwrap(NativeCommands.all().first { $0.id == "native.showPalette" })
        XCTAssertEqual(command.title, "Command Palette…")
        XCTAssertEqual(command.defaultKeys, [KeyChord(key: "a", mods: [.shift, .cmd])])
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

    /// ⌘⇧A closing the palette must not record the page as where the keyboard came from.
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

    func testThePagesCloseReachesTheHost() async throws {
        let host = EditorHost(webRoot: FileManager.default.temporaryDirectory.appendingPathComponent("no-web-\(UUID().uuidString)"))
        var closed: [PaletteClosed] = []
        host.onPaletteClosed = { closed.append($0) }
        _ = await host.receive(["type": "paletteClosed", "ran": "native", "id": "native.newNote"])
        _ = await host.receive(["type": "paletteClosed", "ran": "nothing"])
        XCTAssertEqual(closed, [PaletteClosed(ran: .native, id: "native.newNote"), PaletteClosed(ran: .nothing)])
    }
}
