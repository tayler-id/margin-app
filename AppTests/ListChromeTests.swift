import AppKit
import XCTest
@testable import Margin

/// SPEC "Panel anatomy": the list header with the folder menu (U6) and the list footer with the
/// count and the New Note button (U7).
@MainActor
final class ListChromeTests: XCTestCase {
    private let home = FileManager.default.homeDirectoryForCurrentUser
    private let groceries = NoteMeta(id: NoteID(relativePath: "Groceries.md"), title: "Groceries", folder: "", modified: Date(timeIntervalSince1970: 3000), size: 1)
    private let gross = NoteMeta(id: NoteID(relativePath: "Gross.md"), title: "Gross", folder: "", modified: Date(timeIntervalSince1970: 2000), size: 1)

    private func titles(_ menu: NSPopUpButton) -> [String] {
        menu.itemArray.map { $0.isSeparatorItem ? "-" : $0.title }
    }

    func testTheFolderMenuShowsAllNotesWithTheRootAsItsSubtitleAndEndsWithShowInFinder() {
        let list = NoteListController()
        list.showFolders(["Projects", "Projects/Deep"], scope: nil, root: home.appendingPathComponent("Documents/Margin"))
        XCTAssertEqual(titles(list.scopeButton), ["All Notes", "Projects", "Projects/Deep", "-", "Show Notes Folder in Finder"])
        XCTAssertEqual(list.scopeButton.itemArray.first?.subtitle, "~/Documents/Margin", "the home folder is written as ~")
        XCTAssertEqual(list.scopeButton.titleOfSelectedItem, "All Notes")
        XCTAssertEqual(list.scopeButton.font, NSFont.systemFont(ofSize: 13, weight: .semibold))
        list.showFolders(["Projects"], scope: "Projects", root: URL(fileURLWithPath: "/Volumes/Notes"))
        XCTAssertEqual(list.scopeButton.itemArray.first?.subtitle, "/Volumes/Notes", "a folder outside home keeps its full path")
        XCTAssertEqual(list.scopeButton.titleOfSelectedItem, "Projects")
    }

    /// M28.8: each .base file is a saved search, listed under the folders, and choosing one scopes the list to it.
    func testSavedSearchesFollowTheFoldersAndChoosingOneSaysWhich() {
        let list = NoteListController()
        var chosen: [NoteID] = []
        var scopes: [String?] = []
        list.onSavedSearch = { chosen.append($0) }
        list.onScope = { scopes.append($0) }
        let work = NoteID(relativePath: "Bases/Open work.base")
        list.showFolders(["Projects"], scope: nil, root: home, searches: [SavedSearch(id: work, title: "Open work"), SavedSearch(id: NoteID(relativePath: "Drafts.base"), title: "Drafts")])
        XCTAssertEqual(titles(list.scopeButton), ["All Notes", "Projects", "-", "Saved Searches", "Open work", "Drafts", "-", "Show Notes Folder in Finder"])
        list.scopeButton.selectItem(withTitle: "Open work")
        list.scopeChosen(list.scopeButton)
        XCTAssertEqual(chosen, [work])
        XCTAssertEqual(scopes, [], "a saved search is not a folder")
        list.showFolders(["Projects"], scope: nil, root: home, searches: [SavedSearch(id: work, title: "Open work")], search: work)
        XCTAssertEqual(list.scopeButton.titleOfSelectedItem, "Open work")
        list.showFolders(["Projects"], scope: nil, root: home)
        XCTAssertEqual(titles(list.scopeButton), ["All Notes", "Projects", "-", "Show Notes Folder in Finder"], "no section without a base")
    }

    func testShowNotesFolderInFinderRevealsTheFolderAndKeepsTheScope() {
        let list = NoteListController()
        var shown = 0
        var scopes: [String?] = []
        list.onShowFolder = { shown += 1 }
        list.onScope = { scopes.append($0) }
        list.showFolders(["Projects"], scope: "Projects", root: home)
        list.scopeButton.selectItem(withTitle: "Show Notes Folder in Finder")
        list.scopeChosen(list.scopeButton)
        XCTAssertEqual(shown, 1)
        XCTAssertEqual(scopes, [], "the scope does not change")
        XCTAssertEqual(list.scopeButton.titleOfSelectedItem, "Projects", "the menu goes back to the folder")
        list.scopeButton.selectItem(withTitle: "All Notes")
        list.scopeChosen(list.scopeButton)
        XCTAssertEqual(scopes, [nil])
    }

    func testTheFooterCountsTheNotesOrTheMatchesOutOfTheTotal() {
        XCTAssertEqual(NoteListController.footerText(shown: 7, total: 7, searching: false), "7 notes")
        XCTAssertEqual(NoteListController.footerText(shown: 1, total: 1, searching: false), "1 note")
        XCTAssertEqual(NoteListController.footerText(shown: 0, total: 0, searching: false), "", "the list already says No notes")
        XCTAssertEqual(NoteListController.footerText(shown: 0, total: 0, searching: true), "", "typing a first title counts nothing")
        XCTAssertEqual(NoteListController.footerText(shown: 3, total: 120, searching: true), "3 of 120 notes")
        XCTAssertEqual(NoteListController.footerText(shown: 0, total: 1, searching: true), "0 of 1 note")
        let list = NoteListController()
        list.show([groceries, gross], query: "", total: 2)
        XCTAssertEqual(list.footer.count.stringValue, "2 notes")
        list.show([groceries], query: "groc", total: 120)
        XCTAssertEqual(list.footer.count.stringValue, "1 of 120 notes")
        XCTAssertEqual(list.footer.count.font, NSFont.monospacedDigitSystemFont(ofSize: 11, weight: .regular), "tabular digits")
        XCTAssertEqual(list.footer.count.textColor, .secondaryLabelColor)
    }

    func testTheFooterButtonDoesNewNote() throws {
        let button = NoteListController().footer.newNote
        XCTAssertEqual(button.action, #selector(AppDelegate.newNote(_:)))
        XCTAssertNil(button.target, "it goes up the responder chain, as the menu item does")
        XCTAssertFalse(button.isBordered)
        XCTAssertEqual(button.toolTip, "New Note ⌘N")
        XCTAssertEqual(button.accessibilityLabel(), "New Note")
        XCTAssertEqual(button.contentTintColor, .secondaryLabelColor)
        XCTAssertEqual(button.symbolConfiguration, NSImage.SymbolConfiguration(pointSize: 14, weight: .regular))
    }

    /// The editor's counts bar is the page's last 28 pixels with its hairline along the top
    /// (web/e2e/counts-bar.spec.ts), so the editor reaching the panel's bottom puts the two
    /// hairlines on one line.
    func testTheFooterHairlineSitsTwentyEightPointsUpLevelWithTheCountsBar() throws {
        let list = NoteListController()
        let editor = NSView()
        let panel = PanelController(editor: editor, list: list.view)
        let content = try XCTUnwrap(panel.panel.contentView)
        content.layoutSubtreeIfNeeded()
        let hairline = list.footer.hairline.convert(list.footer.hairline.bounds, to: content)
        XCTAssertEqual(hairline.maxY, 28, "the hairline's top edge is 28 points above the bottom")
        XCTAssertEqual(hairline.height, 1)
        XCTAssertEqual(list.footer.convert(list.footer.bounds, to: content).height, 28)
        XCTAssertEqual(editor.convert(editor.bounds, to: content).minY, 0, "the editor reaches the bottom")
        let header = list.header.convert(list.header.bounds, to: content)
        XCTAssertEqual([header.height, content.bounds.height - header.maxY], [30, SearchBand.height], "the 30-point header sits under the band")
    }
}
