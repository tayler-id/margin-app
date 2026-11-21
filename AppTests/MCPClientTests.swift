import XCTest
@testable import Margin

/// M41.21: Margin runs an MCP server the user added as a child process and speaks JSON-RPC to it
/// over stdio, one message a line. `tools/mcp-fixture.py` stands in for the user's server.
final class MCPClientTests: XCTestCase {
    private let fixture = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("tools/mcp-fixture.py")

    func testTheCommandLineSplitsAsAShellWould() {
        XCTAssertEqual(MCPClient.split(#"npx -y "@scope/server" --root '/Users/a b' plain\ space"#), ["npx", "-y", "@scope/server", "--root", "/Users/a b", "plain space"])
        XCTAssertEqual(MCPClient.split("  uvx   tide-server  "), ["uvx", "tide-server"])
        XCTAssertEqual(MCPClient.split(""), [])
    }

    func testAServerListsItsToolsRunsOneAndStops() async throws {
        let client = MCPClient(name: "fixture", commandLine: "python3 '\(fixture.path)'")
        let tools = try await client.start()
        XCTAssertEqual(tools.map(\.name), ["read_tide", "log_visit", "read_log"])
        XCTAssertEqual(tools.map(\.readOnly), [true, false, true])
        XCTAssertEqual(tools.first?.description, "Reads the tide at a pier.")
        let schema = try XCTUnwrap(JSONSerialization.jsonObject(with: Data((tools.first?.schema ?? "").utf8)) as? [String: Any])
        XCTAssertEqual(schema["required"] as? [String], ["pier"])
        let tide = try await client.call("read_tide", argumentsJSON: #"{"pier": "North"}"#)
        XCTAssertEqual(tide, MCPCallResult(text: "High tide at North is 14:02.", isError: false))
        let unknown = try await client.call("nothing", argumentsJSON: "{}")
        XCTAssertEqual(unknown, MCPCallResult(text: "No such tool.", isError: true))
        let running = await client.isRunning
        XCTAssertTrue(running)
        await client.stop()
        let stopped = await client.isRunning
        XCTAssertFalse(stopped)
    }

    @MainActor
    func testTheServersAreKeptAndSettingsAddsAndRemovesThem() {
        let storage = MemorySettings()
        AppSettings(defaults: storage).mcpServers = [MCPServerConfig(name: "fixture", command: "python3 fixture.py")]
        XCTAssertEqual(AppSettings(defaults: storage).mcpServers, [MCPServerConfig(name: "fixture", command: "python3 fixture.py")])
        let settings = SettingsModel()
        var saved: [[MCPServerConfig]] = []
        settings.onServersChange = { saved.append($0) }
        settings.addServer(name: " Tide ", command: " uvx tide-server ")
        settings.addServer(name: "Tide", command: "other")
        settings.addServer(name: "", command: "x")
        settings.removeServer(named: "Tide")
        XCTAssertEqual(saved, [[MCPServerConfig(name: "Tide", command: "uvx tide-server")], []])
    }

    /// M41.F10: Local's chats keep to the small window, as the on-device model's do.
    @MainActor
    func testLocalChatsKeepToTheSmallWindow() {
        let storage = MemorySettings()
        let settings = AppSettings(defaults: storage)
        let windows = [AIChoice.onDevice, .local, .claude, .openAI].map { choice -> Bool in
            settings.aiChoice = choice
            return settings.windowsChat
        }
        XCTAssertEqual(windows, [true, true, false, false])
    }

    func testAServerThatCannotStartSaysWhy() async {
        let client = MCPClient(name: "Tide", commandLine: "margin-no-such-command-41")
        do {
            _ = try await client.start()
            XCTFail("a missing command started")
        } catch {
            XCTAssertEqual(error.localizedDescription, "Tide stopped before it answered. Check its command in Settings, AI.")
        }
    }
}
