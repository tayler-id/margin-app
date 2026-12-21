import AppKit
import XCTest

extension XCUIApplication {
    /// XCUITest reports Margin's NSPanel as a dialog, not a window.
    var panel: XCUIElement { dialogs["MarginPanel"] }

    /// Sends a margin:// URL to the build under test, which sits beside the test runner.
    /// XCUIApplication.open(_:) starts a new instance for every URL here, and a plain
    /// NSWorkspace open goes to /Applications/Margin.app, the scheme's default handler.
    func send(_ url: String) {
        guard let url = URL(string: url) else { return XCTFail("bad URL \(url)") }
        let build = Bundle.main.bundleURL.deletingLastPathComponent().appendingPathComponent("Margin.app")
        NSWorkspace.shared.open([url], withApplicationAt: build, configuration: NSWorkspace.OpenConfiguration())
    }
}

extension XCUIElement {
    /// The note list's note rows, without its section headers or the Create row.
    var noteRows: XCUIElementQuery { tableRows.containing(.staticText, identifier: "NoteRowTitle") }
}

extension XCTestCase {
    /// What the notes folder's `name` holds once it stops holding `old`, or `old` after `timeout`.
    /// A test compares the result to a literal, so a wrong write fails with the text it wrote.
    @MainActor
    func text(of name: String, in app: XCUIApplication, after old: String, timeout: TimeInterval = 10) throws -> String {
        let url = URL(fileURLWithPath: try XCTUnwrap(app.launchArguments.last)).appendingPathComponent(name)
        let deadline = Date(timeIntervalSinceNow: timeout)
        var now = try String(contentsOf: url, encoding: .utf8)
        while now == old, Date() < deadline {
            RunLoop.current.run(until: Date(timeIntervalSinceNow: 0.1))
            now = (try? String(contentsOf: url, encoding: .utf8)) ?? now
        }
        return now
    }

    /// Launches Margin against a fresh temporary notes folder and checks the two things every
    /// e2e test relies on: the status item exists, and the editor page reported the same bundle
    /// hash as App/Resources/Web/bundle-hash.txt. A stale web bundle fails every test here. The
    /// default note is there because an empty folder's empty state hides the editor, which holds
    /// the hash.
    @MainActor
    func launchMargin(notes: [(path: String, text: String, modified: Date)] = [(path: "Note.md", text: "note\n", modified: Date())], arguments: [String] = [], files: [(path: String, data: Data)] = [], file: StaticString = #filePath, line: UInt = #line) throws -> XCUIApplication {
        let saved = NSPasteboard.general.string(forType: .string)
        addTeardownBlock { @MainActor in
            NSPasteboard.general.clearContents()
            if let saved { NSPasteboard.general.setString(saved, forType: .string) }
        }
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("MarginUITests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        for note in notes {
            let url = root.appendingPathComponent(note.path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(note.text.utf8).write(to: url)
            try FileManager.default.setAttributes([.modificationDate: note.modified], ofItemAtPath: url.path)
        }
        for extra in files {
            let url = root.appendingPathComponent(extra.path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try extra.data.write(to: url)
        }
        let app = XCUIApplication()
        // Notes the tests trash go to a folder beside the notes, never to the user's Trash. The notes
        // folder stays the last argument, which tests read back.
        app.launchArguments = ["-MarginTrash", root.appendingPathExtension("trash").path] + arguments + ["-MarginNotesRoot", root.path]
        app.launch()
        addTeardownBlock { @MainActor in app.terminate() }

        XCTAssertTrue(app.statusItems["MarginStatusItem"].waitForExistence(timeout: 5), "status item exists", file: file, line: line)

        let built = try String(contentsOf: URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("App/Resources/Web/bundle-hash.txt"), encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        // A hidden window's views are not in the accessibility tree, so the panel opens for the
        // check and closes again before the test starts.
        let panel = app.panel
        app.send("margin://toggle")
        XCTAssertTrue(panel.waitForExistence(timeout: 5), "panel opened for the bundle check", file: file, line: line)
        let editor = app.groups["EditorHost"]
        let loaded = NSPredicate(format: "value != nil AND value != ''")
        let ready = XCTNSPredicateExpectation(predicate: loaded, object: editor)
        XCTAssertEqual(XCTWaiter().wait(for: [ready], timeout: 5), .completed, "the editor page reported ready", file: file, line: line)
        XCTAssertEqual(editor.value as? String, built, "the app loaded the web bundle the last make web built", file: file, line: line)
        app.send("margin://toggle")
        XCTAssertTrue(panel.waitForNonExistence(timeout: 5), "panel closed after the bundle check", file: file, line: line)
        return app
    }
}
