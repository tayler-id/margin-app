import AppKit
import XCTest
@testable import Margin

/// Where the window opens, as a pure function of the pointer and the screens (M40.F1).
final class PanelPositionTests: XCTestCase {
    private let size = CGSize(width: 900, height: 600)
    /// A 14-inch MacBook Pro: the notch makes the menu bar 38 points tall, and the Dock sits at the bottom.
    private let notched = ScreenGeometry(frame: CGRect(x: 0, y: 0, width: 1512, height: 982), visibleFrame: CGRect(x: 0, y: 70, width: 1512, height: 874))
    /// A 27-inch display to the right of it, a little lower, with a 25-point menu bar.
    private let external = ScreenGeometry(frame: CGRect(x: 1512, y: -200, width: 2560, height: 1440), visibleFrame: CGRect(x: 1512, y: -200, width: 2560, height: 1415))
    /// A display arranged above the main one.
    private let above = ScreenGeometry(frame: CGRect(x: 0, y: 982, width: 1920, height: 1080), visibleFrame: CGRect(x: 0, y: 982, width: 1920, height: 1055))
    /// The MacBook display with the Dock on the left.
    private let docked = ScreenGeometry(frame: CGRect(x: 0, y: 0, width: 1512, height: 982), visibleFrame: CGRect(x: 64, y: 0, width: 1448, height: 944))

    func testTheWindowOpensCenteredWithAQuarterOfTheFreeHeightAboveIt() {
        let screens = [notched, external, above, docked]
        let cases: [(name: String, pointer: CGPoint, expected: CGRect)] = [
            ("notched display", CGPoint(x: 700, y: 500), CGRect(x: 306, y: 275, width: 900, height: 600)),
            ("external display", CGPoint(x: 3000, y: 500), CGRect(x: 2342, y: 411, width: 900, height: 600)),
            ("display above the main one", CGPoint(x: 960, y: 1500), CGRect(x: 510, y: 1323, width: 900, height: 600)),
        ]
        for (name, pointer, expected) in cases {
            XCTAssertEqual(PanelPosition.frame(size: size, pointer: pointer, screens: screens), expected, name)
        }
        XCTAssertEqual(PanelPosition.frame(size: size, pointer: CGPoint(x: 700, y: 500), screens: [docked]), CGRect(x: 338, y: 258, width: 900, height: 600), "a Dock on the left")
    }

    /// AppKit rounds the gap above the window, a quarter of the free height, to the nearest point.
    /// `NSWindow.center()` put a 1001 by 709 window here at y 300 on 2026-11-17, where rounding the
    /// gap below instead gives 299.
    func testTheGapAboveIsRoundedToTheNearestPoint() {
        let laptop = ScreenGeometry(frame: CGRect(x: 0, y: 0, width: 1728, height: 1117), visibleFrame: CGRect(x: 0, y: 77, width: 1728, height: 1006))
        XCTAssertEqual(PanelPosition.frame(size: CGSize(width: 1001, height: 709), pointer: CGPoint(x: 800, y: 500), screens: [laptop]), CGRect(x: 363, y: 300, width: 1001, height: 709))
        XCTAssertEqual(PanelPosition.frame(size: CGSize(width: 760, height: 572), pointer: CGPoint(x: 800, y: 500), screens: [laptop]), CGRect(x: 484, y: 402, width: 760, height: 572))
    }

    func testAWindowLargerThanTheScreenShrinksToFitInsideItsMargins() {
        let small = ScreenGeometry(frame: CGRect(x: 0, y: 0, width: 800, height: 525), visibleFrame: CGRect(x: 0, y: 0, width: 800, height: 500))
        XCTAssertEqual(PanelPosition.frame(size: size, pointer: CGPoint(x: 400, y: 250), screens: [small]), CGRect(x: 8, y: 8, width: 784, height: 484))
    }

    func testAPointerOffEveryScreenUsesTheFirst() {
        XCTAssertEqual(PanelPosition.frame(size: size, pointer: CGPoint(x: 9999, y: 9999), screens: [notched, external]), CGRect(x: 306, y: 275, width: 900, height: 600))
        XCTAssertNil(PanelPosition.frame(size: size, pointer: .zero, screens: []))
    }

    /// The owner asked for the window to open as Automic Vault's does, and Automic Vault places its
    /// window with `NSWindow.center()`. This holds the function to what AppKit does on this Mac.
    /// Inside Margin's test host, `center()` sometimes takes a top edge 1 point under the visible
    /// frame's, as it did in a `make check` run on 2026-11-17, so the origin may differ by 1 point.
    /// The rounding itself is held by `testTheGapAboveIsRoundedToTheNearestPoint`.
    @MainActor
    func testTheWindowLandsWhereNSWindowCenterPutsAWindow() throws {
        for content in [CGSize(width: 760, height: 540), CGSize(width: 900, height: 600), CGSize(width: 480, height: 360), CGSize(width: 1001, height: 677)] {
            let window = NSWindow(contentRect: CGRect(origin: .zero, size: content), styleMask: [.titled, .closable, .resizable], backing: .buffered, defer: true)
            window.center()
            let screen = try XCTUnwrap(window.screen ?? NSScreen.main)
            let geometry = ScreenGeometry(frame: screen.frame, visibleFrame: screen.visibleFrame)
            let frame = try XCTUnwrap(PanelPosition.frame(size: window.frame.size, pointer: CGPoint(x: screen.frame.midX, y: screen.frame.midY), screens: [geometry]))
            XCTAssertEqual(frame.size, window.frame.size, "\(content)")
            XCTAssertEqual(frame.minX, window.frame.minX, accuracy: 1, "\(content) on \(geometry.visibleFrame)")
            XCTAssertEqual(frame.minY, window.frame.minY, accuracy: 1, "\(content) on \(geometry.visibleFrame)")
        }
    }
}
