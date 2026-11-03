import AppKit
import XCTest

/// ⌘V with an image on the pasteboard in the real panel writes the image into the attachments
/// folder and links it from the note.
final class ImagePasteUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testAPastedImageLandsInTheAttachmentsFolderAndTheNoteLinksIt() throws {
        let app = try launchMargin(notes: [(path: "Journal/Day.md", text: "", modified: Date())])
        let root = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last))
        let png = try XCTUnwrap(Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="))
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setData(png, forType: .png)
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        editor.click()
        editor.typeKey("v", modifierFlags: .command)

        let attachments = root.appendingPathComponent("attachments")
        let note = root.appendingPathComponent("Journal/Day.md")
        let pasted = NSPredicate { _, _ in
            guard let files = try? FileManager.default.contentsOfDirectory(atPath: attachments.path), files.count == 1, let name = files.first,
                  let bytes = try? Data(contentsOf: attachments.appendingPathComponent(name)), bytes.starts(with: [0x89, 0x50, 0x4E, 0x47]),
                  let text = try? String(contentsOf: note, encoding: .utf8) else { return false }
            return text == "![](../attachments/\(name.replacingOccurrences(of: " ", with: "%20")))"
                && name.range(of: #"^\d{4}-\d{2}-\d{2} \d{2}\.\d{2}\.\d{2}\.png$"#, options: .regularExpression) != nil
        }
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: pasted, object: nil)], timeout: 5), .completed, "one PNG in attachments, linked from Day.md")
    }

    /// Pasted over a selection, the image replaces it once the file is written.
    @MainActor
    func testAnImagePastedOverASelectionReplacesIt() throws {
        let app = try launchMargin(notes: [(path: "Day.md", text: "Replace me", modified: Date())])
        let root = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last))
        let png = try XCTUnwrap(Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=="))
        NSPasteboard.general.clearContents()
        NSPasteboard.general.setData(png, forType: .png)
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        editor.click()
        editor.typeKey("a", modifierFlags: .command)
        editor.typeKey("v", modifierFlags: .command)
        let attachments = root.appendingPathComponent("attachments")
        let note = root.appendingPathComponent("Day.md")
        let replaced = NSPredicate { _, _ in
            guard let name = (try? FileManager.default.contentsOfDirectory(atPath: attachments.path))?.first,
                  let text = try? String(contentsOf: note, encoding: .utf8) else { return false }
            return text == "![](attachments/\(name.replacingOccurrences(of: " ", with: "%20")))"
        }
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: replaced, object: nil)], timeout: 5), .completed, "the link replaced the selected text, not \(String(reflecting: try? String(contentsOf: note, encoding: .utf8)))")
    }
}
