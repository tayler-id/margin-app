import XCTest

/// M37.F1: the bar rides above the keyboard, where the thumb is while typing.
final class PhoneKeyboardUITests: XCTestCase {
    @MainActor
    func testTheBarSitsAboveTheKeyboard() throws {
        let notes = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("tools/shot-notes").path
        let app = XCUIApplication()
        app.launchArguments = ["-MarginPhoneSeedNotes", notes, "-MarginPhoneOpenNote", "Ideas.md"]
        app.launch()
        let page = app.webViews.firstMatch
        XCTAssertTrue(page.waitForExistence(timeout: 15), "the note's page is on screen")
        XCTAssertTrue(page.staticTexts["A pocket notebook that lives in the menu bar and opens with one key."].waitForExistence(timeout: 10), "the page shows the note")
        // A web view made before the window was up ended the app here (M37.F1).
        page.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.2)).tap()
        XCTAssertEqual(app.state, .runningForeground, "the app is still running after the tap")
        let keyboard = app.keyboards.firstMatch
        XCTAssertTrue(keyboard.waitForExistence(timeout: 10), "the software keyboard came up")
        let shot = XCTAttachment(screenshot: app.screenshot())
        shot.name = "M37.F1-bar-above-keyboard"
        shot.lifetime = .keepAlways
        add(shot)
        for name in ["Heading", "List", "Task", "Link"] {
            let button = app.buttons[name].firstMatch
            XCTAssertTrue(button.exists, "\(name) is in the bar")
            XCTAssertTrue(button.isHittable, "\(name) can be tapped with the keyboard up")
            XCTAssertLessThanOrEqual(button.frame.maxY, keyboard.frame.minY, "\(name) sits above the keyboard")
        }
    }
}
