import AppKit
import XCTest
@testable import Margin

/// The panel fades and slides 4 points, and does neither under Reduce Motion.
@MainActor
final class PanelMotionTests: XCTestCase {
    private let frame = CGRect(x: 100, y: 200, width: 800, height: 600)

    func testOpeningFadesInAndSlidesDown4PointsUnlessMotionIsReduced() {
        XCTAssertEqual(PanelMotion.opening(to: frame, reduceMotion: false), PanelMotion.Step(frame: CGRect(x: 100, y: 204, width: 800, height: 600), alpha: 0, duration: 0.15))
        XCTAssertEqual(PanelMotion.opening(to: frame, reduceMotion: true), PanelMotion.Step(frame: frame, alpha: 1, duration: 0))
    }

    func testClosingFadesOutAndSlidesUp4PointsUnlessMotionIsReduced() {
        XCTAssertEqual(PanelMotion.closing(from: frame, reduceMotion: false), PanelMotion.Step(frame: CGRect(x: 100, y: 204, width: 800, height: 600), alpha: 0, duration: 0.12))
        XCTAssertEqual(PanelMotion.closing(from: frame, reduceMotion: true), PanelMotion.Step(frame: frame, alpha: 0, duration: 0))
    }

    func testThePanelIsGlassBehindItsContentWithNoOpaqueBackground() throws {
        let panel = PanelController(editor: NSView())
        let glass = try XCTUnwrap(panel.panel.contentView as? NSVisualEffectView)
        XCTAssertEqual(glass.blendingMode, .behindWindow)
        XCTAssertEqual(glass.state, .active)
        XCTAssertFalse(panel.panel.isOpaque)
        XCTAssertEqual(panel.panel.backgroundColor, .clear)
    }
}
