import AppKit
import XCTest

/// The slash menu, the format popover and inline images in the real panel (M12b.6 to M12b.8),
/// which `make shot` cannot reach. Each test attaches window-only shots for its box.
final class EditorFeelUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    private func openEditor(_ app: XCUIApplication) -> XCUIElement {
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "the editor is on screen")
        return editor
    }

    private func keep(_ shot: XCUIScreenshot, as name: String) {
        let attachment = XCTAttachment(screenshot: shot)
        attachment.name = name
        attachment.lifetime = .keepAlways
        add(attachment)
    }

    /// Polls the note on disk until it holds `text`.
    @MainActor
    private func note(_ app: XCUIApplication, _ name: String, holds text: String) throws -> Bool {
        let url = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent(name)
        let deadline = Date(timeIntervalSinceNow: 5)
        while Date() < deadline {
            if let data = try? Data(contentsOf: url), String(decoding: data, as: UTF8.self) == text { return true }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
        }
        return false
    }

    /// What the note's file holds once it holds `wanted`, or what it held last after five seconds,
    /// so a failed comparison shows the text that was there.
    private func text(of name: String, in app: XCUIApplication, becoming wanted: String) throws -> String {
        let url = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent(name)
        let deadline = Date(timeIntervalSinceNow: 5)
        var held = ""
        while Date() < deadline {
            if let data = try? Data(contentsOf: url) { held = String(decoding: data, as: UTF8.self) }
            if held == wanted { break }
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
        }
        return held
    }

    @MainActor
    func testTheSlashListInsertsAHeadingAtTheCaret() throws {
        for appearance in ["light", "dark"] {
            let app = try launchMargin(notes: [(path: "Plan.md", text: "Plan\n\n", modified: Date())], arguments: ["-MarginAppearance", appearance])
            let editor = openEditor(app)
            editor.click()
            editor.typeKey(.downArrow, modifierFlags: .command)
            editor.typeText("/")
            let row = app.webViews.firstMatch.staticTexts.matching(NSPredicate(format: "title BEGINSWITH 'Heading 1'")).firstMatch
            XCTAssertTrue(row.waitForExistence(timeout: 5), "/ opened the list")
            keep(app.panel.screenshot(), as: "slash-\(appearance)")
            editor.typeKey(.return, modifierFlags: [])
            XCTAssertTrue(try note(app, "Plan.md", holds: "Plan\n\n# "), "Return inserted the block's marks")
            app.terminate()
        }
    }

    /// M18.3: a template in the notes folder reaches the slash list under its kicker, and Return
    /// puts it in with the title filled and its first field selected.
    @MainActor
    func testATemplateFromTheNotesFolderGoesInFromTheSlashList() throws {
        for appearance in ["light", "dark"] {
            let app = try launchMargin(
                notes: [(path: "Standup.md", text: "", modified: Date())],
                arguments: ["-MarginAppearance", appearance],
                files: [(path: ".margin/templates/Retro.md", data: Data("# $TITLE retro\n\n${1:What went well}\n".utf8))])
            let editor = openEditor(app)
            editor.click()
            editor.typeText("/re")
            let list = app.webViews.firstMatch.staticTexts
            XCTAssertTrue(list.matching(NSPredicate(format: "title BEGINSWITH 'Retro'")).firstMatch.waitForExistence(timeout: 5), "the folder's template is in the list")
            XCTAssertTrue(list.matching(NSPredicate(format: "title BEGINSWITH 'Research'")).firstMatch.exists, "after a built-in one")
            keep(app.panel.screenshot(), as: "slash-templates-\(appearance)")
            editor.typeText("tro")
            // The list refreshes for about a tenth of a second after a letter, and Return in that time is a
            // line break. So the test waits, as a person reading the list does, until the other row is gone.
            let research = list.matching(NSPredicate(format: "title BEGINSWITH 'Research'")).firstMatch
            let narrowed = Date(timeIntervalSinceNow: 5)
            while research.exists, Date() < narrowed { RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.05)) }
            XCTAssertFalse(research.exists, "typing on narrowed the list to the one template")
            editor.typeKey(.return, modifierFlags: [])
            editor.typeText("Fast builds")
            let wanted = "# Standup retro\n\nFast builds\n"
            XCTAssertEqual(try text(of: "Standup.md", in: app, becoming: wanted), wanted, "Return put the template in, and typing took its first field's place")
            app.terminate()
        }
    }

    @MainActor
    func testAMouseSelectionShowsThePopoverAndBoldWrapsTheWord() throws {
        for appearance in ["light", "dark"] {
            let app = try launchMargin(notes: [(path: "Plan.md", text: "Plan the launch\n", modified: Date())], arguments: ["-MarginAppearance", appearance])
            let editor = openEditor(app)
            editor.coordinate(withNormalizedOffset: .zero).withOffset(CGVector(dx: 46, dy: 40)).doubleClick()
            let bold = app.webViews.firstMatch.checkBoxes["Bold"]
            XCTAssertTrue(bold.waitForExistence(timeout: 5), "the selection brought up the popover")
            keep(app.panel.screenshot(), as: "popover-\(appearance)")
            bold.click()
            XCTAssertTrue(try note(app, "Plan.md", holds: "**Plan** the launch\n"), "Bold wrapped the word")
            app.terminate()
        }
    }

    /// margin-file:'s first run with the widget, which only the real scheme handler can serve.
    @MainActor
    func testAnImageInANoteShowsUnderItsLine() throws {
        let picture = NSImage(size: NSSize(width: 480, height: 240), flipped: false) { rect in
            NSColor.systemTeal.setFill()
            rect.fill()
            return true
        }
        let png = try XCTUnwrap(picture.tiffRepresentation.flatMap(NSBitmapImageRep.init(data:))?.representation(using: .png, properties: [:]))
        let app = try launchMargin(
            notes: [(path: "Trip.md", text: "Trip\n\n![The sky](attachments/sky.png)\n\nAfter\n", modified: Date())],
            arguments: ["-MarginAppearance", "light"],
            files: [(path: "attachments/sky.png", data: png)])
        _ = openEditor(app)
        let image = app.webViews.firstMatch.images["The sky"]
        XCTAssertTrue(image.waitForExistence(timeout: 5), "the image drew in the note")
        XCTAssertGreaterThan(image.frame.height, 100, "at its own size")
        keep(app.panel.screenshot(), as: "inline-image")
    }
}
