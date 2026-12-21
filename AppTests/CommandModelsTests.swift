import XCTest
@testable import Margin

/// M41.19: a command names its own model, in a saved command's front matter or `.margin/ai.json`'s
/// `models`, and the run, the log and the page's estimate use it while the chosen provider offers it.
@MainActor
final class CommandModelsTests: XCTestCase {
    private var root: URL!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("CommandModelsTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin/commands"), withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    func testASavedCommandNamesItsModelInFrontMatter() {
        let named = AISavedCommand.parse(file: "Tighten.md", text: "---\nmodel: \"gpt-6.2-sol\"\n---\n# Tighten\n\nMake it tighter.\n")
        XCTAssertEqual(named, AISavedCommand(file: "Tighten.md", title: "Tighten", prompt: "Make it tighter.", model: "gpt-6.2-sol"))
        XCTAssertNil(AISavedCommand.parse(file: "Plain.md", text: "# Plain\n\nSay it plainly.\n").model)
        XCTAssertEqual(AISavedCommand.parse(file: "Other.md", text: "---\nnote: x\n---\n# Other\n\nDo it.\n"), AISavedCommand(file: "Other.md", title: "Other", prompt: "Do it."))
    }

    func testTheFolderNamesBuiltInCommandsModels() throws {
        try write(".margin/ai.json", #"{"exclude": ["Private"], "models": {"ai.summarize": "gpt-6-luna", "ai.across": "claude-haiku-5-5"}}"#)
        let workspace = AIWorkspace.read(root: root)
        XCTAssertEqual(workspace.models, ["ai.summarize": "gpt-6-luna", "ai.across": "claude-haiku-5-5"])
        XCTAssertEqual(workspace.excluded, ["Private"])
        XCTAssertNil(workspace.problem)
        try write(".margin/ai.json", #"{"models": ["gpt-6-luna"]}"#)
        XCTAssertEqual(AIWorkspace.read(root: root).problem, ".margin/ai.json needs models to name a model for each command, such as {\"ai.summarize\": \"gpt-6-luna\"}.")
    }

    /// A name the chosen provider does not offer runs as its default, and the on-device model takes none.
    func testANamedModelCountsOnlyWhereTheProviderOffersIt() {
        let workspace = AIWorkspace(models: ["ai.summarize": "gpt-6-luna", "ai.shorten": "claude-haiku-5-5"])
        let saved = AISavedCommand(file: "Tighten.md", title: "Tighten", prompt: "p", model: "claude-sonnet-5-5")
        XCTAssertEqual(CommandModels.named("ai.summarize", saved: nil, workspace: workspace, choice: .openAI), "gpt-6-luna")
        XCTAssertNil(CommandModels.named("ai.summarize", saved: nil, workspace: workspace, choice: .claude))
        XCTAssertEqual(CommandModels.named("ai.shorten", saved: nil, workspace: workspace, choice: .claude), "claude-haiku-5-5")
        XCTAssertNil(CommandModels.named("ai.shorten", saved: nil, workspace: workspace, choice: .onDevice))
        XCTAssertNil(CommandModels.named("ai.rewrite", saved: nil, workspace: workspace, choice: .openAI))
        XCTAssertEqual(CommandModels.named("ai.saved.Tighten.md", saved: saved, workspace: workspace, choice: .claude), "claude-sonnet-5-5")
        XCTAssertEqual(CommandModels.named("ai.summarize", saved: nil, workspace: workspace, choice: .local), "gpt-6-luna")
    }

    /// The page's table: each command whose model the chosen provider offers, with that model's dated rates.
    func testThePageGetsEachCommandsModelAndPrice() {
        let workspace = AIWorkspace(models: ["ai.summarize": "gpt-6-luna", "ai.shorten": "claude-haiku-5-5"])
        let saved = [AISavedCommand(file: "Tighten.md", title: "Tighten", prompt: "p", model: "gpt-6.2-sol")]
        XCTAssertEqual(CommandModels.table(saved: saved, workspace: workspace, choice: .openAI), [
            CommandModel(command: "ai.saved.Tighten.md", model: "gpt-6.2-sol", rates: AIRates(input: 2, output: 10, cacheRead: 0.1)),
            CommandModel(command: "ai.summarize", model: "gpt-6-luna", rates: AIRates(input: 0.1, output: 0.5, cacheRead: 0.01)),
        ])
        XCTAssertEqual(CommandModels.table(saved: saved, workspace: workspace, choice: .claude), [
            CommandModel(command: "ai.shorten", model: "claude-haiku-5-5", rates: AIPrices.rates(for: .haiku)),
        ])
        XCTAssertEqual(CommandModels.table(saved: saved, workspace: workspace, choice: .local), [])
    }

    /// The run sends the named model, and the log names it with its own cost.
    func testTheRunAndTheLogUseTheNamedModel() async throws {
        let file = root.appendingPathComponent("ai-log.jsonl")
        let seen = Seen()
        let provider = RecordingProvider(seen: seen, events: [.text("x"), .finished(.done, AIUsage(input: 1_000_000, output: 1_000_000, cacheRead: 0))])
        let ai = AIRunner(
            provider: { provider }, send: { _ in }, describe: { ("openAI", nil) },
            hosted: { (model: "gpt-6.2-astra", rates: AIRates(input: 8, output: 40, cacheRead: 0.4)) },
            named: { $0.command == "ai.summarize" ? "gpt-6-luna" : nil },
            priced: { CommandModels.rates(for: $0, choice: .openAI) },
            log: AILog(file: file)
        )
        await ai.run(AIRun(run: 1, command: "ai.summarize", scope: .selection, text: "teh"))
        await ai.run(AIRun(run: 2, command: "ai.shorten", scope: .selection, text: "teh"))
        XCTAssertEqual(seen.models, ["gpt-6-luna", nil])
        let entries = try String(contentsOf: file, encoding: .utf8).split(separator: "\n").map { try JSONDecoder().decode(AILogEntry.self, from: Data($0.utf8)) }
        XCTAssertEqual(entries.map(\.model), ["gpt-6-luna", "gpt-6.2-astra"])
        XCTAssertEqual(entries.map(\.cost), [0.6, 48])
    }

    /// Each provider runs the request's model in place of its own.
    func testTheProvidersRunTheRequestsModel() throws {
        var request = AIRequest(instructions: "i", context: [], task: "t", text: "x")
        request.model = "gpt-6-luna"
        let body = ChatCompletionsProvider.requestBody(for: request, model: "gpt-6.2-astra")
        XCTAssertEqual(body["model"] as? String, "gpt-6-luna")
        request.model = "claude-haiku-5-5"
        let claude = try XCTUnwrap(JSONSerialization.jsonObject(with: ClaudeProvider.urlRequest(for: request, key: "k", model: .opus).httpBody ?? Data()) as? [String: Any])
        XCTAssertEqual(claude["model"] as? String, "claude-haiku-5-5")
    }
}

private final class Seen: @unchecked Sendable {
    var models: [String?] = []
}

private struct RecordingProvider: AIProvider {
    let seen: Seen
    let events: [AIEvent]

    func availability() async -> AIUnavailable? { nil }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        seen.models.append(request.model)
        let events = events
        return AsyncThrowingStream { continuation in
            for event in events { continuation.yield(event) }
            continuation.finish()
        }
    }
}
