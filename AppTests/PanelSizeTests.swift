import XCTest
@testable import Margin

/// M24.581: the panel's size from the menu, in place of dragging its corners.
@MainActor
final class PanelSizeTests: XCTestCase {
    private let screen = CGSize(width: 1440, height: 900)

    func testAStepGrowsOrShrinksBothWaysWithinTheMinimumAndTheScreen() {
        XCTAssertEqual(PanelController.stepped(CGSize(width: 760, height: 540), by: 80, within: screen), CGSize(width: 840, height: 620))
        XCTAssertEqual(PanelController.stepped(CGSize(width: 760, height: 540), by: -80, within: screen), CGSize(width: 680, height: 460))
        XCTAssertEqual(PanelController.stepped(CGSize(width: 500, height: 400), by: -80, within: screen), CGSize(width: 480, height: 360), "never under 480 by 360")
        XCTAssertEqual(PanelController.stepped(CGSize(width: 1400, height: 860), by: 80, within: screen), CGSize(width: 1440, height: 900), "never past the screen")
        XCTAssertEqual(PanelController.stepped(PanelController.defaultSize, by: 0, within: CGSize(width: 700, height: 500)), CGSize(width: 700, height: 500), "the default too fits the screen")
    }

    func testTheMenuStepsResizeThePanelKeepItsTopAndCenterAndRememberTheSize() {
        let panel = PanelController(editor: NSView(), list: NSView())
        var remembered: [CGSize] = []
        panel.rememberSize = { remembered.append($0) }
        panel.panel.setFrame(CGRect(x: 100, y: 200, width: 760, height: 540), display: false)
        panel.largerPanel(within: CGRect(x: 0, y: 0, width: 1440, height: 900))
        XCTAssertEqual(panel.panel.frame, CGRect(x: 60, y: 120, width: 840, height: 620))
        panel.smallerPanel(within: CGRect(x: 0, y: 0, width: 1440, height: 900))
        panel.smallerPanel(within: CGRect(x: 0, y: 0, width: 1440, height: 900))
        XCTAssertEqual(panel.panel.frame.size, CGSize(width: 680, height: 460))
        panel.defaultPanelSize(within: CGRect(x: 0, y: 0, width: 1440, height: 900))
        XCTAssertEqual(panel.panel.frame.size, PanelController.defaultSize)
        XCTAssertEqual(remembered, [CGSize(width: 840, height: 620), CGSize(width: 760, height: 540), CGSize(width: 680, height: 460), PanelController.defaultSize])
        XCTAssertEqual(panel.rememberedSize, PanelController.defaultSize)
    }

    /// M24.60: a saved layout's columns and size.
    func testThePanelsPartOfALayoutIsReadAndPutBackWithinTheScreen() {
        let panel = PanelController(editor: NSView(), list: NSView())
        var remembered: [CGSize] = []
        panel.rememberSize = { remembered.append($0) }
        panel.panel.setFrame(CGRect(x: 100, y: 200, width: 760, height: 540), display: false)
        XCTAssertEqual(panel.layout, PanelLayout(listShown: true, foldersShown: false, width: 760, height: 540))
        panel.apply(PanelLayout(listShown: false, foldersShown: true, width: 900, height: 2000), within: CGRect(x: 0, y: 0, width: 1440, height: 900))
        XCTAssertEqual(panel.layout, PanelLayout(listShown: false, foldersShown: true, width: 900, height: 900), "no taller than the screen")
        XCTAssertEqual(panel.panel.frame, CGRect(x: 30, y: 0, width: 900, height: 900))
        XCTAssertEqual(remembered, [CGSize(width: 900, height: 900)])
        panel.apply(PanelLayout(listShown: true, foldersShown: false, width: 760, height: 540), within: CGRect(x: 0, y: 0, width: 1440, height: 900))
        XCTAssertEqual(panel.layout, PanelLayout(listShown: true, foldersShown: false, width: 760, height: 540))
    }

    func testAStepKeepsThePanelInsideTheScreen() {
        let panel = PanelController(editor: NSView(), list: NSView())
        panel.panel.setFrame(CGRect(x: 1000, y: 300, width: 760, height: 540), display: false)
        panel.largerPanel(within: CGRect(x: 0, y: 0, width: 1440, height: 900))
        XCTAssertEqual(panel.panel.frame, CGRect(x: 600, y: 220, width: 840, height: 620), "pulled back from the right edge")
    }
}
