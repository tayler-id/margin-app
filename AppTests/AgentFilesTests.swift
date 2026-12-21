import XCTest
@testable import Margin

/// M24.57: the agent instruction files native finds, hidden ones among them, and what it passes over.
final class AgentFilesTests: XCTestCase {
    private var root: URL!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AgentFilesTests-\(UUID().uuidString)")
        for path in ["CLAUDE.md", "docs/AGENTS.md", "GEMINI.md", ".claude/CLAUDE.md", ".claude/rules/api/style.md", ".claude/skills/release/SKILL.md", ".claude/skills/release/notes.md", ".claude/agents/reviewer.md", ".claude/settings.json", ".cursor/rules/ts.mdc", ".cursor/rules/old.md", ".github/copilot-instructions.md", ".github/instructions/models.instructions.md", ".github/workflows/ci.yml", "node_modules/pkg/AGENTS.md", ".git/AGENTS.md", "Notes.md"] {
            let url = root.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data("# \(path)\n".utf8).write(to: url)
        }
        try FileManager.default.createDirectory(at: root.appendingPathComponent("big"), withIntermediateDirectories: true)
        try Data(count: AgentFiles.largest + 1).write(to: root.appendingPathComponent("big/AGENTS.md"))
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    func testTheInstructionFilesComeByPathWithHiddenOnesAndTheRestPassedOver() {
        let found = AgentFiles.find(root: root)
        XCTAssertEqual(found.files.map(\.path), [
            ".claude/CLAUDE.md", ".claude/agents/reviewer.md", ".claude/rules/api/style.md", ".claude/skills/release/SKILL.md",
            ".cursor/rules/old.md", ".cursor/rules/ts.mdc", ".github/copilot-instructions.md", ".github/instructions/models.instructions.md",
            "CLAUDE.md", "GEMINI.md", "docs/AGENTS.md",
        ])
        XCTAssertEqual(found.files.first?.text, "# .claude/CLAUDE.md\n")
        XCTAssertEqual(found.tooBig, ["big/AGENTS.md"])
    }

    func testAPathIsAnAgentFileByItsAgentsOwnNamesAndPlaces() {
        XCTAssertEqual(["CLAUDE.local.md", "a/b/GEMINI.md", ".claude/rules/x.md", ".claude/skills/s/SKILL.md", ".claude/skills/SKILL.md", ".claude/agents/a/b.md", ".github/instructions/x.md", "docs/.github/copilot-instructions.md"].map(AgentFiles.isAgentFile), [true, true, true, true, false, false, false, true])
    }
}

/// M24.57: the model reads the folder's agent files, and opens a listed one or shows a hidden one.
@MainActor
final class AgentFilesModelTests: XCTestCase {
    private var root: URL!
    private var model: AppModel!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AgentFilesModelTests-\(UUID().uuidString)")
        for path in ["Notes/CLAUDE.md", "Notes/Plan.md", "Notes/.claude/agents/reviewer.md"] {
            let url = root.appendingPathComponent(path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data("# x\n".utf8).write(to: url)
        }
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathComponent("Snapshots")
        model.backupsBase = root.appendingPathComponent("Backups")
        try await model.choose(root.appendingPathComponent("Notes"), remember: false)
        await model.stopWatching()
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    func testTheFilesComeAndAListedOneOpensAndAHiddenOneShowsInFinder() async {
        XCTAssertEqual(model.agentFiles().files.map(\.path), [".claude/agents/reviewer.md", "CLAUDE.md"])
        var shown: [URL] = []
        model.reveal = { shown.append($0) }
        await model.open(NoteID(relativePath: "Plan.md"))
        XCTAssertEqual(model.openNote, NoteID(relativePath: "Plan.md"))
        await model.showAgentFile("CLAUDE.md")
        XCTAssertEqual(model.openNote, NoteID(relativePath: "CLAUDE.md"))
        await model.showAgentFile(".claude/agents/reviewer.md")
        await model.showAgentFile("../outside.md")
        XCTAssertEqual(shown.map(\.lastPathComponent), ["reviewer.md"])
    }
}
