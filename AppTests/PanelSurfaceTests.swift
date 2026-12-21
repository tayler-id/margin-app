import AppKit
import XCTest
@testable import Margin

/// SPEC "Panel anatomy", surfaces (U10): glass behind the band and the list, a solid text
/// background behind the editor column.
@MainActor
final class PanelSurfaceTests: XCTestCase {
    func testTheBandAndListSitOnSidebarGlass() throws {
        let panel = PanelController(editor: NSView(), list: NSView())
        let glass = try XCTUnwrap(panel.panel.contentView as? NSVisualEffectView)
        XCTAssertEqual(glass.material, .sidebar)
        XCTAssertEqual(glass.blendingMode, .behindWindow)
    }

    func testTheEditorColumnSitsOnTheTextBackgroundColorUnderTheBand() throws {
        let editor = NSView()
        let panel = PanelController(editor: editor, list: NSView())
        let content = try XCTUnwrap(panel.panel.contentView)
        content.layoutSubtreeIfNeeded()
        let surface = panel.editorSurface
        XCTAssertEqual(surface.frame, editor.frame, "the surface fills the editor column")
        XCTAssertEqual(surface.frame.maxY, panel.band.frame.minY, "from the band's hairline down")
        let order = content.subviews
        XCTAssertLessThan(try XCTUnwrap(order.firstIndex(of: surface)), try XCTUnwrap(order.firstIndex(of: editor)), "behind the editor")
        for name in [NSAppearance.Name.aqua, .darkAqua] {
            let appearance = try XCTUnwrap(NSAppearance(named: name))
            panel.panel.appearance = appearance
            surface.viewDidChangeEffectiveAppearance()
            var expected: CGColor?
            appearance.performAsCurrentDrawingAppearance { expected = NSColor.textBackgroundColor.cgColor }
            XCTAssertEqual(surface.layer?.backgroundColor, expected, "\(name)")
        }
    }

    func testTheFirstRunQuestionHidesTheSurfaceUntilTheEditorShows() {
        let panel = PanelController(editor: NSView(), list: NSView())
        panel.showFirstRun(NSView())
        XCTAssertTrue(panel.editorSurface.isHidden)
        panel.showEditor()
        XCTAssertFalse(panel.editorSurface.isHidden)
    }
}
