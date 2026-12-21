import XCTest

/// M34.4: a workspace's hotkey, set in Settings, Shortcuts, and pressed while another app is in front.
final class WorkspaceHotkeyUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testAWorkspacesHotkeyBringsTheWindowForwardInThatWorkspace() throws {
        let work = FileManager.default.temporaryDirectory.appendingPathComponent("MarginWork-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: work) }
        try Data("brief\n".utf8).write(to: work.appendingPathComponent("Brief.md"))
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())], arguments: ["-MarginWorkspace", work.path])

        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        app.typeKey(",", modifierFlags: .command)
        let settings = app.windows["Settings"]
        XCTAssertTrue(settings.waitForExistence(timeout: 5), "⌘, opened Settings")
        settings.radioButtons["Shortcuts"].click()
        let recorder = settings.descendants(matching: .any)["WorkspaceHotkey-\(work.lastPathComponent)"]
        XCTAssertTrue(recorder.waitForExistence(timeout: 5), "Shortcuts lists the workspace")
        recorder.click()
        app.typeKey("1", modifierFlags: [.control, .option])
        app.typeKey("w", modifierFlags: .command)
        XCTAssertTrue(settings.waitForNonExistence(timeout: 5), "Settings closed")

        let finder = XCUIApplication(bundleIdentifier: "com.apple.finder")
        finder.activate()
        XCTAssertTrue(finder.wait(for: .runningForeground, timeout: 5), "Finder is in front")
        finder.typeKey("1", modifierFlags: [.control, .option])
        XCTAssertTrue(app.wait(for: .runningForeground, timeout: 5), "⌃⌥1 brought Margin to the front")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "with its window open")
        XCTAssertTrue(app.tables["NoteList"].staticTexts["Brief"].waitForExistence(timeout: 5), "in the workspace the hotkey names")
    }
}
