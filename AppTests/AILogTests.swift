import XCTest
@testable import Margin

@MainActor
final class AILogTests: XCTestCase {
    private var folder: URL!
    private var file: URL!
    private let planted = "PLANTED-NOTE-TEXT-do-not-log"
    private let moment = Date(timeIntervalSince1970: 1_800_000_000)

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("AILogTests-\(UUID().uuidString)")
        file = folder.appendingPathComponent("Margin/ai-log.jsonl")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
    }

    private func lines() throws -> [String] {
        try String(contentsOf: file, encoding: .utf8).split(separator: "\n").map(String.init)
    }

    private func runner(_ provider: any AIProvider, name: String = "claude", model: ClaudeModel? = .opus) -> AIRunner {
        let log = AILog(file: file)
        let moment = moment
        return AIRunner(provider: { provider }, send: { _ in }, describe: { (name, model) }, log: log, now: { moment })
    }

    private func run(_ scope: AIScopeKind = .section) -> AIRun {
        AIRun(run: 7, command: "ai.rewrite", scope: scope, text: planted)
    }

    /// M25-P2-4: D25 says a planted key reaches neither the log nor any bridge message.
    func testAPlantedKeyReachesNoBridgeMessageAndNoLogLine() async throws {
        let key = "sk-ant-planted-key-0123456789"
        let configuration = URLSessionConfiguration.ephemeral
        configuration.protocolClasses = [StubResponse.self]
        let provider = ClaudeProvider(keys: MemoryKeyStore(key), session: URLSession(configuration: configuration))
        var sent: [NativeToWeb] = []
        let replies: [StubResponse.Reply] = [
            .init(body: """
            event: content_block_delta
            data: {"type":"content_block_delta","index":0,"delta":{"type":"text_delta","text":"The note"}}

            event: message_delta
            data: {"type":"message_delta","delta":{"stop_reason":"end_turn"},"usage":{"output_tokens":7}}

            event: message_stop
            data: {"type":"message_stop"}


            """),
            .init(status: 400, body: #"{"type":"error","error":{"type":"invalid_request_error","message":"bad key \#(key)"}}"#),
        ]
        for reply in replies {
            StubResponse.reply = reply
            let ai = AIRunner(provider: { provider }, send: { sent.append($0) }, describe: { ("claude", .opus) }, log: AILog(file: file), now: { Date() })
            await ai.run(run())
        }
        sent.append(.setAI(.state(choice: .claude, model: .opus)))
        XCTAssertGreaterThan(sent.count, 3)
        let messages = try sent.map { try XCTUnwrap(String(data: JSONEncoder().encode($0), encoding: .utf8)) }.joined()
        XCTAssertTrue(messages.contains("The note"), "the messages were read")
        XCTAssertFalse(messages.contains(key))
        XCTAssertFalse(try String(contentsOf: file, encoding: .utf8).contains(key))
    }

    func testAPricesTableHasItsDateAndEachModel() {
        XCTAssertEqual(AIPrices.date, "2026-10-06")
        XCTAssertEqual(AIPrices.rates(for: .opus), AIRates(input: 4, output: 20, cacheRead: 0.2))
        XCTAssertEqual(AIPrices.rates(for: .sonnet), AIRates(input: 2, output: 10, cacheRead: 0.2))
        XCTAssertEqual(AIPrices.rates(for: .haiku), AIRates(input: 0.1, output: 0.5, cacheRead: 0.1))
    }

    func testHaikuCostsMoreOnALongPrompt() {
        XCTAssertEqual(AIPrices.rates(for: .haiku, promptTokens: 100_000), AIRates(input: 0.1, output: 0.5, cacheRead: 0.1))
        XCTAssertEqual(AIPrices.rates(for: .haiku, promptTokens: 100_001), AIRates(input: 0.5, output: 2.5, cacheRead: 0.5))
        XCTAssertEqual(AIPrices.rates(for: .opus, promptTokens: 500_000), AIRates(input: 4, output: 20, cacheRead: 0.2))
    }

    func testCostAddsEachKindOfToken() {
        XCTAssertEqual(AIPrices.cost(AIUsage(input: 1_000_000, output: 0, cacheRead: 0), model: .opus), 4, accuracy: 0.0001)
        XCTAssertEqual(AIPrices.cost(AIUsage(input: 0, output: 1_000_000, cacheRead: 0), model: .opus), 20, accuracy: 0.0001)
        XCTAssertEqual(AIPrices.cost(AIUsage(input: 0, output: 0, cacheRead: 1_000_000), model: .opus), 0.2, accuracy: 0.0001)
        XCTAssertEqual(AIPrices.cost(AIUsage(input: 1200, output: 300, cacheRead: 100), model: .opus), 0.01082, accuracy: 0.000001)
        XCTAssertEqual(AIPrices.cost(AIUsage(input: 0, output: 0, cacheRead: 0, cacheWrite: 1_000_000), model: .opus), 5, accuracy: 0.0001)
    }

    /// Haiku's higher rate starts at 100K prompt tokens, and a cache write is prompt tokens too.
    func testACacheWriteCountsTowardHaikusLimit() {
        XCTAssertEqual(AIPrices.cost(AIUsage(input: 1, output: 0, cacheRead: 0, cacheWrite: 100_000), model: .haiku), (0.5 + 100_000 * 0.625) / 1_000_000, accuracy: 0.0000001)
    }

    func testAClaudeRunWritesItsLiteralFields() async throws {
        await runner(FakeProvider(unavailable: nil, events: [.text("reply"), .finished(.done, AIUsage(input: 1200, output: 300, cacheRead: 100))])).run(run())
        XCTAssertEqual(try lines(), [
            #"{"cacheRead":100,"cacheWrite":0,"cost":0.01082,"finish":"done","input":1200,"model":"claude-opus-5-5","output":300,"provider":"claude","scope":"section","time":"2027-01-15T08:00:00Z"}"#,
        ])
    }

    func testACacheWriteReachesTheLogAndItsCost() async throws {
        await runner(FakeProvider(unavailable: nil, events: [.finished(.done, AIUsage(input: 0, output: 0, cacheRead: 0, cacheWrite: 1000))])).run(run())
        XCTAssertEqual(try lines(), [
            #"{"cacheRead":0,"cacheWrite":1000,"cost":0.005,"finish":"done","input":0,"model":"claude-opus-5-5","output":0,"provider":"claude","scope":"section","time":"2027-01-15T08:00:00Z"}"#,
        ])
    }

    func testAnOnDeviceRunHasNoModelAndNoCost() async throws {
        await runner(FakeProvider(unavailable: nil, events: [.finished(.done, AIUsage(input: 75, output: 27, cacheRead: 0))]), name: "onDevice", model: nil).run(run(.selection))
        XCTAssertEqual(try lines(), [#"{"cacheRead":0,"cacheWrite":0,"finish":"done","input":75,"output":27,"provider":"onDevice","scope":"selection","time":"2027-01-15T08:00:00Z"}"#])
    }

    func testNoNoteTextReachesTheLogOrAReason() async throws {
        await runner(FakeProvider(unavailable: nil, events: [.text(planted), .finished(.failed("broke"), nil)])).run(run())
        let text = try String(contentsOf: file, encoding: .utf8)
        XCTAssertFalse(text.contains(planted))
        XCTAssertFalse(text.contains("broke"), "a provider's reason could quote the note")
        XCTAssertTrue(text.contains(#""finish":"failed""#))
    }

    func testEachRunIsOneLine() async throws {
        let ai = runner(FakeProvider(unavailable: nil, events: [.finished(.done, nil)]))
        await ai.run(run())
        await ai.run(run())
        XCTAssertEqual(try lines().count, 2)
    }

    func testARunThatNeverStartedIsNotLogged() async {
        await runner(FakeProvider(unavailable: .noKey, events: [])).run(run())
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
    }

    func testACancelledRunIsLogged() async throws {
        await runner(FakeProvider(unavailable: nil, events: [.finished(.cancelled, nil)])).run(run())
        XCTAssertTrue(try lines()[0].contains(#""finish":"cancelled""#))
    }

    func testThePageGetsTheModelAndItsRates() {
        XCTAssertEqual(SetAI.state(choice: .off, model: .opus), SetAI(enabled: false))
        XCTAssertEqual(SetAI.state(choice: .onDevice, model: .opus), SetAI(enabled: true))
        XCTAssertEqual(SetAI.state(choice: .claude, model: .sonnet), SetAI(enabled: true, claude: AIClaudeState(model: "claude-sonnet-5-5", rates: AIRates(input: 2, output: 10, cacheRead: 0.2), pricesDate: "2026-10-06", promptBytes: 667)))
    }

    func testShowAILogAsksNative() {
        let window = SettingsModel()
        var told = 0
        window.onShowAILog = { told += 1 }
        window.showAILog()
        XCTAssertEqual(told, 1)
    }
}
