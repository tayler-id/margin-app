import XCTest

/// M34.3: switching workspaces in the real app, from the folder menu and from the palette.
final class WorkspaceUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testTheFolderMenuSwitchesToAWorkspaceAndThePaletteSwitchesBack() throws {
        let work = FileManager.default.temporaryDirectory.appendingPathComponent("MarginWork-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: work) }
        try Data("brief\n".utf8).write(to: work.appendingPathComponent("Brief.md"))
        let app = try launchMargin(notes: [(path: "Plan.md", text: "plan\n", modified: Date())], arguments: ["-MarginWorkspace", work.path])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let list = app.tables["NoteList"]
        XCTAssertTrue(list.staticTexts["Plan"].waitForExistence(timeout: 5), "the notes folder lists Plan")

        let menu = app.panel.popUpButtons["FolderScope"]
        menu.click()
        let workItem = app.menuItems[work.lastPathComponent]
        XCTAssertTrue(workItem.waitForExistence(timeout: 5), "the folder menu lists the other workspace")
        workItem.click()
        XCTAssertTrue(list.staticTexts["Brief"].waitForExistence(timeout: 5), "the list shows the workspace's note")
        XCTAssertTrue(list.staticTexts["Plan"].waitForNonExistence(timeout: 5), "and not the first folder's")

        app.typeKey("p", modifierFlags: [.command, .shift])
        XCTAssertTrue(app.comboBoxes["Command"].waitForExistence(timeout: 5), "the palette opened")
        app.typeText("Switch Workspace")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertTrue(app.panel.descendants(matching: .any)["Workspaces"].waitForExistence(timeout: 5), "the list of workspaces opened")
        app.typeKey(.return, modifierFlags: [])
        XCTAssertTrue(list.staticTexts["Plan"].waitForExistence(timeout: 5), "Return went back to the workspace before")
    }
}
