import AppKit
import XCTest
@testable import Margin

/// SPEC "Panel anatomy" U11: the bar over the editor with the note's name, the mode switch and the
/// note menu.
@MainActor
final class EditorHeaderTests: XCTestCase {
    private let plan = NoteMeta(id: NoteID(relativePath: "Plan.md"), title: "Plan", folder: "", modified: Date(timeIntervalSince1970: 3000), size: 1)
    private let spec = NoteMeta(id: NoteID(relativePath: "Projects/Deep/Spec.md"), title: "Spec", folder: "Projects/Deep", modified: Date(timeIntervalSince1970: 2000), size: 1)

    func testTheHeaderNamesARootNoteAndASubfolderNote() {
        let header = EditorHeader()
        header.show(plan, pinned: false)
        XCTAssertEqual([header.folder.stringValue, header.title.title], ["", "Plan"])
        XCTAssertTrue(header.folder.isHidden, "a root note has no folder to show")
        header.show(spec, pinned: false)
        XCTAssertEqual([header.folder.stringValue, header.title.title], ["Projects/Deep / ", "Spec"])
        XCTAssertFalse(header.folder.isHidden)
        XCTAssertEqual(header.folder.font, NSFont.systemFont(ofSize: 12))
        XCTAssertEqual(header.folder.textColor, .tertiaryLabelColor)
        let title = header.title.attributedTitle
        XCTAssertEqual(title.attribute(.font, at: 0, effectiveRange: nil) as? NSFont, NSFont.systemFont(ofSize: 13, weight: .semibold))
        XCTAssertEqual(title.attribute(.foregroundColor, at: 0, effectiveRange: nil) as? NSColor, .labelColor)
        XCTAssertEqual(header.title.lineBreakMode, .byTruncatingMiddle, "a long title is cut in the middle")
    }

    func testTheActiveModeSitsOnANeutralFillWithALabelColorSymbol() {
        let header = EditorHeader()
        XCTAssertEqual(header.modes.map(\.mode), [.edit, .split, .preview])
        XCTAssertEqual(header.modes.map(\.toolTip), ["Editor ⌘1", "Split ⌘2", "Preview ⌘3"])
        XCTAssertEqual(header.modes.map(\.accessibilityLabelForTest), ["Editor", "Split", "Preview"])
        XCTAssertEqual(header.modes.map(\.isActive), [true, false, false], "a new panel is in edit mode")
        for (mode, active) in [(EditorMode.split, [false, true, false]), (.preview, [false, false, true]), (.edit, [true, false, false])] {
            header.show(mode: mode)
            XCTAssertEqual(header.modes.map(\.isActive), active)
            XCTAssertEqual(header.modes.map(\.contentTintColor), active.map { $0 ? .labelColor : .secondaryLabelColor })
        }
        for (name, white, alpha) in [(NSAppearance.Name.aqua, CGFloat(0), CGFloat(8)), (.darkAqua, 1, 14)] {
            var fill = NSColor.clear
            NSAppearance(named: name)?.performAsCurrentDrawingAppearance { fill = ModeButton.activeFill.usingColorSpace(.sRGB) ?? .clear }
            XCTAssertEqual([fill.redComponent.rounded(), (fill.alphaComponent * 100).rounded()], [white, alpha], name.rawValue)
        }
        let active = header.modes[0]
        XCTAssertEqual(active.layer?.cornerRadius, 6)
        XCTAssertNotNil(active.layer?.backgroundColor, "the active button shows its fill")
        XCTAssertEqual(header.modes[1].layer?.backgroundColor?.alpha ?? 0, 0, "the others have none")
        XCTAssertEqual(active.symbolConfiguration, NSImage.SymbolConfiguration(pointSize: 13, weight: .regular))
        XCTAssertFalse(active.isBordered)
    }

    func testAModeButtonReportsItsMode() {
        let header = EditorHeader()
        var modes: [EditorMode] = []
        header.onMode = { modes.append($0) }
        header.modes[1].performClick(nil)
        header.modes[2].performClick(nil)
        XCTAssertEqual(modes, [.split, .preview])
    }

