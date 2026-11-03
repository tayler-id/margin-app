import AppKit
import SwiftUI
import XCTest
@testable import Margin

/// Keyboard focus shows as a brighter neutral surface, never an accent ring (SPEC visual rules).
@MainActor
final class FocusSurfaceTests: XCTestCase {
    private func fill(of field: NSView) -> CGColor? { field.layer?.backgroundColor }

    private func resolved(_ color: NSColor, in view: NSView) -> CGColor {
        var cg = color.cgColor
        view.effectiveAppearance.performAsCurrentDrawingAppearance { cg = color.cgColor }
        return cg
    }

    func testTheSearchFieldDrawsNoFocusRingAndShowsFocusAsABrighterSurface() throws {
        let panel = PanelController(editor: NSTextView(), list: NSView())
        let field = panel.searchField
        XCTAssertEqual(field.focusRingType, .none)
        XCTAssertEqual(field.layer?.borderWidth ?? 0, 0, "no outline in any state")
        let editor = NSTextView()
        panel.panel.contentView?.addSubview(editor)
        panel.panel.makeFirstResponder(editor)
        XCTAssertFalse(field.showsFocus)
        XCTAssertEqual(fill(of: field), resolved(MarginSearchField.restFill, in: field))
        panel.panel.makeFirstResponder(field)
        XCTAssertTrue(field.showsFocus)
        XCTAssertEqual(fill(of: field), resolved(MarginSearchField.focusFill, in: field))
        panel.panel.makeFirstResponder(editor)
        XCTAssertFalse(field.showsFocus, "focus left for the editor")
        XCTAssertEqual(fill(of: field), resolved(MarginSearchField.restFill, in: field))
    }

    /// The list, the pin button and the folder menu draw no ring once they take focus.
    func testNoViewInThePanelDrawsAFocusRingWhenFocused() throws {
        let list = NoteListController()
        let panel = PanelController(editor: NSTextView(), list: list.view)
        let content = try XCTUnwrap(panel.panel.contentView)
        content.layoutSubtreeIfNeeded()
        let focusable = content.descendants.filter(\.acceptsFirstResponder)
        XCTAssertTrue(focusable.contains(list.tableView), "the list is among the views checked")
        for view in focusable {
            panel.panel.makeFirstResponder(view)
            XCTAssertEqual(view.focusRingType, .none, "\(type(of: view)) draws a focus ring")
        }
    }

    /// Every AppKit view in Settings draws no ring once it takes focus, by click or by Tab. SwiftUI
    /// builds its switches, pop-ups and steppers on AppKit views that keep the system ring.
    func testNoControlInSettingsDrawsAFocusRingWhenFocused() throws {
        let settings = SettingsWindow(model: SettingsModel())
        let content = try XCTUnwrap(settings.window.contentView)
        content.layoutSubtreeIfNeeded()
        let focusable = content.descendants.filter(\.acceptsFirstResponder)
        XCTAssertGreaterThan(focusable.count, 5, "Settings has its switches, pop-ups, steppers and recorder to check")
        for view in focusable {
            settings.window.makeFirstResponder(view)
            XCTAssertEqual(view.focusRingType, .none, "\(type(of: view)) draws a focus ring")
        }
    }
}
