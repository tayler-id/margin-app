import XCTest
@testable import Margin

/// M24.602: the editor header's ⋯ menu as Settings' Note menu arranges it, with palette commands
/// added to it and Move to Trash last.
@MainActor
final class NoteMenuTests: XCTestCase {
    private let builtIn = ["note.pin", "note.rename", "note.reveal", "note.copyHTML", "note.share", "note.export", "note.print", "note.fullScreen"]
    private let commands = [
        ResolvedCommand(id: "editor.checkAccessibility", title: "Check Accessibility", place: .editor, group: "Edit", keys: [], defaultKeys: []),
        ResolvedCommand(id: "native.exportDiagram", title: "Export Diagram…", place: .panel, group: "Note", keys: [], defaultKeys: []),
    ]

    func testTheFirstMenuIsTheOneTheHeaderHadWithEveryItemShown() {
        XCTAssertEqual(NoteMenu.defaults.map(\.id), builtIn)
        XCTAssertEqual(NoteMenu.defaults.filter(\.shown).count, builtIn.count)
    }

    func testACommandIsAddedOnceAtTheEndShownAndOnlyAnAddedOneIsRemoved() {
        let added = NoteMenu.added(NoteMenu.defaults, "editor.checkAccessibility")
        XCTAssertEqual(added.last, NoteMenuItem(id: "editor.checkAccessibility", shown: true))
        XCTAssertEqual(NoteMenu.added(added, "editor.checkAccessibility"), added, "not twice")
        XCTAssertEqual(NoteMenu.removed(added, at: added.count - 1), NoteMenu.defaults)
        XCTAssertEqual(NoteMenu.removed(added, at: 0), added, "a built-in item is hidden, not removed")
        XCTAssertEqual(NoteMenu.moved(added, at: added.count - 1, by: -1).suffix(2).map(\.id), ["editor.checkAccessibility", "note.fullScreen"])
    }

    func testTheEntriesAreTheShownItemsWithTheirTitlesAndACommandMarginDoesNotHaveIsLeftOut() {
        var items = NoteMenu.added(NoteMenu.added(NoteMenu.defaults, "native.exportDiagram"), "editor.gone")
        items[1].shown = false
        XCTAssertEqual(NoteMenu.entries(items, commands: commands).map(\.title), ["Pin Note", "Reveal in Finder", "Copy as HTML", "Share…", "Export…", "Print…", "Enter Full Screen", "Export Diagram…"])
        XCTAssertEqual(NoteMenu.title(of: "editor.checkAccessibility", commands: commands), "Check Accessibility")
    }

    func testAKeptListLeavesOutARepeatAndAddsABuiltInItemItLacks() {
        let kept = [NoteMenuItem(id: "note.print", shown: true), NoteMenuItem(id: "editor.checkAccessibility", shown: true), NoteMenuItem(id: "note.print", shown: false)]
        let menu = NoteMenu.normalized(kept)
        XCTAssertEqual(Array(menu.prefix(3)), [NoteMenuItem(id: "note.print", shown: true), NoteMenuItem(id: "editor.checkAccessibility", shown: true), NoteMenuItem(id: "note.pin", shown: true)])
        XCTAssertEqual(menu.count, builtIn.count + 1)
    }

    func testSettingsKeepTheMenuAndAnUnreadableOneGivesTheFirst() {
        let storage = MemorySettings()
        XCTAssertEqual(AppSettings(defaults: storage).noteMenu, NoteMenu.defaults)
        let menu = NoteMenu.added(NoteMenu.moved(NoteMenu.defaults, at: 6, by: -6), "native.exportDiagram")
        AppSettings(defaults: storage).noteMenu = menu
        XCTAssertEqual(AppSettings(defaults: storage).noteMenu, menu)
        storage.set("not a list", forKey: "noteMenu")
        XCTAssertEqual(AppSettings(defaults: storage).noteMenu, NoteMenu.defaults)
    }

