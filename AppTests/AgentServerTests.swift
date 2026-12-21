import XCTest
@testable import Margin

/// Answers each tool with its name and arguments, so a test can read what arrived.
private struct EchoTools: AgentToolbox {
    func call(_ tool: String, _ arguments: [String: String], client: String) async -> AgentResult {
        if tool == "broken" { return .failure("It broke.") }
        return .text("\(client) \(tool) \(arguments.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: ","))")
    }
}

final class AgentRPCTests: XCTestCase {
    private func answer(_ text: String, session: AgentSession = AgentSession()) async throws -> [String: Any]? {
        guard let data = await AgentRPC.answer(Data(text.utf8), session: session, tools: EchoTools()) else { return nil }
        return try XCTUnwrap(JSONSerialization.jsonObject(with: data) as? [String: Any])
    }

    func testTheHandshakeAnswersWithTheClientsVersion_andNamesItsTools() async throws {
        let reply = try await answer(#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","clientInfo":{"name":"claude-code"}}}"#)
        XCTAssertEqual(reply?["id"] as? Int, 1)
        XCTAssertEqual(reply?["jsonrpc"] as? String, "2.0")
        let result = try XCTUnwrap(reply?["result"] as? [String: Any])
        XCTAssertEqual(result["protocolVersion"] as? String, "2025-11-25")
        XCTAssertEqual((result["serverInfo"] as? [String: Any])?["name"] as? String, "margin")
        XCTAssertNotNil((result["capabilities"] as? [String: Any])?["tools"])
    }

    func testAClientNamesItself() async throws {
        let session = AgentSession()
        _ = try await answer(#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-06-18","clientInfo":{"name":"codex"}}}"#, session: session)
        XCTAssertEqual(session.client, "codex")
    }

    func testANotificationGetsNoAnswer() async throws {
        let reply = try await answer(#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#)
        XCTAssertNil(reply)
    }

    func testThePingAnswers() async throws {
        let reply = try await answer(#"{"jsonrpc":"2.0","id":"a","method":"ping"}"#)
        XCTAssertEqual(reply?["id"] as? String, "a")
        XCTAssertNotNil(reply?["result"] as? [String: Any])
    }

    func testTheSixToolsAreListed_andOnlyReadsCarryTheHint() async throws {
        let reply = try await answer(#"{"jsonrpc":"2.0","id":2,"method":"tools/list"}"#)
        let tools = try XCTUnwrap((reply?["result"] as? [String: Any])?["tools"] as? [[String: Any]])
        XCTAssertEqual(tools.map { $0["name"] as? String }, ["search_notes", "list_notes", "read_note", "outline", "propose_edit", "propose_note"])
        XCTAssertEqual(tools.map { ($0["annotations"] as? [String: Any])?["readOnlyHint"] as? Bool }, [true, true, true, true, false, false])
        for tool in tools {
            XCTAssertEqual((tool["inputSchema"] as? [String: Any])?["type"] as? String, "object")
            XCTAssertFalse((tool["description"] as? String ?? "").isEmpty)
        }
    }

    func testACallReachesItsToolWithWhoCalled() async throws {
        let session = AgentSession()
        session.client = "codex"
        let reply = try await answer(#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"read_note","arguments":{"path":"A.md"}}}"#, session: session)
        let content = try XCTUnwrap((reply?["result"] as? [String: Any])?["content"] as? [[String: Any]])
        XCTAssertEqual(content.first?["type"] as? String, "text")
        XCTAssertEqual(content.first?["text"] as? String, "codex read_note path=A.md")
    }

    func testAToolThatFailsIsAnAnswerTheAgentCanRead() async throws {
        let reply = try await answer(#"{"jsonrpc":"2.0","id":4,"method":"tools/call","params":{"name":"broken","arguments":{}}}"#)
        let result = try XCTUnwrap(reply?["result"] as? [String: Any])
        XCTAssertEqual(result["isError"] as? Bool, true)
        XCTAssertEqual((result["content"] as? [[String: Any]])?.first?["text"] as? String, "It broke.")
    }

    func testAnArgumentThatIsNotAStringIsRefused() async throws {
        let reply = try await answer(#"{"jsonrpc":"2.0","id":5,"method":"tools/call","params":{"name":"read_note","arguments":{"path":5}}}"#)
        XCTAssertEqual((reply?["error"] as? [String: Any])?["code"] as? Int, -32602)
    }

    func testACallWithNoToolIsRefused() async throws {
        let reply = try await answer(#"{"jsonrpc":"2.0","id":6,"method":"tools/call","params":{}}"#)
        XCTAssertEqual((reply?["error"] as? [String: Any])?["code"] as? Int, -32602)
    }

    func testAnUnknownMethodSaysSo() async throws {
        let reply = try await answer(#"{"jsonrpc":"2.0","id":7,"method":"server/discover"}"#)
        XCTAssertEqual((reply?["error"] as? [String: Any])?["code"] as? Int, -32601)
    }

    func testAMalformedMessageSaysSo_withNoId() async throws {
        for text in ["not json", "[1,2]", "{"] {
            let reply = try await answer(text)
            XCTAssertEqual((reply?["error"] as? [String: Any])?["code"] as? Int, -32700, text)
            XCTAssertTrue(reply?["id"] is NSNull, text)
        }
    }
}

final class AgentServerTests: XCTestCase {
    private var path: String!
    private var server: AgentServer!

    override func setUp() async throws {
        path = NSTemporaryDirectory() + "a\(UUID().uuidString.prefix(8)).sock"
        server = AgentServer(path: path) { line, session in await AgentRPC.answer(line, session: session, tools: EchoTools()) }
    }

    override func tearDown() async throws {
        server.stop()
        unlink(path)
    }

    /// A client as an agent's helper is: a socket, a line out, a line back.
    private final class Client {
        let fd: Int32

        init?(_ path: String) {
            fd = socket(AF_UNIX, SOCK_STREAM, 0)
            var place = sockaddr_un()
            place.sun_family = sa_family_t(AF_UNIX)
            withUnsafeMutableBytes(of: &place.sun_path) { buffer in
                _ = path.withCString { strncpy(buffer.baseAddress!.assumingMemoryBound(to: CChar.self), $0, buffer.count - 1) }
            }
            let joined = withUnsafePointer(to: &place) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { connect(fd, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
            guard joined == 0 else {
                close(fd)
                return nil
            }
            var on: Int32 = 1
            setsockopt(fd, SOL_SOCKET, SO_NOSIGPIPE, &on, socklen_t(MemoryLayout<Int32>.size))
            var limit = timeval(tv_sec: 5, tv_usec: 0)
            setsockopt(fd, SOL_SOCKET, SO_RCVTIMEO, &limit, socklen_t(MemoryLayout<timeval>.size))
        }

        deinit { close(fd) }

        func send(_ text: String) {
            let bytes = Array(text.utf8) + [10]
            _ = write(fd, bytes, bytes.count)
        }

        func line() -> String? {
            var bytes: [UInt8] = []
            var byte: UInt8 = 0
            while read(fd, &byte, 1) == 1 {
                if byte == 10 { return String(decoding: bytes, as: UTF8.self) }
                bytes.append(byte)
            }
            return nil
        }
    }

    private let list = #"{"jsonrpc":"2.0","id":1,"method":"tools/list"}"#

    func testAClientGetsAnAnswerOverTheSocket() throws {
        try server.start()
        let client = try XCTUnwrap(Client(path))
        client.send(list)
        XCTAssertTrue(client.line()?.contains("search_notes") == true)
    }

    func testTheSocketIsOnlyThisUsers() throws {
        try server.start()
        let mode = try XCTUnwrap(FileManager.default.attributesOfItem(atPath: path)[.posixPermissions] as? NSNumber)
        XCTAssertEqual(mode.intValue & 0o777, 0o600)
    }

    func testBeforeStartThereIsNoSocket() {
        XCTAssertFalse(FileManager.default.fileExists(atPath: path))
        XCTAssertNil(Client(path))
    }

    func testStoppingRemovesTheSocket_andAClientCannotJoin() throws {
        try server.start()
        server.stop()
        XCTAssertFalse(FileManager.default.fileExists(atPath: path))
        XCTAssertNil(Client(path))
    }

    func testStoppingEndsAConnectedClient() throws {
        try server.start()
        let client = try XCTUnwrap(Client(path))
        client.send(list)
        XCTAssertNotNil(client.line())
        server.stop()
        let start = Date()
        XCTAssertNil(client.line())
        XCTAssertLessThan(Date().timeIntervalSince(start), 2, "the connection ended at once, rather than the read timing out")
    }

    func testAMalformedLineGetsAnErrorAndTheConnectionStays() throws {
        try server.start()
        let client = try XCTUnwrap(Client(path))
        client.send("not json")
        XCTAssertTrue(client.line()?.contains("-32700") == true)
        client.send(list)
        XCTAssertTrue(client.line()?.contains("search_notes") == true)
    }

    func testTwoClientsAtOnceEachGetTheirOwnAnswer() throws {
        try server.start()
        let first = try XCTUnwrap(Client(path))
        let second = try XCTUnwrap(Client(path))
        first.send(#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"1","clientInfo":{"name":"one"}}}"#)
        second.send(#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"1","clientInfo":{"name":"two"}}}"#)
        _ = (first.line(), second.line())
        first.send(#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"read_note","arguments":{}}}"#)
        second.send(#"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"read_note","arguments":{}}}"#)
        XCTAssertTrue(first.line()?.contains("one read_note") == true)
        XCTAssertTrue(second.line()?.contains("two read_note") == true)
    }

    func testTwoMessagesInOneWriteBothGetAnswers() throws {
        try server.start()
        let client = try XCTUnwrap(Client(path))
        client.send("\(list)\n\(list)")
        XCTAssertNotNil(client.line())
        XCTAssertNotNil(client.line())
    }

    func testAMessageInTwoWritesGetsOneAnswer() throws {
        try server.start()
        let client = try XCTUnwrap(Client(path))
        let half = list.index(list.startIndex, offsetBy: 10)
        let first = Array(list[..<half].utf8)
        _ = write(client.fd, first, first.count)
        Thread.sleep(forTimeInterval: 0.05)
        client.send(String(list[half...]))
        XCTAssertTrue(client.line()?.contains("search_notes") == true)
    }

    /// A write to a socket whose other end has gone raises SIGPIPE, which would end Margin.
    func testAClientThatLeavesBeforeItsAnswerEndsNothing() throws {
        try server.start()
        for _ in 0..<20 {
            let client = try XCTUnwrap(Client(path))
            client.send(list)
        }
        Thread.sleep(forTimeInterval: 0.2)
        let still = try XCTUnwrap(Client(path))
        still.send(list)
        XCTAssertNotNil(still.line())
    }

    /// A full backlog refuses a Unix socket connection at once, so a burst must fit even with the accept thread starved.
    func testABurstOfClientsAllJoin() throws {
        try server.start()
        let clients = (0..<100).map { _ in Client(path) }
        XCTAssertEqual(clients.filter { $0 == nil }.count, 0)
    }

    /// M29.F3: a server stopped while its thread is between two clients must not take the next
    /// server's. It did when `stop` closed the listening socket from another thread: the next
    /// server's socket got the same number, and the old thread went on to accept from it and to
    /// close what it took, since its own server had stopped.
    func testAServerStoppedBetweenTwoClientsNeverTakesTheNextServersClients() throws {
        let between = DispatchSemaphore(value: 0)
        let goOn = DispatchSemaphore(value: 0)
        server.afterAccept = {
            between.signal()
            goOn.wait()
        }
        try server.start()
        let first = try XCTUnwrap(Client(path))
        XCTAssertEqual(between.wait(timeout: .now() + 5), .success, "the accepting thread took the first client and waits")
        server.stop()
        let nextPath = NSTemporaryDirectory() + "n\(UUID().uuidString.prefix(8)).sock"
        let next = AgentServer(path: nextPath) { line, session in await AgentRPC.answer(line, session: session, tools: EchoTools()) }
        try next.start()
        defer {
            next.stop()
            unlink(nextPath)
        }
        goOn.signal()
        var unanswered: [Int] = []
        for turn in 0..<40 {
            let client = try XCTUnwrap(Client(nextPath))
            client.send(list)
            if client.line()?.contains("search_notes") != true { unanswered.append(turn) }
        }
        XCTAssertEqual(unanswered, [], "every client of the next server gets its answer")
        XCTAssertNotNil(first)
    }

    /// How many descriptors this process holds open.
    private func openDescriptors() -> Int {
        (0..<Int32(getdtablesize())).filter { fcntl($0, F_GETFD) != -1 }.count
    }

    /// The accepting thread closes the listening socket and its end of the pipe once it is told
    /// to stop, a moment after `stop` returns.
    func testAStoppedServerGivesBackItsDescriptors() throws {
        let before = openDescriptors()
        for _ in 0..<50 {
            let each = AgentServer(path: path) { _, _ in nil }
            try each.start()
            XCTAssertNotNil(Client(path))
            each.stop()
        }
        let deadline = Date(timeIntervalSinceNow: 5)
        while openDescriptors() > before, Date() < deadline { usleep(10_000) }
        XCTAssertLessThanOrEqual(openDescriptors(), before, "50 servers came and went")
    }

    func testAnOldSocketFileIsReplaced() throws {
        FileManager.default.createFile(atPath: path, contents: Data())
        try server.start()
        XCTAssertNotNil(Client(path))
    }

    func testAPathPastTheLimitRefusesWithItsReason() {
        let long = AgentServer(path: "/" + String(repeating: "a", count: 200)) { _, _ in nil }
        XCTAssertThrowsError(try long.start()) { XCTAssertEqual($0 as? AgentServer.Failure, .pathTooLong) }
    }

    func testAMessagePastTheSizeLimitEndsThatConnectionOnly() throws {
        try server.start()
        let big = try XCTUnwrap(Client(path))
        let chunk = [UInt8](repeating: 97, count: 1_048_576)
        var refused = false
        for _ in 0..<20 where write(big.fd, chunk, chunk.count) < 0 {
            refused = true
            break
        }
        XCTAssertTrue(refused, "the server closed the connection part way through")
        XCTAssertNil(big.line())
        let other = try XCTUnwrap(Client(path))
        other.send(list)
        XCTAssertNotNil(other.line())
    }
}

@MainActor
final class AgentSwitchTests: XCTestCase {
    private var path: String!
    private var settings: AppSettings!
    private var model: AppModel!

    override func setUp() async throws {
        path = NSTemporaryDirectory() + "s\(UUID().uuidString.prefix(8)).sock"
        settings = AppSettings(defaults: MemorySettings())
        model = AppModel(editor: FakeEditor(), settings: settings)
        model.agentSocket = path
    }

    override func tearDown() async throws {
        model.setAgents(false)
        unlink(path)
    }

    func testAgentsAreOffByDefault() {
        XCTAssertFalse(settings.agentsEnabled)
        XCTAssertFalse(FileManager.default.fileExists(atPath: path))
    }

    func testTheSocketExistsOnlyWhileAgentsIsOn() {
        model.setAgents(true)
        XCTAssertTrue(settings.agentsEnabled)
        XCTAssertTrue(FileManager.default.fileExists(atPath: path))
        model.setAgents(false)
        XCTAssertFalse(settings.agentsEnabled)
        XCTAssertFalse(FileManager.default.fileExists(atPath: path))
    }

    func testQuittingClosesTheSocketAndKeepsTheSetting() {
        model.setAgents(true)
        model.closeAgents()
        XCTAssertFalse(FileManager.default.fileExists(atPath: path))
        XCTAssertTrue(settings.agentsEnabled)
    }

    private func lsof(_ arguments: [String]) throws -> String {
        let process = Process()
        process.executableURL = URL(fileURLWithPath: "/usr/sbin/lsof")
        process.arguments = ["-nP", "-a", "-p", String(getpid())] + arguments
        let output = Pipe()
        process.standardOutput = output
        process.standardError = FileHandle.nullDevice
        try process.run()
        let text = String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self)
        process.waitUntilExit()
        return text
    }

    /// SPEC "Agents": Margin opens no TCP port. Finding the Unix socket first shows lsof can see this process.
    func testMarginHoldsNoTCPListenerWhileAgentsIsOn() throws {
        model.setAgents(true)
        XCTAssertTrue(try lsof(["-U"]).contains(path), "lsof sees the agent socket")
        XCTAssertEqual(try lsof(["-iTCP", "-sTCP:LISTEN"]), "")
    }

    func testTurningItOnTwiceLeavesOneWorkingSocket() {
        model.setAgents(true)
        model.setAgents(true)
        XCTAssertTrue(FileManager.default.fileExists(atPath: path))
    }
}

/// The real helper in the app bundle, so its signature, path and pipes are all under test.
final class AgentHelperTests: XCTestCase {
    private var path: String!
    private var server: AgentServer!
    private var helper: URL { Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/margin") }

    override func setUp() async throws {
        path = NSTemporaryDirectory() + "h\(UUID().uuidString.prefix(8)).sock"
        server = AgentServer(path: path) { line, session in await AgentRPC.answer(line, session: session, tools: HelperTools()) }
    }

    override func tearDown() async throws {
        server.stop()
        unlink(path)
    }

    private struct HelperTools: AgentToolbox {
        func call(_ tool: String, _ arguments: [String: String], client: String) async -> AgentResult { .text("\(client) ran \(tool)") }
    }

    private func run(_ arguments: [String], input: String) throws -> (output: String, error: String, status: Int32) {
        let process = Process()
        process.executableURL = helper
        process.arguments = arguments
        process.environment = ["MARGIN_AGENT_SOCKET": path, "MARGIN_AGENT_NO_LAUNCH": "1"]
        let (feed, output, error) = (Pipe(), Pipe(), Pipe())
        process.standardInput = feed
        process.standardOutput = output
        process.standardError = error
        try process.run()
        feed.fileHandleForWriting.write(Data(input.utf8))
        Thread.sleep(forTimeInterval: 0.5)
        try feed.fileHandleForWriting.close()
        process.waitUntilExit()
        return (String(decoding: output.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self), String(decoding: error.fileHandleForReading.readDataToEndOfFile(), as: UTF8.self), process.terminationStatus)
    }

    func testTheHelperSitsWhereTheSpecSays() {
        XCTAssertTrue(FileManager.default.isExecutableFile(atPath: helper.path))
    }

    func testAnAgentGetsAnswersThroughTheHelper() throws {
        try server.start()
        let input = #"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2025-11-25","clientInfo":{"name":"claude-code"}}}"# + "\n" + #"{"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"read_note","arguments":{}}}"# + "\n"
        let result = try run(["mcp"], input: input)
        XCTAssertEqual(result.status, 0)
        let lines = result.output.split(separator: "\n")
        XCTAssertEqual(lines.count, 2)
        XCTAssertTrue(lines[0].contains("2025-11-25"))
        XCTAssertTrue(lines[1].contains("claude-code ran read_note"))
    }

    func testWithAgentsOffTheHelperSaysWhatToDo() throws {
        let result = try run(["mcp"], input: "")
        XCTAssertEqual(result.status, 1)
        XCTAssertEqual(result.error, "margin: Margin is not listening. Turn on Agents in Margin's Settings.\n")
    }

    func testAnUnknownCommandSaysHowToUseIt() throws {
        let result = try run(["fly"], input: "")
        XCTAssertEqual(result.status, 1)
        XCTAssertTrue(result.error.hasPrefix("margin: usage:"), result.error)
    }
}


/// The helper as a plain command, for an agent without MCP, against a server that answers like Margin.
final class AgentCommandLineTests: XCTestCase {
    private var path: String!
    private var server: AgentServer!
    private var helper: URL { Bundle.main.bundleURL.appendingPathComponent("Contents/Helpers/margin") }

    private struct FakeMargin: AgentToolbox {
        func call(_ tool: String, _ arguments: [String: String], client: String) async -> AgentResult {
            let got = arguments.sorted { $0.key < $1.key }.map { "\($0.key)=\($0.value)" }.joined(separator: ";")
            switch tool {
            case "read_note":
                switch arguments["path"] {
                case "Gone.md": return .failure("No note at Gone.md.")
                case "Long.md": return .text(String(repeating: "x", count: 1_000_000))
                default: return .text("Note text\n")
                }
            case "propose_edit": return arguments["find"] == "old" ? .stale("stale: find matches 0 times, and it must match once. Read the note again.") : .text("\(client) \(got)")
            default: return .text(#"{"notes":[{"path":"\#(client) \#(tool) \#(got)"}]}"#)
            }
        }
    }

    override func setUp() async throws {
        path = NSTemporaryDirectory() + "c\(UUID().uuidString.prefix(8)).sock"
        server = AgentServer(path: path) { line, session in await AgentRPC.answer(line, session: session, tools: FakeMargin()) }
    }

    override func tearDown() async throws {
        server.stop()
        unlink(path)
    }

    private func run(_ arguments: [String], input: String = "") throws -> (output: String, error: String, status: Int32) {
        let process = Process()
        process.executableURL = helper
        process.arguments = arguments
        process.environment = ["MARGIN_AGENT_SOCKET": path, "MARGIN_AGENT_NO_LAUNCH": "1"]
        let (feed, output, error) = (Pipe(), Pipe(), Pipe())
        process.standardInput = feed
        process.standardOutput = output
        process.standardError = error
        try process.run()
        feed.fileHandleForWriting.write(Data(input.utf8))
        try feed.fileHandleForWriting.close()
        let printed = output.fileHandleForReading.readDataToEndOfFile()
        let reason = error.fileHandleForReading.readDataToEndOfFile()
        process.waitUntilExit()
        return (String(decoding: printed, as: UTF8.self), String(decoding: reason, as: UTF8.self), process.terminationStatus)
    }

    func testSearchPrintsTheToolsJSON() throws {
        try server.start()
        let result = try run(["search", "pricing", "tiers"])
        XCTAssertEqual(result.status, 0)
        XCTAssertEqual(result.output, #"{"notes":[{"path":"margin-cli search_notes query=pricing tiers"}]}"# + "\n")
    }

    func testListTakesAFolder() throws {
        try server.start()
        XCTAssertEqual(try run(["list"]).output, #"{"notes":[{"path":"margin-cli list_notes "}]}"# + "\n")
        XCTAssertEqual(try run(["list", "Work"]).output, #"{"notes":[{"path":"margin-cli list_notes folder=Work"}]}"# + "\n")
    }

    func testReadPrintsTheNoteAsJSON() throws {
        try server.start()
        let result = try run(["read", "Plan.md"])
        XCTAssertEqual(result.status, 0)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(result.output.utf8)) as? [String: String])
        XCTAssertEqual(json, ["path": "Plan.md", "text": "Note text\n"])
    }

    func testAFailureExitsNonZeroWithItsReason() throws {
        try server.start()
        let result = try run(["read", "Gone.md"])
        XCTAssertEqual(result.status, 1)
        XCTAssertEqual(result.output, "")
        XCTAssertEqual(result.error, "margin: No note at Gone.md.\n")
    }

    func testProposeSendsAnEdit() throws {
        try server.start()
        let result = try run(["propose", "Plan.md", "--find", "May", "--replace", "June", "--why", "Moved"])
        XCTAssertEqual(result.status, 0)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(result.output.utf8)) as? [String: String])
        XCTAssertEqual(json, ["result": "margin-cli find=May;path=Plan.md;replace=June;why=Moved"])
    }

    func testAStaleEditSaysSo() throws {
        try server.start()
        let result = try run(["propose", "Plan.md", "--find", "old", "--replace", "new", "--why", "w"])
        XCTAssertEqual(result.status, 1)
        XCTAssertTrue(result.error.hasPrefix("margin: stale:"))
    }

    func testProposeANoteReadsItsTextFromStdin() throws {
        try server.start()
        let result = try run(["propose", "--new", "--title", "Idea", "--why", "Keeps it", "--folder", "Work"], input: "A thought.\n")
        XCTAssertEqual(result.status, 0)
        XCTAssertTrue(result.output.contains("margin-cli propose_note folder=Work;text=A thought.\\n;title=Idea;why=Keeps it"), result.output)
    }

    func testOutlinePrintsTheToolsJSON() throws {
        try server.start()
        XCTAssertEqual(try run(["outline", "Plan.md"]).output, #"{"notes":[{"path":"margin-cli outline path=Plan.md"}]}"# + "\n")
    }

    func testAnAnswerLongerThanOneReadArrivesWhole() throws {
        try server.start()
        let result = try run(["read", "Long.md"])
        XCTAssertEqual(result.status, 0)
        let json = try XCTUnwrap(JSONSerialization.jsonObject(with: Data(result.output.utf8)) as? [String: String])
        XCTAssertEqual(json["text"]?.count, 1_000_000)
    }

    func testAnEmptyReplacementDeletesTheText() throws {
        try server.start()
        let result = try run(["propose", "Plan.md", "--find", "May", "--replace", "", "--why", "Cut"])
        XCTAssertEqual(result.status, 0, result.error)
        XCTAssertTrue(result.output.contains("find=May;path=Plan.md;replace=;why=Cut"), result.output)
    }

    func testANoteOverTheLineLimitFailsWithAReason() throws {
        try server.start()
        let result = try run(["propose", "--new", "--title", "Big", "--why", "w"], input: String(repeating: "x", count: 9_000_000))
        XCTAssertEqual(result.status, 1)
        XCTAssertEqual(result.error, "margin: Margin closed the connection before it answered. A message can hold 8 MB.\n")
    }

    func testAProtocolErrorExitsNonZeroWithItsReason() throws {
        server = AgentServer(path: path) { _, _ in Data(#"{"jsonrpc":"2.0","id":1,"error":{"code":-32601,"message":"No such method."}}"#.utf8) }
        try server.start()
        let result = try run(["list"])
        XCTAssertEqual(result.status, 1)
        XCTAssertEqual(result.error, "margin: No such method.\n")
    }

    func testAMissingArgumentSaysHow() throws {
        for arguments in [[], ["search"], ["read"], ["read", "a", "b"], ["outline"], ["list", "a", "b"], ["propose"], ["propose", "Plan.md", "--find", "a"], ["propose", "Plan.md", "--find", "a", "--replace", "b", "--why", "c", "--extra", "d"], ["propose", "--new", "--title", "t"], ["nonsense"]] {
            let result = try run(arguments)
            XCTAssertEqual(result.status, 1, "\(arguments)")
            XCTAssertTrue(result.error.hasPrefix("margin: usage:"), result.error)
        }
    }

    func testWithAgentsOffACommandSaysSo() throws {
        let result = try run(["list"])
        XCTAssertEqual(result.status, 1)
        XCTAssertEqual(result.error, "margin: Margin is not listening. Turn on Agents in Margin's Settings.\n")
    }
}
