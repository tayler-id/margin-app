import XCTest
@testable import Margin

/// M32.6: a macro is a list of commands in `.margin/macros/<name>.json`, which native reads, names
/// and writes, since the page writes no file.
final class MacroFolderTests: XCTestCase {
    private var root: URL!

    override func setUpWithError() throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("MacroFolderTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin/macros"), withIntermediateDirectories: true)
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func write(_ name: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(".margin/macros/\(name)"))
    }

    func testTheFolderListsEachMacroByNameWithItsCommandsAndSkipsWhatDoesNotRead() throws {
        try write("Tidy.json", #"{"commands": ["editor.taskItem", "editor.toggleCheckbox"]}"#)
        try write("Second step.json", #"{"commands": ["editor.bold"]}"#)
        try write("broken.json", "{")
        try write("wrong.json", #"{"commands": [1, 2]}"#)
        try write("README.md", "Macros live here.\n")
        XCTAssertEqual(MacroFolder.list(in: root), [
            MacroRow(name: "Second step", commands: ["editor.bold"]),
            MacroRow(name: "Tidy", commands: ["editor.taskItem", "editor.toggleCheckbox"]),
        ])
        XCTAssertEqual(MacroFolder.list(in: root.appendingPathComponent("Nowhere")), [])
    }

    func testAMacroIsKeptUnderItsNameAsItsListOfCommands() throws {
        try MacroFolder.save(["editor.taskItem", "editor.bold"], named: "Tidy up", in: root)
        let saved = try JSONSerialization.jsonObject(with: Data(contentsOf: root.appendingPathComponent(".margin/macros/Tidy up.json"))) as? [String: [String]]
        XCTAssertEqual(saved, ["commands": ["editor.taskItem", "editor.bold"]])
        XCTAssertEqual(MacroFolder.list(in: root).map(\.name), ["Tidy up"])
    }

    func testEachNameMarginCannotKeepSaysWhy() throws {
        try write("Tidy.json", #"{"commands": []}"#)
        let cases: [(String, String)] = [
            ("", "A macro needs a name."),
            ("  ", "A macro needs a name."),
            ("a/b", "A macro's name cannot hold / or :."),
            ("a:b", "A macro's name cannot hold / or :."),
            (".hidden", "A macro's name cannot start with a dot."),
            (String(repeating: "x", count: 65), "A macro's name is at most 64 characters."),
            ("Tidy", "A macro named Tidy is already in this notes folder."),
        ]
        for (name, problem) in cases {
            XCTAssertEqual(MacroFolder.problem(name: name, in: root), problem, name)
            XCTAssertThrowsError(try MacroFolder.save(["editor.bold"], named: name, in: root), name)
        }
        XCTAssertNil(MacroFolder.problem(name: "Tidy again", in: root))
    }

    /// M32.F1: a space at either end, or a control character, gives a file and a palette row that look like another's.
    func testANameWithASpaceAtAnEndOrAControlCharacterSaysWhy() throws {
        try write("Tidy.json", #"{"commands": []}"#)
        let cases: [(String, String)] = [
            (" Tidy", "A macro's name cannot start or end with a space."),
            ("Tidy ", "A macro's name cannot start or end with a space."),
            ("Ti\tdy", "A macro's name cannot hold a control character."),
            ("Ti\u{7}dy", "A macro's name cannot hold a control character."),
        ]
        for (name, problem) in cases {
            XCTAssertEqual(MacroFolder.problem(name: name, in: root), problem, name)
        }
        XCTAssertNil(MacroFolder.problem(name: "Ti dy", in: root))
    }
}

@MainActor
final class SaveMacroTests: XCTestCase {
    func testTheNameSheetSaysHowManyCommandsTheMacroRuns() {
        XCTAssertEqual([MacroNameSheet.detail(1), MacroNameSheet.detail(3)], ["It runs 1 command.", "It runs 3 commands."])
    }

    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("SaveMacroTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("Note.\n".utf8).write(to: root.appendingPathComponent("Note.md"))
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
    }

    override func tearDown() async throws {
        await model.stopWatching()
        for folder in [root!, root.appendingPathExtension("snapshots")] { try? FileManager.default.removeItem(at: folder) }
    }

    func testSavingAsksTheNameWritesTheFileAndSendsTheListToThePage() async throws {
        var asked: [Int] = []
        let reply = await model.saveMacro(SaveMacro(commands: ["editor.taskItem", "editor.toggleCheckbox", "editor.moveBlockDown"])) { count in
            asked.append(count)
            return "Tidy"
        }
        XCTAssertEqual(reply, MacroSaved(name: "Tidy"))
        XCTAssertEqual(asked, [3])
        XCTAssertEqual(MacroFolder.list(in: root), [MacroRow(name: "Tidy", commands: ["editor.taskItem", "editor.toggleCheckbox", "editor.moveBlockDown"])])
        XCTAssertEqual(editor.sent.last, .macros(Macros(list: [MacroRow(name: "Tidy", commands: ["editor.taskItem", "editor.toggleCheckbox", "editor.moveBlockDown"])])))
    }

    func testACancelledNameAndARefusedNameWriteNothing() async throws {
        let cancelled = await model.saveMacro(SaveMacro(commands: ["editor.bold"])) { _ in nil }
        XCTAssertEqual(cancelled, MacroSaved())
        let refused = await model.saveMacro(SaveMacro(commands: ["editor.bold"])) { _ in "a/b" }
        XCTAssertEqual(refused, MacroSaved(problem: "A macro's name cannot hold / or :."))
        XCTAssertEqual(MacroFolder.list(in: root), [])
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent(".margin/macros").path))
    }
}
