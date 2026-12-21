import Foundation
import XCTest
@testable import Margin

/// A `search_notes` call the way an agent makes one, over the real socket with the app's own tools,
/// on the seeded corpus. tools/perf-search.sh passes MARGIN_CORPUS and MARGIN_PERF_OUT.
final class AgentPerfTests: XCTestCase {
    @MainActor private final class SilentEditor: EditorChannel {
        func send(_ message: NativeToWeb) async throws -> Any? { nil }
        func reload(remoteImages: Bool) {}
    }

    static let queries = ["groceries", "margin plan", "café", "\"oat milk\"", "release roadmap", "journal weekend", "xyzzy"]

    private func connect(_ path: String) -> Int32 {
        var place = sockaddr_un()
        place.sun_family = sa_family_t(AF_UNIX)
        withUnsafeMutableBytes(of: &place.sun_path) { $0.copyBytes(from: Array(path.utf8)) }
        let server = socket(AF_UNIX, SOCK_STREAM, 0)
        let joined = withUnsafePointer(to: &place) { $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { Darwin.connect(server, $0, socklen_t(MemoryLayout<sockaddr_un>.size)) } }
        XCTAssertEqual(joined, 0)
        return server
    }

    /// Async so it leaves the main actor, where the tools answer. Its reads block.
    private static func ask(_ server: Int32, _ query: String, tool: String = "search_notes") async throws -> Data {
        let arguments = tool == "search_notes" ? ["query": query] : [:]
        var line = try JSONSerialization.data(withJSONObject: ["jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": ["name": tool, "arguments": arguments]])
        line.append(10)
        _ = line.withUnsafeBytes { write(server, $0.baseAddress, $0.count) }
        var reply = Data()
        var buffer = [UInt8](repeating: 0, count: 65536)
        while reply.last != 10 {
            let count = read(server, &buffer, buffer.count)
            guard count > 0 else { break }
            reply.append(contentsOf: buffer[..<count])
        }
        return reply
    }

    @MainActor
    func testSearchNotesOverTheSocket() async throws {
        let env = ProcessInfo.processInfo.environment
        let corpus = try XCTUnwrap(env["MARGIN_CORPUS"], "run make perf-search")
        let output = try XCTUnwrap(env["MARGIN_PERF_OUT"], "run make perf-search")
        let model = AppModel(editor: SilentEditor(), settings: AppSettings(defaults: MemorySettings()))
        let path = NSTemporaryDirectory() + "p\(UUID().uuidString.prefix(8)).sock"
        model.agentSocket = path
        try await model.choose(URL(fileURLWithPath: corpus, isDirectory: true), remember: false)
        model.setAgents(true)
        defer { model.setAgents(false) }
        let server = connect(path)
        defer { close(server) }
        // A note's text waits behind the index, so the first search proves the corpus is in.
        var ready = false
        for _ in 0..<200 where !ready {
            ready = try await Self.ask(server, "groceries").count > 200
            if !ready { try await Task.sleep(for: .milliseconds(100)) }
        }
        XCTAssertTrue(ready, "the corpus never reached the index")

        var samples: [Double] = []
        for _ in 0..<10 {
            for query in Self.queries {
                let start = ContinuousClock.now
                let reply = try await Self.ask(server, query)
                samples.append((ContinuousClock.now - start) / .milliseconds(1))
                XCTAssertTrue(reply.contains(10))
            }
        }
        var listed: [Double] = []
        for _ in 0..<5 {
            let start = ContinuousClock.now
            _ = try await Self.ask(server, "", tool: "list_notes")
            listed.append((ContinuousClock.now - start) / .milliseconds(1))
        }
        let result: [String: Any] = [
            "metric": "Agent search_notes over the socket, 5,000-note corpus",
            "value": PerfStats.percentile(samples, 95) ?? -1,
            "unit": "ms",
            "stat": "p95",
            "detail": ["queries": Self.queries.count, "samples": samples.count, "p50": PerfStats.percentile(samples, 50) ?? -1, "max": samples.max() ?? -1, "listNotesSlowest": listed.max() ?? -1],
        ]
        try JSONSerialization.data(withJSONObject: result, options: [.prettyPrinted, .sortedKeys]).write(to: URL(fileURLWithPath: output).appendingPathComponent("agent-search.json"))
    }
}
