import AppKit
import XCTest

/// M32.6 in the real app: Record Macro, two commands, Stop Recording, a name in the sheet and Save,
/// then the macro's file in the notes folder. The sheet is native, so no page test reaches it.
final class MacroUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    private func palette(_ app: XCUIApplication, _ query: String, _ title: String) {
        app.typeKey("p", modifierFlags: [.command, .shift])
        XCTAssertTrue(app.comboBoxes["Command"].waitForExistence(timeout: 5), "the palette opened")
        app.typeText(query)
        // A row with a shortcut also names its keys, so the row is found by how its label starts.
        let row = app.staticTexts.matching(NSPredicate(format: "title BEGINSWITH %@ OR label BEGINSWITH %@ OR value BEGINSWITH %@", title, title, title)).firstMatch
        XCTAssertTrue(row.waitForExistence(timeout: 5), "the palette lists \(title)")
        app.typeKey(.return, modifierFlags: [])
    }

    /// Counts the pixels in a band around `element`, from 2 points inside its edge to 3 outside,
    /// where AppKit draws its focus ring, and how many of them are saturated.
    @MainActor
    private func ring(around element: XCUIElement, in app: XCUIApplication) throws -> (checked: Int, saturated: Int) {
        let panel = app.panel.frame
        let image = try XCTUnwrap(NSBitmapImageRep(data: app.panel.screenshot().pngRepresentation))
        let scale = CGFloat(image.pixelsWide) / panel.width
        let frame = element.frame.offsetBy(dx: -panel.minX, dy: -panel.minY)
        let outer = frame.insetBy(dx: -3, dy: -3)
        let inner = frame.insetBy(dx: 2, dy: 2)
        var checked = 0
        var saturated = 0
        for y in Int(outer.minY * scale)..<Int(outer.maxY * scale) {
            for x in Int(outer.minX * scale)..<Int(outer.maxX * scale) where !inner.contains(CGPoint(x: CGFloat(x) / scale, y: CGFloat(y) / scale)) {
                let color = try XCTUnwrap(image.colorAt(x: x, y: y)?.usingColorSpace(.deviceRGB), "pixel \(x), \(y) is in the shot")
                checked += 1
                if color.saturationComponent > 0.35, color.brightnessComponent > 0.3 { saturated += 1 }
            }
        }
        return (checked, saturated)
    }

    /// Polls the notes folder until `name` exists, and gives its text.
    @MainActor
    private func file(_ app: XCUIApplication, _ name: String, timeout: TimeInterval = 5) throws -> String? {
        let url = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent(name)
        let deadline = Date(timeIntervalSinceNow: timeout)
        while Date() < deadline {
            if let data = try? Data(contentsOf: url) { return String(decoding: data, as: UTF8.self) }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
        }
        return nil
    }

    @MainActor
    func testRecordingTwoCommandsAsksTheNameInASheetAndWritesTheMacro() throws {
        let app = try launchMargin(notes: [(path: "Tasks.md", text: "word\n", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        editor.click()
        palette(app, "record macro", "Record Macro")
        palette(app, "task item", "Task item")
        palette(app, "toggle the checkbox", "Toggle the checkbox")
        palette(app, "stop recording", "Stop Recording")

        let sheet = app.sheets.firstMatch
        XCTAssertTrue(sheet.waitForExistence(timeout: 5), "the sheet asks the macro's name")
        XCTAssertTrue(sheet.staticTexts["Save Macro"].exists)
        XCTAssertTrue(sheet.staticTexts["It runs 2 commands."].exists, "with the number of commands kept")
        let name = sheet.textFields["MacroName"]
        name.typeText("Done")
        let band = try ring(around: name, in: app)
        XCTAssertGreaterThan(band.checked, 1000, "the band around the field was read")
        XCTAssertEqual(band.saturated, 0, "the name field draws no accent ring")
        let shot = XCTAttachment(screenshot: app.panel.screenshot())
        shot.name = "macro-name-sheet"
        shot.lifetime = .keepAlways
        add(shot)
        sheet.buttons["Save"].click()

        let written = try XCTUnwrap(try file(app, ".margin/macros/Done.json"), "the macro's file was written")
        let commands = (try JSONSerialization.jsonObject(with: Data(written.utf8)) as? [String: Any])?["commands"] as? [String]
        XCTAssertEqual(commands, ["editor.taskItem", "editor.toggleCheckbox"])
    }
}
