import CoreGraphics
import XCTest
@testable import Margin

/// Where the panel opens, as a pure function of the status item's frame, the pointer and the screens.
final class PanelPositionTests: XCTestCase {
    private let size = CGSize(width: 900, height: 600)
    /// A 14-inch MacBook Pro: the notch makes the menu bar 38 points tall, and the Dock sits at the bottom.
    private let notched = ScreenGeometry(frame: CGRect(x: 0, y: 0, width: 1512, height: 982), visibleFrame: CGRect(x: 0, y: 70, width: 1512, height: 874))
    /// A 27-inch display to the right of it, a little lower, with a 25-point menu bar.
    private let external = ScreenGeometry(frame: CGRect(x: 1512, y: -200, width: 2560, height: 1440), visibleFrame: CGRect(x: 1512, y: -200, width: 2560, height: 1415))
    /// A display arranged above the main one.
    private let above = ScreenGeometry(frame: CGRect(x: 0, y: 982, width: 1920, height: 1080), visibleFrame: CGRect(x: 0, y: 982, width: 1920, height: 1055))

    private func item(at midX: CGFloat, on screen: ScreenGeometry) -> CGRect {
        CGRect(x: midX - 12, y: screen.visibleFrame.maxY, width: 24, height: screen.frame.maxY - screen.visibleFrame.maxY)
    }

    func testTheTopEdgeSits4PointsUnderTheMenuBarCenteredOnTheIcon() {
        let screens = [notched, external, above]
        let cases: [(name: String, anchor: CGRect, expected: CGRect)] = [
            ("notched display", item(at: 700, on: notched), CGRect(x: 250, y: 340, width: 900, height: 600)),
            ("external display", item(at: 2800, on: external), CGRect(x: 2350, y: 611, width: 900, height: 600)),
            ("display above the main one", item(at: 960, on: above), CGRect(x: 510, y: 1433, width: 900, height: 600)),
            ("icon near the right edge", item(at: 1490, on: notched), CGRect(x: 604, y: 340, width: 900, height: 600)),
            ("icon near the right edge of the external display", item(at: 4060, on: external), CGRect(x: 3164, y: 611, width: 900, height: 600)),
            ("icon near the left edge", item(at: 20, on: notched), CGRect(x: 8, y: 340, width: 900, height: 600)),
        ]
        for (name, anchor, expected) in cases {
            XCTAssertEqual(PanelPosition.frame(size: size, anchor: anchor, pointer: .zero, screens: screens), expected, name)
        }
    }

    func testTheVisibleFrameKeepsThePanelClearOfADockOnTheLeft() {
        let docked = ScreenGeometry(frame: CGRect(x: 0, y: 0, width: 1512, height: 982), visibleFrame: CGRect(x: 64, y: 0, width: 1448, height: 944))
        XCTAssertEqual(PanelPosition.frame(size: size, anchor: item(at: 100, on: docked), pointer: .zero, screens: [docked]), CGRect(x: 72, y: 340, width: 900, height: 600))
    }

    func testAPanelLargerThanTheScreenShrinksToFitInsideItsMargins() {
        let small = ScreenGeometry(frame: CGRect(x: 0, y: 0, width: 800, height: 525), visibleFrame: CGRect(x: 0, y: 0, width: 800, height: 500))
        XCTAssertEqual(PanelPosition.frame(size: size, anchor: item(at: 400, on: small), pointer: .zero, screens: [small]), CGRect(x: 8, y: 8, width: 784, height: 488))
    }

    func testWithNoIconOnScreenThePanelOpensCenteredOnTheScreenWithThePointer() {
        let screens = [notched, external]
        let pointer = CGPoint(x: 3000, y: 500)
        XCTAssertEqual(PanelPosition.frame(size: size, anchor: nil, pointer: pointer, screens: screens), CGRect(x: 2342, y: 611, width: 900, height: 600), "the hotkey, with no icon")
        let hidden = CGRect(x: -500, y: -500, width: 24, height: 24)
        XCTAssertEqual(PanelPosition.frame(size: size, anchor: hidden, pointer: pointer, screens: screens), CGRect(x: 2342, y: 611, width: 900, height: 600), "an icon the menu bar hid")
        XCTAssertEqual(PanelPosition.frame(size: size, anchor: nil, pointer: CGPoint(x: 9999, y: 9999), screens: screens), CGRect(x: 306, y: 340, width: 900, height: 600), "a pointer off every screen uses the first")
        XCTAssertNil(PanelPosition.frame(size: size, anchor: nil, pointer: pointer, screens: []))
    }
}
