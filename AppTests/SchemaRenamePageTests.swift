import WebKit
import XCTest
@testable import Margin

/// M22.5 across the real bridge: the built editor page in a web view that is never put in a
/// window, with the real model and store behind it. Only the question's sheet is stood in for.
/// The page's own tests cover the command with a stand-in for native, and AppModelTests cover
/// native with a stand-in for the page, so this is where the two meet.
@MainActor
final class SchemaRenamePageTests: XCTestCase {
    private var root: URL!
    private var host: EditorHost!
    private var model: AppModel!
    private var asked: [AppModel.SchemaRenameQuestion] = []

    private let schema = "# Shop\n\n```sql\nCREATE TABLE users (\n  id uuid PRIMARY KEY\n);\nCREATE INDEX users_id ON users (id);\n```\n"
    private let orders = "Orders belong to users.\n\n```sql\nCREATE TABLE orders (user_id uuid REFERENCES users (id));\n```\n\n```python\nusers = load()\n```\n"

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("SchemaRenamePageTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data(orders.utf8).write(to: root.appendingPathComponent("Orders.md"))
        try Data("I met some users today.\n".utf8).write(to: root.appendingPathComponent("Diary.md"))
        try Data(schema.utf8).write(to: root.appendingPathComponent("Schema.md"))
        for (name, seconds) in [("Orders.md", 1_000.0), ("Diary.md", 2_000.0), ("Schema.md", 3_000.0)] {
            try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSince1970: seconds)], ofItemAtPath: root.appendingPathComponent(name).path)
        }
        let web = try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web"))
        XCTAssertTrue(FileManager.default.fileExists(atPath: web.appendingPathComponent("index.html").path), "the test host holds the built page")
        host = EditorHost(webRoot: web)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "SchemaRenamePageTests-\(UUID().uuidString)"))
        model = AppModel(editor: host, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.trashItem = NoteStoreTests.trash(into: root.appendingPathExtension("trash"))
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        host.onSave = { [model] save in await model?.save(save) ?? SaveResult(outcome: .failed) }
        host.onRenameSchemaName = { [weak self] request in
            guard let self else { return SchemaNameRenamed(edits: []) }
            return await self.model.renameSchemaName(request) { question in
                self.asked.append(question)
                return .update
            }
        }
        try await model.choose(root, remember: false)
        await model.stopWatching()
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Schema.md"), "the newest note opens")
    }

    private func text(_ name: String) throws -> String {
        try String(contentsOf: root.appendingPathComponent(name), encoding: .utf8)
    }

    /// Answers the page's question as Return does after typing `name` over `old`, which the field must hold.
    private func answer(_ name: String, over old: String) async throws {
        let filled = try await host.webView.callAsyncJavaScript(
            """
            const input = document.querySelector(".palette-input");
            if (!input) return null;
            const was = input.value;
            input.value = name;
            input.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
            return was;
            """, arguments: ["name": name], contentWorld: .page)
        XCTAssertEqual(filled as? String, old, "the question is open with the old name in its field")
    }

    func testRenamingATableOnThePageWritesItsReferencesInAnotherNoteAndTheOpenNotesOwn() async throws {
        try await host.send(.runCommand(RunCommand(name: "caret", text: "CREATE TABLE users")))
        try await host.send(.runCommand(RunCommand(name: "schema.rename")))
        try await answer("people", over: "users")
        await waitUntilAsync { (try? self.text("Orders.md"))?.contains("REFERENCES people") == true }
        XCTAssertEqual(asked, [AppModel.SchemaRenameQuestion(kind: .table, from: "users", to: "people", references: 1, notes: 1)])
        XCTAssertEqual(try text("Orders.md"), "Orders belong to users.\n\n```sql\nCREATE TABLE orders (user_id uuid REFERENCES people (id));\n```\n\n```python\nusers = load()\n```\n", "prose and another language's block keep the word")
        XCTAssertEqual(try text("Diary.md"), "I met some users today.\n")
        // The open note's edits are the page's to make, and reach the disk with its next save.
        await waitUntilAsync {
            _ = await self.model.flush()
            return (try? self.text("Schema.md"))?.contains("CREATE TABLE people") == true
        }
        XCTAssertEqual(try text("Schema.md"), "# Shop\n\n```sql\nCREATE TABLE people (\n  id uuid PRIMARY KEY\n);\nCREATE INDEX users_id ON people (id);\n```\n")
    }

    func testRenamingAColumnOnThePageReachesTheReferenceInAnotherNote() async throws {
        try await host.send(.runCommand(RunCommand(name: "caret", text: "CREATE TABLE users (\n  id")))
        try await host.send(.runCommand(RunCommand(name: "schema.rename")))
        try await answer("user key", over: "id")
        await waitUntilAsync { (try? self.text("Orders.md"))?.contains("user key") == true }
        XCTAssertEqual(asked, [AppModel.SchemaRenameQuestion(kind: .column, from: "id", to: "user key", references: 1, notes: 1)])
        XCTAssertEqual(try text("Orders.md"), "Orders belong to users.\n\n```sql\nCREATE TABLE orders (user_id uuid REFERENCES users (\"user key\"));\n```\n\n```python\nusers = load()\n```\n")
        await waitUntilAsync {
            _ = await self.model.flush()
            return (try? self.text("Schema.md"))?.contains("user key") == true
        }
        XCTAssertEqual(try text("Schema.md"), "# Shop\n\n```sql\nCREATE TABLE users (\n  \"user key\" uuid PRIMARY KEY\n);\nCREATE INDEX users_id ON users (\"user key\");\n```\n")
    }
}
