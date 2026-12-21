import XCTest

final class EditorUITests: XCTestCase {
    override func setUpWithError() throws {
        continueAfterFailure = false
    }

    @MainActor
    func testEditShortcutsInTheEditor() throws {
        let app = try launchMargin(notes: [(path: "Blank.md", text: "", modified: Date())])
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 2), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        let value = { (editor.value as? String ?? "").trimmingCharacters(in: .newlines) }
        editor.click()

        editor.typeText("alpha")
        editor.typeKey("a", modifierFlags: .command)
        editor.typeText("beta")
        XCTAssertEqual(value(), "beta", "⌘A selects all")

        editor.typeKey("a", modifierFlags: .command)
        editor.typeKey("c", modifierFlags: .command)
        editor.typeKey(.rightArrow, modifierFlags: [])
        editor.typeText(" ")
        editor.typeKey("v", modifierFlags: .command)
        XCTAssertEqual(value(), "beta beta", "⌘C then ⌘V pastes")

        editor.typeKey("a", modifierFlags: .command)
        editor.typeKey("x", modifierFlags: .command)
        XCTAssertEqual(value(), "Start writing, or type / to insert a block", "⌘X cuts, and an empty note reads as its hint")
        editor.typeKey("v", modifierFlags: .command)
        XCTAssertEqual(value(), "beta beta", "⌘V pastes what ⌘X cut")

        editor.typeKey("z", modifierFlags: .command)
        XCTAssertEqual(value(), "Start writing, or type / to insert a block", "⌘Z undoes the paste")
        editor.typeKey("z", modifierFlags: [.command, .shift])
        XCTAssertEqual(value(), "beta beta", "⇧⌘Z redoes it")
    }

    /// Enter, Tab and ⇧Tab reach the editor's list handling in the real panel, where AppKit could
    /// take Tab to move between controls before the page sees it.
    @MainActor
    func testEnterTabAndShiftTabShapeAListOnDisk() throws {
        let app = try launchMargin(notes: [(path: "List.md", text: "", modified: Date())])
        let root = try XCTUnwrap(app.launchArguments.last)
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        editor.click()

        editor.typeText("- milk")
        editor.typeKey(.return, modifierFlags: [])
        editor.typeText("oat")
        editor.typeKey(.tab, modifierFlags: [])
        editor.typeKey(.return, modifierFlags: [])
        editor.typeText("rice")
        editor.typeKey(.tab, modifierFlags: .shift)

        let note = URL(fileURLWithPath: root).appendingPathComponent("List.md")
        let shaped = NSPredicate { _, _ in (try? String(contentsOf: note, encoding: .utf8)) == "- milk\n  - oat\n- rice" }
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: shaped, object: nil)], timeout: 5), .completed, "the list reached disk as typed")
    }

    /// The formatting shortcuts reach the page in the real panel. No menu item owns them, so a
    /// system shortcut such as a service bound to ⌘⇧L would show up here.
    @MainActor
    func testFormattingShortcutsReachTheEditor() throws {
        let app = try launchMargin(notes: [(path: "Format.md", text: "", modified: Date())])
        let root = try XCTUnwrap(app.launchArguments.last)
        app.send("margin://toggle")
        XCTAssertTrue(app.panel.waitForExistence(timeout: 5), "panel opened")
        let editor = app.webViews.firstMatch.textViews.firstMatch
        XCTAssertTrue(editor.waitForExistence(timeout: 5), "editor exists")
        editor.click()

        editor.typeText("milk")
        editor.typeKey("t", modifierFlags: [.command, .shift])
        editor.typeKey("l", modifierFlags: [.command, .shift])
        editor.typeKey("b", modifierFlags: .command)
        editor.typeText("oat")

        let note = URL(fileURLWithPath: root).appendingPathComponent("Format.md")
        let formatted = NSPredicate { _, _ in (try? String(contentsOf: note, encoding: .utf8)) == "- [x] milk**oat**" }
        XCTAssertEqual(XCTWaiter().wait(for: [XCTNSPredicateExpectation(predicate: formatted, object: nil)], timeout: 5), .completed, "⌘⇧T, ⌘⇧L and ⌘B reached the editor")
    }
}
