import AppKit
import XCTest
@testable import Margin

/// SPEC "Panel anatomy", search band (U1 and U3).
@MainActor
final class SearchBandTests: XCTestCase {
    /// Where a view's constraints place it, without AppKit's alignment insets.
    private func rect(_ view: NSView) -> NSRect { view.alignmentRect(forFrame: view.frame) }

    private func laidOut() throws -> (PanelController, NSView) {
        let editor = NSView()
        let panel = PanelController(editor: editor, list: NSView())
        panel.panel.appearance = NSAppearance(named: .aqua)
        let content = try XCTUnwrap(panel.panel.contentView)
        content.layoutSubtreeIfNeeded()
        return (panel, editor)
    }

    func testTheBandIs52PointsAcrossThePanelAndEndsInAHairline() throws {
        let (panel, editor) = try laidOut()
        let content = try XCTUnwrap(panel.panel.contentView)
        let band = panel.band
        XCTAssertEqual(band.frame.height, 52)
        XCTAssertEqual([band.frame.minX, band.frame.width, band.frame.maxY], [0, content.bounds.width, content.bounds.height])
        XCTAssertEqual(band.hairline.boxType, .separator)
        XCTAssertEqual([rect(band.hairline).minY, rect(band.hairline).height], [0, 1], "the hairline ends the band")
        XCTAssertEqual(editor.frame.maxY, band.frame.minY, "the editor starts under the band")
    }

    func testTheFieldIs17PointRegularWithNoBoxAndNamesWhatItDoes() throws {
        let (panel, _) = try laidOut()
        let field = panel.searchField
        let font = try XCTUnwrap(field.font)
        XCTAssertEqual(font.pointSize, 17)
        let traits = font.fontDescriptor.object(forKey: .traits) as? [NSFontDescriptor.TraitKey: Any]
        XCTAssertEqual(traits?[.weight] as? CGFloat ?? 0, NSFont.Weight.regular.rawValue, accuracy: 0.01)
        XCTAssertEqual([field.isBezeled, field.isBordered, field.drawsBackground], [false, false, false])
        XCTAssertNil(field.layer?.backgroundColor, "the field draws no pill")
        XCTAssertEqual(field.placeholderString, "Search or create a note")
        let band = panel.band
        XCTAssertEqual(band.magnifier.frame.minX, 18)
        XCTAssertEqual(band.magnifier.symbolConfiguration, NSImage.SymbolConfiguration(pointSize: 15, weight: .regular))
        XCTAssertEqual(band.magnifier.contentTintColor, .secondaryLabelColor)
        panel.panel.makeFirstResponder(field)
        let editor = try XCTUnwrap(field.currentEditor() as? NSTextView)
        let padding = try XCTUnwrap(editor.textContainer?.lineFragmentPadding)
        let textStart = editor.convert(NSPoint(x: editor.textContainerOrigin.x + padding, y: 0), to: band).x
        XCTAssertEqual(textStart, 44, accuracy: 0.5, "the text starts 44 points in")
        XCTAssertEqual(rect(panel.pinButton).width, 28)
        XCTAssertEqual(band.frame.maxX - rect(panel.pinButton).midX - 8, 14, "the pin glyph sits 14 points in")
    }

    func testTheBandFillsWithANeutralSurfaceOnlyWhileTheFieldHoldsFocus() throws {
        let (panel, _) = try laidOut()
        let editor = NSTextView()
        panel.panel.contentView?.addSubview(editor)
        for (name, white, alpha) in [(NSAppearance.Name.aqua, 0.0, 0.035), (.darkAqua, 1.0, 0.06)] {
            panel.panel.appearance = NSAppearance(named: name)
            panel.panel.makeFirstResponder(editor)
            XCTAssertEqual(panel.band.fill?.alpha ?? 0, 0, "\(name): no fill without focus")
            panel.panel.makeFirstResponder(panel.searchField)
            let fill = try XCTUnwrap(panel.band.fill.flatMap { NSColor(cgColor: $0)?.usingColorSpace(.genericGray) }, "\(name)")
            XCTAssertEqual(fill.whiteComponent, white, accuracy: 0.001, "\(name)")
            XCTAssertEqual(fill.alphaComponent, alpha, accuracy: 0.001, "\(name)")
        }
    }

    func testReturnOpensTheSelectedNoteOrCreatesFromTheCreateRow() {
        let action = NoteListController.returnAction
        XCTAssertNil(action("", 3, false, 0), "an empty field shows no hint")
        XCTAssertNil(action("   ", 0, false, -1))
        XCTAssertEqual(action("gro", 2, true, 0), .open)
        XCTAssertEqual(action("gro", 2, true, 2), .create, "the Create row is selected")
        XCTAssertEqual(action("zebra", 0, true, -1), .create, "the Create row is the only row")
        XCTAssertEqual(action("Groceries", 1, false, 0), .open)
    }

    func testTheHintShowsAReturnKeycapAndTheActionsName() throws {
        let (panel, _) = try laidOut()
        let band = panel.band
        band.show(hint: nil)
        XCTAssertTrue(band.hint.isHidden)
        band.show(hint: .open)
        XCTAssertEqual([String(band.hint.isHidden), band.hintLabel.stringValue], ["false", "Open"])
        XCTAssertEqual(band.hintKey.keys, ["↩"])
        XCTAssertEqual(band.hintLabel.font?.pointSize, 12)
        XCTAssertEqual(band.hintLabel.textColor, .secondaryLabelColor)
        band.show(hint: .create)
        XCTAssertEqual(band.hintLabel.stringValue, "Create")
        panel.panel.contentView?.layoutSubtreeIfNeeded()
        XCTAssertEqual(rect(panel.pinButton).midX - 8 - rect(band.hint).maxX, 12, "12 points before the pin glyph")
    }

    func testTheListReportsWhatReturnDoesAsResultsArrive() {
        let list = NoteListController()
        var reported: [NoteListController.ReturnAction?] = []
        list.onReturnAction = { reported.append($0) }
        let groceries = NoteMeta(id: NoteID(relativePath: "Groceries.md"), title: "Groceries", folder: "", modified: .distantPast, size: 1)
        list.show([groceries], query: "gro")
        list.show([], query: "zebra")
        list.show([groceries], query: "")
        XCTAssertEqual(reported, [.open, .create, nil])
    }
}
