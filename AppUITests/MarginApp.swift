import AppKit
import XCTest

extension XCTestCase {
    /// Launches Margin against a fresh temporary notes folder and checks the two things every
    /// e2e test relies on: the status item exists, and the editor page reported the same bundle
    /// hash as App/Resources/Web/bundle-hash.txt. A stale web bundle fails every test here.
    @MainActor
    func launchMargin(notes: [(path: String, text: String, modified: Date)] = [], file: StaticString = #filePath, line: UInt = #line) throws -> XCUIApplication {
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
        let app = XCUIApplication()
        app.launchArguments = ["-MarginNotesRoot", root.path]
        app.launch()
        addTeardownBlock { @MainActor in app.terminate() }

        XCTAssertTrue(app.statusItems["MarginStatusItem"].waitForExistence(timeout: 5), "status item exists", file: file, line: line)

        let built = try String(contentsOf: URL(fileURLWithPath: #filePath)
            .deletingLastPathComponent().deletingLastPathComponent()
            .appendingPathComponent("App/Resources/Web/bundle-hash.txt"), encoding: .utf8)
            .trimmingCharacters(in: .whitespacesAndNewlines)
        let editor = app.groups["EditorHost"]
        let loaded = NSPredicate(format: "value != nil AND value != ''")
        let ready = XCTNSPredicateExpectation(predicate: loaded, object: editor)
        XCTAssertEqual(XCTWaiter().wait(for: [ready], timeout: 5), .completed, "the editor page reported ready", file: file, line: line)
        XCTAssertEqual(editor.value as? String, built, "the app loaded the web bundle the last make web built", file: file, line: line)
        return app
    }
}