    func testTheNoteMenuListsItsItemsAndReportsEach() {
        let header = EditorHeader()
        var actions: [EditorHeader.Action] = []
        header.onAction = { actions.append($0) }
        header.show(plan, pinned: false)
        let items = header.noteMenu.itemArray.dropFirst()
        XCTAssertEqual(items.map { $0.isSeparatorItem ? "-" : $0.title }, ["Pin Note", "Rename…", "Reveal in Finder", "Copy as HTML", "Share…", "Export…", "Print…", "-", "Enter Full Screen", "-", "Margin Help", "-", "Move to Trash"])
        for item in items where !item.isSeparatorItem {
            header.noteMenu.menu?.performActionForItem(at: header.noteMenu.index(of: item))
        }
        XCTAssertEqual(actions, [.pin, .rename, .reveal, .copyHTML, .share, .export, .print, .fullScreen, .help, .trash])
        header.show(plan, pinned: true)
        XCTAssertEqual(header.noteMenu.itemArray[1].title, "Unpin Note")
    }

    func testAClickOnTheTitleStartsRename() {
        let header = EditorHeader()
        var actions: [EditorHeader.Action] = []
        header.onAction = { actions.append($0) }
        header.show(plan, pinned: false)
        header.title.performClick(nil)
        XCTAssertEqual(actions, [.rename])
    }

    func testTheBarIsThirtyEightPointsOverTheEditorAndGoesWithNoNoteOpen() throws {
        let list = NoteListController()
        let editor = NSView()
        let panel = PanelController(editor: editor, list: list.view)
        let content = try XCTUnwrap(panel.panel.contentView)
        let header = panel.editorHeader
        panel.showHeader(plan, pinned: false)
        content.layoutSubtreeIfNeeded()
        XCTAssertEqual(header.frame.height, 38)
        XCTAssertEqual(header.frame.minY, editor.frame.maxY, "the editor starts under it")
        XCTAssertEqual(header.frame.minX, editor.frame.minX)
        XCTAssertEqual(header.frame.maxX, editor.frame.maxX)
        XCTAssertEqual(content.bounds.height - header.frame.maxY, SearchBand.height, "and it starts under the band")
        XCTAssertEqual(panel.editorSurface.frame.maxY, header.frame.maxY, "on the editor's solid surface")
        XCTAssertEqual(panel.editorSurface.frame.minY, editor.frame.minY)
        header.layoutSubtreeIfNeeded()
        XCTAssertEqual(header.hairline.frame, NSRect(x: 0, y: 0, width: header.bounds.width, height: 1), "a hairline along the bottom")
        XCTAssertEqual(header.title.frame.minX, 20, accuracy: 3, "20 points in for a root note")
        let last = try XCTUnwrap(header.modes.last)
        let gap = header.noteMenu.alignmentRect(forFrame: header.noteMenu.frame).minX - last.convert(last.bounds, to: header).maxX
        XCTAssertEqual(gap, 10, accuracy: 0.5, "10 points between the modes and the menu")
        XCTAssertEqual(header.modes.map(\.frame.size), Array(repeating: NSSize(width: 26, height: 22), count: 3))
        panel.showHeader(nil, pinned: false)
        content.layoutSubtreeIfNeeded()
        XCTAssertTrue(header.isHidden, "the bar hides with no note open")
        XCTAssertEqual(content.bounds.height - editor.frame.maxY, SearchBand.height, "and the editor takes its place")
    }

    func testFirstRunHidesTheBar() {
        let panel = PanelController(editor: NSView(), list: NSView())
        panel.showHeader(plan, pinned: false)
        panel.showFirstRun(NSView())
        XCTAssertTrue(panel.editorHeader.isHidden)
        panel.showEditor()
        XCTAssertFalse(panel.editorHeader.isHidden, "and it comes back with the note")
    }

    func testALongTitleLeavesTheModeButtonsInPlace() throws {
        let long = NoteMeta(id: NoteID(relativePath: "L.md"), title: String(repeating: "Long title ", count: 40), folder: "A/Very/Deep/Folder/Path", modified: .distantPast, size: 1)
        let panel = PanelController(editor: NSView(), list: NSView())
        panel.showHeader(long, pinned: false)
        let content = try XCTUnwrap(panel.panel.contentView)
        content.layoutSubtreeIfNeeded()
        let header = panel.editorHeader
        header.layoutSubtreeIfNeeded()
        XCTAssertLessThanOrEqual(header.title.frame.maxX, header.modes[0].convert(header.modes[0].bounds, to: header).minX, "the title stops before the buttons")
        XCTAssertEqual(header.bounds.maxX - header.noteMenu.frame.maxX, 12, accuracy: 0.5)
    }
}

private extension ModeButton {
    var accessibilityLabelForTest: String? { accessibilityLabel() }
}
