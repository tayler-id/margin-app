import XCTest

final class SpikeUITests: XCTestCase {
    func testStatusItemOpensPanel() throws {
        let app = XCUIApplication()
        app.launch()
        let button = app.statusItems.firstMatch
        XCTAssertTrue(button.waitForExistence(timeout: 5), "status item exists")
        button.click()
        let editor = app.textFields["editor"]
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "panel opened by status item click")
        editor.click()
        editor.typeKey("a", modifierFlags: .command)
        editor.typeText("typed by xcuitest")
        XCTAssertEqual(editor.value as? String, "typed by xcuitest")
        let web = app.webViews.firstMatch
        XCTAssertTrue(web.waitForExistence(timeout: 5), "webview exists")
        let ed = web.textViews.firstMatch.exists ? web.textViews.firstMatch : web.otherElements["webeditor"]
        ed.click()
        ed.typeKey("a", modifierFlags: .command)
        ed.typeText("cm6 stand-in")
        let v = (web.textViews.firstMatch.value as? String) ?? ""
        XCTAssertEqual(v, "cm6 stand-in", "select-all then type replaced web text")
        let shot = XCUIScreen.main.screenshot()
        try shot.pngRepresentation.write(to: URL(fileURLWithPath: NSTemporaryDirectory() + "spike-shot.png"))
    }
}