    func testSettingsWindowShowsMovesAddsRemovesAndRestoresAndReportsEachChange() {
        let window = SettingsModel()
        var reported: [[NoteMenuItem]] = []
        window.onNoteMenuChange = { reported.append($0) }
        window.show(noteMenu: NoteMenu.defaults)
        window.setNoteMenuItem(at: 3, shown: false)
        window.moveNoteMenuItem(at: 2, by: 1)
        window.addNoteMenuCommand("editor.checkAccessibility")
        window.removeNoteMenuItem(at: window.noteMenu.count - 1)
        XCTAssertEqual(window.noteMenu.prefix(4), [NoteMenuItem(id: "note.pin", shown: true), NoteMenuItem(id: "note.rename", shown: true), NoteMenuItem(id: "note.copyHTML", shown: false), NoteMenuItem(id: "note.reveal", shown: true)])
        window.restoreNoteMenu()
        XCTAssertEqual(window.noteMenu, NoteMenu.defaults)
        XCTAssertEqual(reported.count, 5)
        XCTAssertEqual(reported.dropFirst(2).first?.last, NoteMenuItem(id: "editor.checkAccessibility", shown: true))
    }

    func testAddCommandOffersThePalettesCommandsTheMenuLacksByTitle() {
        let window = SettingsModel()
        let row = { (id: String, title: String, place: CommandPlace, fixed: Bool?) in ResolvedCommand(id: id, title: title, place: place, group: "Note", keys: [], defaultKeys: [], fixed: fixed) }
        let list = [
            row("native.exportDiagram", "Export Diagram…", .panel, nil), row("editor.checkAccessibility", "Check Accessibility", .editor, nil),
            row("search.next", "Select the next note", .search, true), row("editor.continueList", "Continue a list or quote", .editor, true),
            row("editor.agentContext", "Agent Context", .editor, nil),
        ]
        window.show(shortcuts: ResolvedKeys(commands: list, conflicts: [], textSystem: []), problem: nil)
        window.show(noteMenu: NoteMenu.added(NoteMenu.defaults, "editor.agentContext"))
        XCTAssertEqual(window.commandsToAdd(matching: "").map(\.title), ["Check Accessibility", "Export Diagram…"], "by title, without what the menu holds or a key of its own")
        XCTAssertEqual(window.commandsToAdd(matching: "diag").map(\.id), ["native.exportDiagram"])
    }

    func testTheHeaderDrawsTheEntriesWithFullScreenAndTrashApartAndReportsAnAddedCommand() {
        let header = EditorHeader()
        var actions: [EditorHeader.Action] = []
        header.onAction = { actions.append($0) }
        var items = NoteMenu.added(NoteMenu.defaults, "editor.checkAccessibility")
        items = NoteMenu.moved(items, at: items.count - 1, by: -1)
        items[2].shown = false
        header.show(menu: NoteMenu.entries(items, commands: commands))
        let shown = header.noteMenu.itemArray.dropFirst()
        XCTAssertEqual(shown.map { $0.isSeparatorItem ? "-" : $0.title }, ["Pin Note", "Rename…", "Copy as HTML", "Share…", "Export…", "Print…", "Check Accessibility", "-", "Enter Full Screen", "-", "Margin Help", "-", "Move to Trash"])
        for item in shown where !item.isSeparatorItem {
            header.noteMenu.menu?.performActionForItem(at: header.noteMenu.index(of: item))
        }
        XCTAssertEqual(actions, [.pin, .rename, .copyHTML, .share, .export, .print, .command("editor.checkAccessibility"), .fullScreen, .help, .trash])
        header.show(menu: NoteMenu.entries(NoteMenu.moved(NoteMenu.defaults, at: 7, by: -7), commands: commands))
        XCTAssertEqual(header.noteMenu.itemArray.dropFirst().prefix(3).map { $0.isSeparatorItem ? "-" : $0.title }, ["Enter Full Screen", "Pin Note", "Rename…"], "no separator before Full Screen when it is first")
    }

    func testAnAddedPageCommandGoesToThePage() async {
        let editor = FakeEditor()
        let model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        await model.runPageCommand("editor.checkAccessibility")
        XCTAssertEqual(editor.sent, [.runCommand(RunCommand(name: "editor.checkAccessibility"))])
    }
}
