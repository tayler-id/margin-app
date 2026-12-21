import AppKit
import XCTest
@testable import Margin

@MainActor
final class FakeSleepGate: SleepGate {
    var onWillSleep: ((@escaping @MainActor () -> Void) -> Void)?

    /// Announces sleep the way the system does. Sleep goes ahead once `allow` runs.
    func willSleep(allow: @escaping @MainActor () -> Void) {
        onWillSleep?(allow)
    }
}

@MainActor
final class FlushTriggerTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private var panel: PanelController!
    private var sleep: FakeSleepGate!
    private let beta = NoteID(relativePath: "B.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("FlushTriggerTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("beta\n".utf8).write(to: root.appendingPathComponent("B.md"))
        editor = FakeEditor()
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "FlushTriggerTests-\(UUID().uuidString)"))
        model = AppModel(editor: editor, settings: AppSettings(defaults: defaults))
        try await model.choose(root, remember: false)
        XCTAssertEqual(model.openNote, beta)
        panel = PanelController(editor: NSView())
        sleep = FakeSleepGate()
        flushBeforeCloseAndSleep(model: model, panel: panel, sleep: sleep)
    }

    private func text(_ name: String) throws -> String {
        try String(contentsOf: root.appendingPathComponent(name), encoding: .utf8)
    }

    func testClosingThePanelWritesTheTypedTextBeforeItOrdersOut() async throws {
        editor.flushReply = FlushResult(id: beta, epoch: model.epoch, version: 1, text: "beta typed before close\n")
        await panel.close().value
        XCTAssertEqual(try text("B.md"), "beta typed before close\n")
    }

    func testSleepWaitsUntilTheTypedTextIsOnDisk() async throws {
        editor.flushReply = FlushResult(id: beta, epoch: model.epoch, version: 1, text: "beta typed before sleep\n")
        let allowed = expectation(description: "sleep allowed")
        var onDiskWhenAllowed: String?
        sleep.willSleep { [self] in
            onDiskWhenAllowed = try? text("B.md")
            allowed.fulfill()
        }
        await fulfillment(of: [allowed], timeout: 5)
        XCTAssertEqual(onDiskWhenAllowed, "beta typed before sleep\n")
    }

    func testTheSystemGateAllowsIdleSleepAtOnceAndHoldsSleepForMargin() {
        var allowed: [Int] = []
        let gate = SystemSleepGate(allowChange: { _, id in allowed.append(id) })
        var held: (@MainActor () -> Void)?
        gate.onWillSleep = { held = $0 }
        gate.handle(SystemSleepGate.canSystemSleep, argument: 7)
        gate.handle(SystemSleepGate.systemWillSleep, argument: 8)
        XCTAssertEqual(allowed, [7], "idle sleep is allowed at once, real sleep waits for Margin")
        held?()
        XCTAssertEqual(allowed, [7, 8])
    }

    func testTheSystemGateRegistersWithIOKit() {
        XCTAssertTrue(SystemSleepGate().register())
    }

    /// The tests run inside Margin.app, so its delegate has already wired its own panel and gate.
    func testTheRunningAppFlushesBeforeCloseAndSleep() throws {
        let app = try XCTUnwrap(NSApp.delegate as? AppDelegate)
        XCTAssertNotNil(app.panel.beforeClose)
        XCTAssertNotNil(app.sleepGate.onWillSleep)
    }

    func testTheRunningAppSearchesFromItsFieldIntoItsList() throws {
        let app = try XCTUnwrap(NSApp.delegate as? AppDelegate)
        XCTAssertTrue(app.panel.searchField.target === app.list)
        XCTAssertEqual(app.panel.searchField.action, #selector(NoteListController.searchChanged(_:)))
    }
}
