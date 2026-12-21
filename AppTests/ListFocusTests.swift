import AppKit
import XCTest
@testable import Margin

/// SPEC "Panel anatomy" U9: the list shows when it holds focus, and typing in it goes to search.
@MainActor
final class ListFocusTests: XCTestCase {
    private var list: NoteListController!
    private var field: NSSearchField!
    private var window: NSWindow!
    private var searched: [String] = []
    private let groceries = NoteMeta(id: NoteID(relativePath: "Groceries.md"), title: "Groceries", folder: "", modified: Date(timeIntervalSince1970: 3000), size: 1)
    private let gross = NoteMeta(id: NoteID(relativePath: "Gross.md"), title: "Gross", folder: "", modified: Date(timeIntervalSince1970: 2000), size: 1)
    private let plan = NoteID(relativePath: "Plan.md")

    override func setUp() async throws {
        list = NoteListController()
        field = NSSearchField()
        field.sendsSearchStringImmediately = true
        field.target = list
        field.action = #selector(NoteListController.searchChanged(_:))
        field.delegate = list
        list.searchField = field
        searched = []
        list.onSearch = { [weak self] in self?.searched.append($0) }
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 280, height: 400), styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = NSAppearance(named: .aqua)
        let content = NSView(frame: NSRect(x: 0, y: 0, width: 280, height: 400))
        field.frame = NSRect(x: 0, y: 370, width: 280, height: 30)
        list.view.frame = NSRect(x: 0, y: 0, width: 280, height: 370)
        content.addSubview(field)
        content.addSubview(list.view)
        window.contentView = content
        list.show([groceries, gross], query: "gro")
        content.layoutSubtreeIfNeeded()
    }

    private func key(_ characters: String) throws -> NSEvent {
        try XCTUnwrap(NSEvent.keyEvent(with: .keyDown, location: .zero, modifierFlags: [], timestamp: 0, windowNumber: window.windowNumber, context: nil, characters: characters, charactersIgnoringModifiers: characters, isARepeat: false, keyCode: 0))
    }

    private func components(_ color: NSColor, in name: NSAppearance.Name) -> [CGFloat] {
        var resolved = NSColor.clear
        NSAppearance(named: name)?.performAsCurrentDrawingAppearance { resolved = color.usingColorSpace(.sRGB) ?? .clear }
        return [resolved.whiteComponentForTest, (resolved.alphaComponent * 100).rounded()]
    }

    func testTheSelectedRowIsBrighterWhileTheListHoldsFocus() throws {
        XCTAssertEqual(components(NoteRowView.selectionSurface(emphasized: true), in: .aqua), [0, 10], "black 10% with focus")
        XCTAssertEqual(components(NoteRowView.selectionSurface(emphasized: false), in: .aqua), [0, 6], "black 6% without")
        XCTAssertEqual(components(NoteRowView.selectionSurface(emphasized: true), in: .darkAqua), [1, 16], "white 16% with focus")
        XCTAssertEqual(components(NoteRowView.selectionSurface(emphasized: false), in: .darkAqua), [1, 10], "white 10% without")
        list.select(groceries.id)
        let row = try XCTUnwrap(list.tableView.rowView(atRow: 0, makeIfNecessary: true) as? NoteRowView)
        let view = try XCTUnwrap(window.contentView)
        let pixel = { (emphasized: Bool) throws -> CGFloat in
            row.isEmphasized = emphasized
            view.layoutSubtreeIfNeeded()
            let rep = try XCTUnwrap(view.bitmapImageRepForCachingDisplay(in: view.bounds))
            view.cacheDisplay(in: view.bounds, to: rep)
            let scale = CGFloat(rep.pixelsWide) / view.bounds.width
            let point = row.convert(NSPoint(x: row.bounds.midX + 60, y: 4), to: view)
            let color = try XCTUnwrap(rep.colorAt(x: Int(point.x * scale), y: Int((view.bounds.height - point.y) * scale))?.usingColorSpace(.sRGB))
            return color.alphaComponent * (1 - color.brightnessComponent) + color.alphaComponent
        }
        XCTAssertNotEqual(try pixel(true), try pixel(false), "the row draws the fill its focus asks for")
    }

    func testAPrintableKeyInTheListMovesToTheSearchFieldAndTypesThere() async throws {
        field.stringValue = ""
        window.makeFirstResponder(list.tableView)
        list.tableView.keyDown(with: try key("g"))
        XCTAssertEqual(field.stringValue, "g")
        XCTAssertNotNil(field.currentEditor(), "focus is in the search field")
        await waitUntil { self.searched == ["g"] }
    }

    func testTypingInTheListAddsToTextAlreadyInTheField() throws {
        field.stringValue = "gro"
        window.makeFirstResponder(list.tableView)
        list.tableView.keyDown(with: try key("c"))
        XCTAssertEqual(field.stringValue, "groc")
    }

    func testOnlyPrintableKeysWithoutCommandOrControlTravel() {
        let typed = { (characters: String, modifiers: NSEvent.ModifierFlags) in NoteTableView.typedText(characters, modifiers: modifiers) }
        XCTAssertEqual(typed("g", []), "g")
        XCTAssertEqual(typed("G", .shift), "G")
        XCTAssertEqual(typed("é", .option), "é")
        XCTAssertNil(typed("c", .command))
        XCTAssertNil(typed("c", .control))
        for key in [" ", "\r", "\t", "\u{1B}", "\u{7F}", "\u{F700}", "\u{F701}", "\u{F728}", ""] {
            XCTAssertNil(typed(key, []), "\(key.unicodeScalars.map(\.value)) stays with the list")
        }
        XCTAssertFalse(list.tableView.allowsTypeSelect, "the list never type-selects")
    }

    func testASearchHighlightsTheFirstRowWhenTheOpenNoteIsNotInTheResults() {
        var opened: [NoteID] = []
        list.onSelect = { opened.append($0) }
        list.follow(plan)
        XCTAssertEqual(list.selectedNote, groceries.id, "the first result shows what Return opens")
        list.follow(gross.id)
        XCTAssertEqual(list.selectedNote, gross.id, "the open note stays selected when it matches")
        XCTAssertEqual(opened, [], "following opens nothing")
        list.show([], query: "zebra")
        list.follow(plan)
        XCTAssertEqual(list.item(atRow: list.tableView.selectedRow), .create("zebra"), "the Create row is the first row that can be selected")
        list.show([groceries, gross], query: "")
        list.follow(plan)
        XCTAssertNil(list.selectedNote, "an empty search highlights nothing")
    }

    /// The highlight changes no selection when the row is clicked, so the click opens the note itself.
    func testClickingTheHighlightedRowOpensItsNoteOnce() throws {
        var opened: [NoteID] = []
        list.onSelect = { opened.append($0) }
        list.follow(plan)
        let row = try XCTUnwrap(list.tableRow(of: groceries.id))
        list.clicked(row: row)
        XCTAssertEqual(opened, [groceries.id])
        list.clicked(row: row)
        XCTAssertEqual(opened, [groceries.id], "a second click has nothing left to open")
        XCTAssertEqual(list.tableView.action, #selector(NoteListController.rowClicked(_:)))
    }

    /// A row the user selected opened through the selection, so its click must not open it again.
    func testAClickAfterTheSelectionMovedOpensNothingMore() throws {
        var opened: [NoteID] = []
        list.onSelect = { opened.append($0) }
        list.follow(plan)
        list.tableView.selectRowIndexes([1], byExtendingSelection: false)
        list.tableView.selectRowIndexes([0], byExtendingSelection: false)
        list.clicked(row: 0)
        XCTAssertEqual(opened, [gross.id, groceries.id])
    }
}

private extension NSColor {
    /// 0 for black and 1 for white, rounded, in sRGB.
    var whiteComponentForTest: CGFloat { (redComponent * 100).rounded() / 100 }
}
