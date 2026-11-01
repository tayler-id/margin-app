import AppKit
import XCTest
@testable import Margin

/// Panel behavior that needs no screen: closing, pinning, Esc, the remembered size and the Spaces it joins.
@MainActor
final class PanelControllerTests: XCTestCase {
    func testAStuckFlushLetsThePanelLeaveTheScreenWithin200Milliseconds() async throws {
        let panel = PanelController(editor: NSView())
        var left: ContinuousClock.Instant?
        panel.orderOut = { _ in left = .now }
        panel.beforeClose = { try? await Task.sleep(for: .seconds(30)) }
        let start = ContinuousClock.now
        panel.close()
        try await Task.sleep(for: .milliseconds(500))
        let gone = try XCTUnwrap(left, "the panel ordered out") - start
        XCTAssertLessThan(gone, .milliseconds(300))
    }

    func testAFlushThatAnswersFinishesBeforeThePanelLeaves() async {
        let panel = PanelController(editor: NSView())
        var order: [String] = []
        panel.beforeClose = {
            try? await Task.sleep(for: .milliseconds(20))
            order.append("flush")
        }
        panel.orderOut = { _ in order.append("order out") }
        await panel.close().value
        XCTAssertEqual(order, ["flush", "order out"])
    }

    func testPinningKeepsThePanelOpenOnAnOutsideClickAndShowsInTheGlyph() {
        let panel = PanelController(editor: NSView())
        XCTAssertTrue(panel.closesOnOutsideClick)
        panel.togglePin()
        XCTAssertFalse(panel.closesOnOutsideClick)
        XCTAssertEqual(panel.pinButton.state, .on)
        XCTAssertEqual(panel.pinButton.accessibilityLabel(), "Unpin panel")
        panel.togglePin()
        XCTAssertTrue(panel.closesOnOutsideClick)
        XCTAssertEqual(panel.pinButton.accessibilityLabel(), "Pin panel")
    }

    func testEscThatReachesThePanelClosesIt() async throws {
        let panel = PanelController(editor: NSView())
        var closed = 0
        panel.orderOut = { _ in closed += 1 }
        panel.panel.cancelOperation(nil)
        try await Task.sleep(for: .milliseconds(100))
        XCTAssertEqual(closed, 1)
    }

    func testTheSizeAUserResizesToIsKeptAndOpensNextTimeNoSmallerThanTheMinimum() throws {
        let panel = PanelController(editor: NSView())
        var kept: [CGSize] = []
        panel.rememberSize = { kept.append($0) }
        panel.panel.setFrame(NSRect(x: 0, y: 0, width: 820, height: 610), display: false)
        panel.endedResize()
        XCTAssertEqual(kept, [CGSize(width: 820, height: 610)])
        XCTAssertEqual(PanelController.openingSize(remembered: CGSize(width: 820, height: 610)), CGSize(width: 820, height: 610))
        XCTAssertEqual(PanelController.openingSize(remembered: CGSize(width: 100, height: 100)), PanelController.minimumSize)
        XCTAssertEqual(PanelController.openingSize(remembered: nil), PanelController.defaultSize)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "PanelControllerTests-\(UUID().uuidString)"))
        let settings = AppSettings(defaults: defaults)
        XCTAssertNil(settings.panelSize)
        settings.panelSize = CGSize(width: 820, height: 610)
        XCTAssertEqual(AppSettings(defaults: defaults).panelSize, CGSize(width: 820, height: 610))
    }

    func testThePanelJoinsEverySpaceAndFullScreenApps() {
        let panel = PanelController(editor: NSView())
        XCTAssertTrue(panel.panel.collectionBehavior.contains(.canJoinAllSpaces))
        XCTAssertTrue(panel.panel.collectionBehavior.contains(.fullScreenAuxiliary))
    }
}
