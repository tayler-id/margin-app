import XCTest
@testable import Margin

@MainActor
final class AgentPaneTests: XCTestCase {
    private let helper = "/Applications/Margin.app/Contents/Helpers/margin"

    private func event(_ tool: String, _ note: String? = nil, _ outcome: AgentEvent.Outcome = .ok, client: String = "claude-code", at seconds: TimeInterval = 0) -> AgentEvent {
        AgentEvent(at: Date(timeIntervalSince1970: seconds), client: client, tool: tool, note: note, outcome: outcome)
    }

    func testClaudeCodeGetsTheHelperInEveryProject() {
        XCTAssertEqual(AgentSetup.claudeCode.text(helper: helper), "claude mcp add --scope user margin -- /Applications/Margin.app/Contents/Helpers/margin mcp")
    }

    func testCodexGetsTheHelper() {
        XCTAssertEqual(AgentSetup.codex.text(helper: helper), "codex mcp add margin -- /Applications/Margin.app/Contents/Helpers/margin mcp")
    }

    func testAnyMCPClientGetsJSON() {
        XCTAssertEqual(AgentSetup.anyClient.text(helper: helper), #"{"mcpServers":{"margin":{"args":["mcp"],"command":"/Applications/Margin.app/Contents/Helpers/margin"}}}"#)
    }

    func testAPathTheShellWouldSplitIsQuoted() {
        XCTAssertEqual(AgentSetup.codex.text(helper: "/Users/a b/Margin.app/margin"), "codex mcp add margin -- '/Users/a b/Margin.app/margin' mcp")
        XCTAssertEqual(AgentSetup.codex.text(helper: "/Users/it's/margin"), #"codex mcp add margin -- '/Users/it'\''s/margin' mcp"#)
    }

    func testEachToolReadsAsAnAction() {
        XCTAssertEqual(event("search_notes").line, "searched notes")
        XCTAssertEqual(event("list_notes").line, "listed notes")
        XCTAssertEqual(event("read_note", "Plan.md").line, "read Plan.md")
        XCTAssertEqual(event("outline", "Plan.md").line, "outlined Plan.md")
        XCTAssertEqual(event("propose_edit", "Plan.md").line, "proposed an edit to Plan.md")
        XCTAssertEqual(event("propose_note").line, "proposed a note")
        XCTAssertEqual(event("something_else").line, "something_else")
    }

    func testARefusedOrStaleCallSaysSo() {
        XCTAssertEqual(event("read_note", "Private.md", .refused).line, "read Private.md, refused")
        XCTAssertEqual(event("propose_edit", "Plan.md", .stale).line, "proposed an edit to Plan.md, stale")
    }

    func testTheNewestEventsComeFirstAndFiveShow() {
        let window = SettingsModel()
        window.show(agentEvents: (0..<10).map { event("read_note", "\($0).md", at: TimeInterval($0)) })
        XCTAssertEqual(window.recentAgentEvents.map(\.note), ["9.md", "8.md", "7.md", "6.md", "5.md"])
    }

    func testTheSwitchTellsTheApp() {
        let window = SettingsModel()
        var told: [Bool] = []
        window.onAgentsChange = { told.append($0) }
        window.setAgents(true)
        XCTAssertTrue(window.agentsOn)
        window.setAgents(false)
        XCTAssertFalse(window.agentsOn)
        XCTAssertEqual(told, [true, false])
    }

    func testCopyHandsOverTheSetupForThisCopyOfTheApp() {
        let window = SettingsModel()
        var copied: [String] = []
        window.helperPath = "/Elsewhere/margin"
        window.onCopySetup = { copied.append($0) }
        window.copySetup(.codex)
        XCTAssertEqual(copied, ["codex mcp add margin -- /Elsewhere/margin mcp"])
    }

    func testAProblemShowsBesideTheSwitch() {
        let window = SettingsModel()
        window.show(agents: true, problem: "No socket.")
        XCTAssertTrue(window.agentsOn)
        XCTAssertEqual(window.agentProblem, "No socket.")
    }
}

@MainActor
final class AgentEventFeedTests: XCTestCase {
    private var path: String!
    private var settings: AppSettings!
    private var model: AppModel!

    override func setUp() async throws {
        path = NSTemporaryDirectory() + "e\(UUID().uuidString.prefix(8)).sock"
        settings = AppSettings(defaults: MemorySettings())
        model = AppModel(editor: FakeEditor(), settings: settings)
        model.agentSocket = path
    }

    override func tearDown() async throws {
        model.setAgents(false)
        unlink(path)
    }

    func testEachCallReachesSettings() async {
        var seen: [[String]] = []
        model.onAgentEvents = { seen.append($0.map(\.client)) }
        _ = await model.agentCall("list_notes", [:], client: "claude-code")
        _ = await model.agentCall("list_notes", [:], client: "codex")
        XCTAssertEqual(seen, [["claude-code"], ["claude-code", "codex"]])
    }

    func testASocketThatWillNotOpenSaysSo() {
        model.agentSocket = NSTemporaryDirectory() + String(repeating: "x", count: 200)
        model.setAgents(true)
        XCTAssertEqual(model.agentProblem, "Margin could not open its agent socket, so no agent can connect.")
        XCTAssertTrue(settings.agentsEnabled)
    }

    func testTurningItOffClearsTheProblem() {
        model.agentSocket = NSTemporaryDirectory() + String(repeating: "x", count: 200)
        model.setAgents(true)
        model.setAgents(false)
        XCTAssertNil(model.agentProblem)
    }

    func testAWorkingSocketHasNoProblem() {
        model.setAgents(true)
        XCTAssertNil(model.agentProblem)
    }

    func testAnIsolatedRunNeverUsesTheUsersSocket() {
        let path = AppDelegate.isolatedAgentSocket(chosen: nil)
        XCTAssertTrue(path.hasPrefix(FileManager.default.temporaryDirectory.path), path)
        XCTAssertTrue(path.hasSuffix("/agent.sock"), path)
        XCTAssertLessThan(path.utf8.count, 104)
        XCTAssertEqual(AppDelegate.isolatedAgentSocket(chosen: "/tmp/m.sock"), "/tmp/m.sock")
    }

    func testTheSocketFlagIsReadFromLaunchArguments() {
        XCTAssertEqual(LaunchOptions(arguments: ["Margin", "-MarginAgentSocket", "/tmp/m.sock"]).agentSocket, "/tmp/m.sock")
        XCTAssertNil(LaunchOptions(arguments: ["Margin", "-MarginAgentSocket"]).agentSocket)
    }
}
