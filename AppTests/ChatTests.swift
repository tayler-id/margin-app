import XCTest
@testable import Margin

/// M41.3: a chat's earlier turns go with each request, newest last.
final class ChatRequestTests: XCTestCase {
    private let history = [
        ChatTurn(role: .user, text: "How wide is the harbour?"),
        ChatTurn(role: .assistant, text: "Forty metres, wall to post."),
    ]

    private var request: AIRequest {
        var built = AIRequest(instructions: Chat.instructions, context: [AIContextNote(title: "Pier.md", text: "Forty metres from the wall to the last post.")], task: "And how deep?", text: "", format: nil)
        built.history = history
        return built
    }

    func testClaudeGetsTheEarlierTurnsAsMessagesBeforeTheNewOne() throws {
        let body = ClaudeProvider.requestBody(for: request, model: .opus)
        let messages = try XCTUnwrap(body["messages"] as? [[String: Any]])
        XCTAssertEqual(messages.map { $0["role"] as? String }, ["user", "assistant", "user"])
        XCTAssertEqual(messages[0]["content"] as? String, "How wide is the harbour?")
        XCTAssertEqual(messages[1]["content"] as? String, "Forty metres, wall to post.")
        let last = try XCTUnwrap(messages[2]["content"] as? [[String: Any]])
        XCTAssertEqual(last.map { $0["text"] as? String }, ["Pier.md:\nForty metres from the wall to the last post.", "And how deep?"])
    }

    func testAChatCompletionsHostGetsTheEarlierTurnsBetweenTheSystemMessageAndTheNewOne() throws {
        let body = ChatCompletionsProvider.requestBody(for: request, model: "gpt-5.2")
        let messages = try XCTUnwrap(body["messages"] as? [[String: String]])
        XCTAssertEqual(messages, [
            ["role": "system", "content": Chat.instructions],
            ["role": "user", "content": "How wide is the harbour?"],
            ["role": "assistant", "content": "Forty metres, wall to post."],
            ["role": "user", "content": "Pier.md:\nForty metres from the wall to the last post.\n\nAnd how deep?"],
        ])
    }

    func testTheOnDeviceModelReadsTheEarlierTurnsAboveTheNote() {
        XCTAssertEqual(OnDeviceProvider.prompt(for: request), "Earlier in this chat:\nYou: How wide is the harbour?\nMargin: Forty metres, wall to post.\n\nPier.md:\nForty metres from the wall to the last post.\n\nAnd how deep?")
    }

    func testARequestWithNoHistoryIsUnchanged() {
        let plain = AIRequest(instructions: "Rewrite.", context: [], task: "Make it shorter.", text: "Words.", format: nil)
        XCTAssertEqual(OnDeviceProvider.prompt(for: plain), "Make it shorter.\n\nWords.")
    }
}

final class ChatWindowTests: XCTestCase {
    private func turn(_ index: Int, words: Int) -> ChatTurn {
        ChatTurn(role: index.isMultiple(of: 2) ? .user : .assistant, text: String(repeating: "word ", count: words))
    }

    /// Four bytes a token, so a turn of 20 words, 100 bytes, is 25 tokens. Three fit in 80, and
    /// the oldest of those is a reply, which goes with its question.
    func testTheNewestTurnsThatFitGo_andTheRestAreCounted() {
        let turns = (0..<6).map { turn($0, words: 20) }
        let fitted = ChatWindow.fit(turns, budget: 80, tokens: OnDeviceProvider.estimate)
        XCTAssertEqual(fitted.kept, Array(turns.suffix(2)))
        XCTAssertEqual(fitted.dropped, 4)
    }

    func testEverythingFitsAndNothingIsDropped() {
        let turns = (0..<4).map { turn($0, words: 4) }
        let fitted = ChatWindow.fit(turns, budget: 4096, tokens: OnDeviceProvider.estimate)
        XCTAssertEqual(fitted.kept, turns)
        XCTAssertEqual(fitted.dropped, 0)
    }

    /// A reply never goes without the question before it, so a kept run starts on a turn of the user's.
    func testAKeptRunStartsWithTheUsersTurn() {
        let turns = (0..<5).map { turn($0, words: 20) }
        let fitted = ChatWindow.fit(turns, budget: 80, tokens: OnDeviceProvider.estimate)
        XCTAssertEqual(fitted.kept.first?.role, .user)
        XCTAssertEqual(fitted.kept, Array(turns.suffix(3)))
        XCTAssertEqual(fitted.dropped, 2)
        let tight = ChatWindow.fit(turns, budget: 60, tokens: OnDeviceProvider.estimate)
        XCTAssertEqual(tight.kept, Array(turns.suffix(1)))
        XCTAssertEqual(tight.dropped, 4)
    }

    func testTheLineSaysHowManyWereLeftOut() {
        XCTAssertNil(ChatWindow.leftOut(0))
        XCTAssertEqual(ChatWindow.leftOut(1), "1 earlier turn did not fit on this Mac and was left out.")
        XCTAssertEqual(ChatWindow.leftOut(3), "3 earlier turns did not fit on this Mac and were left out.")
    }
}

final class ChatStoreTests: XCTestCase {
    private var folder: URL!

    override func setUpWithError() throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("ChatStoreTests-\(UUID().uuidString)")
    }

    override func tearDownWithError() throws {
        try? FileManager.default.removeItem(at: folder)
    }

    private func chat(_ title: String, updated seconds: TimeInterval) -> Chat {
        Chat(id: UUID(), title: title, updated: Date(timeIntervalSince1970: seconds), turns: [ChatTurn(role: .user, text: "\(title)?"), ChatTurn(role: .assistant, text: "\(title).")])
    }

    func testAChatSurvivesARelaunch() throws {
        let saved = chat("Harbour", updated: 1_000)
        try ChatStore(folder: folder).save(saved)
        let next = ChatStore(folder: folder)
        XCTAssertEqual(try next.load(saved.id), saved)
        let file = folder.appendingPathComponent("\(saved.id.uuidString).json")
        XCTAssertTrue(FileManager.default.fileExists(atPath: file.path), "one JSON file a chat")
    }

    func testRecentChatsComeNewestFirst() throws {
        let store = ChatStore(folder: folder)
        let old = chat("Old", updated: 1_000)
        let new = chat("New", updated: 3_000)
        let middle = chat("Middle", updated: 2_000)
        for each in [old, new, middle] { try store.save(each) }
        XCTAssertEqual(ChatStore(folder: folder).recent(limit: 2).map(\.title), ["New", "Middle"])
    }

    func testAFileThatIsNoChatIsSkipped() throws {
        let store = ChatStore(folder: folder)
        try store.save(chat("Kept", updated: 1_000))
        try Data("not json".utf8).write(to: folder.appendingPathComponent("broken.json"))
        XCTAssertEqual(store.recent(limit: 10).map(\.title), ["Kept"])
    }
}

/// Answers each request with `pieces`, then finishes, and keeps every request it was sent.
final class ScriptedProvider: AIProvider, @unchecked Sendable {
    private let lock = NSLock()
    private var seen: [AIRequest] = []
    var requests: [AIRequest] { lock.withLock { seen } }
    var pieces = ["Four ", "metres."]
    var finish = AIFinish.done
    var unavailable: AIUnavailable?

    func availability() async -> AIUnavailable? { unavailable }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        lock.withLock { seen.append(request) }
        let (pieces, finish) = (pieces, finish)
        return AsyncThrowingStream { continuation in
            for piece in pieces { continuation.yield(.text(piece)) }
            continuation.yield(.finished(finish, AIUsage(input: 10, output: 2, cacheRead: 0)))
            continuation.finish()
        }
    }
}

@MainActor
final class ChatRunnerTests: XCTestCase {
    private var folder: URL!
    private var sent: [NativeToWeb] = []
    private let provider = ScriptedProvider()
    private let chat = UUID()
    private let pier = NoteID(relativePath: "Pier.md")

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("ChatRunnerTests-\(UUID().uuidString)")
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: folder)
    }

    private func runner(onDevice: Bool = false, ai: Bool = true, prepare: @escaping (NoteID?, [String]) async -> AIPreparation = { _, _ in .ready([]) }, passages: @escaping (ChatSend) async -> [AIContextNote] = { _ in [] }) -> ChatRunner {
        ChatRunner(
            provider: { [provider] in ai ? provider : nil },
            send: { [weak self] in self?.sent.append($0) },
            store: ChatStore(folder: folder),
            onDevice: { onDevice },
            prepare: prepare,
            passages: passages,
            now: { Date(timeIntervalSince1970: 5_000) }
        )
    }

    private func ask(_ runner: ChatRunner, _ question: String) async {
        await runner.send(ChatSend(chat: chat.uuidString, note: pier, text: "Forty metres from the wall to the last post.", question: question))
    }

    /// M41.4: the rules get the list's notes and folders, and what they let through goes before the open note.
    func testATurnSendsWhatTheListAddsAsTheRulesLetIt() async throws {
        let asked = LockedList<String>()
        let chats = runner(prepare: { note, adds in
            asked.append("\(note?.relativePath ?? "no note") \(adds)")
            return .ready(adds.map { AIContextNote(title: $0, text: "words of \($0)") })
        })
        await chats.send(ChatSend(chat: chat.uuidString, note: nil, text: "", question: "Which is deeper?", adds: ["Harbour/", "Tides.md"]))
        XCTAssertEqual(asked.items, ["no note [\"Harbour/\", \"Tides.md\"]"])
        XCTAssertEqual(provider.requests.first?.context, [AIContextNote(title: "Harbour/", text: "words of Harbour/"), AIContextNote(title: "Tides.md", text: "words of Tides.md")])
    }

    /// M50.7: the passages All notes found go after what the list adds, and their notes check the answer's quotes.
    func testATurnSendsThePassagesAllNotesFound() async throws {
        let asked = LockedList<String>()
        let chats = runner(prepare: { _, _ in .ready([AIContextNote(title: "Harbour/", text: "words of Harbour/")]) }, passages: { turn in
            let refs = turn.passages ?? []
            asked.append(refs.map { "\($0.note) \($0.words)" }.joined(separator: ", ") + " for \(turn.question), count \(turn.count == true)")
            return refs.map { AIContextNote(title: "\($0.note) › Tides", text: "text of \($0.note)", note: NoteID(relativePath: $0.note)) }
        })
        await chats.send(ChatSend(chat: chat.uuidString, note: nil, text: "", question: "When is high tide?", adds: ["Harbour/"], passages: [ChatPassageRef(note: "Tides.md", hash: "abc", words: 12)], count: true))
        XCTAssertEqual(asked.items, ["Tides.md 12 for When is high tide?, count true"])
        XCTAssertEqual(provider.requests.first?.context, [AIContextNote(title: "Harbour/", text: "words of Harbour/"), AIContextNote(title: "Tides.md › Tides", text: "text of Tides.md", note: NoteID(relativePath: "Tides.md"))])
        let done = sent.compactMap { message -> ChatDone? in if case .chatDone(let done) = message { return done } else { return nil } }
        XCTAssertEqual(done.first?.notes, ["Tides.md"])
    }

    func testAFirstTurnSendsTheOpenNoteAndSavesBothTurns() async throws {
        let chats = runner(prepare: { _, _ in .ready([AIContextNote(title: ".margin/ai.md", text: "British English.")]) })
        await ask(chats, "How deep is it?")
        let request = try XCTUnwrap(provider.requests.first)
        XCTAssertEqual(request.instructions, Chat.instructions)
        XCTAssertEqual(request.context, [AIContextNote(title: ".margin/ai.md", text: "British English."), AIContextNote(title: "Pier.md", text: "Forty metres from the wall to the last post.", note: pier)])
        XCTAssertEqual(request.task, "How deep is it?")
        XCTAssertEqual(request.history, [])
        XCTAssertEqual(sent, [
            .chatText(ChatText(chat: chat.uuidString, text: "Four ")),
            .chatText(ChatText(chat: chat.uuidString, text: "metres.")),
            .chatDone(ChatDone(chat: chat.uuidString, finish: AIFinishRow(kind: .done), leftOut: nil, notes: ["Pier.md"])),
        ])
        let saved = try XCTUnwrap(ChatStore(folder: folder).load(chat))
        XCTAssertEqual(saved, Chat(id: chat, title: "How deep is it?", updated: Date(timeIntervalSince1970: 5_000), turns: [ChatTurn(role: .user, text: "How deep is it?"), ChatTurn(role: .assistant, text: "Four metres.", notes: ["Pier.md"])]))
    }

    /// M41.5: an answer keeps the notes that went with its turn, the list's and the open note, and
    /// not the folder's instructions, so the pane checks its quotes against those notes alone.
    func testAnAnswerKeepsTheNotesThatWentWithIt() async throws {
        let tides = NoteID(relativePath: "Tides.md")
        let chats = runner(prepare: { _, _ in .ready([AIContextNote(title: "Project instructions", text: "Use metres."), AIContextNote(title: "Tides.md", text: "Low water at six.", note: tides)]) })
        await ask(chats, "How deep is it?")
        XCTAssertEqual(sent.last, .chatDone(ChatDone(chat: chat.uuidString, finish: AIFinishRow(kind: .done), leftOut: nil, notes: ["Tides.md", "Pier.md"])))
        let saved = try XCTUnwrap(ChatStore(folder: folder).load(chat))
        XCTAssertEqual(saved.turns.last, ChatTurn(role: .assistant, text: "Four metres.", notes: ["Tides.md", "Pier.md"]))
    }

    /// M41.5: the instructions ask for citations and changes in the forms the pane reads.
    func testTheInstructionsAskForCitationsAndChangesInTheFormsThePaneReads() {
        XCTAssertEqual(Chat.instructions, "You answer questions about the user's Markdown notes in a chat. Use the notes given, and when they do not hold the answer, say exactly \"The notes given do not say.\" After each claim from a note, cite it as [[Note#Heading]] followed by a short exact quote in double quotes. To suggest a change to the open note, write a line <<<<<<< SEARCH, then the note's text exactly as it is now, then a line =======, then the text as it should read, then a line >>>>>>> REPLACE. Quote enough of the note that its text appears there only once.")
    }

    func testASecondTurnSendsTheFirstAsHistory() async throws {
        let chats = runner()
        await ask(chats, "How deep is it?")
        await ask(chats, "And at low tide?")
        XCTAssertEqual(provider.requests.last?.history, [ChatTurn(role: .user, text: "How deep is it?"), ChatTurn(role: .assistant, text: "Four metres.", notes: ["Pier.md"])])
        XCTAssertEqual(try ChatStore(folder: folder).load(chat)?.turns.count, 4)
    }

    /// 500 words is 625 tokens, and 4,096 less 1,024 for the reply and the rest of the prompt leaves room for four.
    func testOnThisMacTheOldestTurnsAreLeftOutAndCounted() async throws {
        let long = String(repeating: "word ", count: 500)
        let turns = (0..<10).map { ChatTurn(role: $0.isMultiple(of: 2) ? .user : .assistant, text: long) }
        try ChatStore(folder: folder).save(Chat(id: chat, title: "Long", updated: Date(timeIntervalSince1970: 1), turns: turns))
        await ask(runner(onDevice: true), "And at low tide?")
        XCTAssertEqual(provider.requests.last?.history, Array(turns.suffix(4)))
        XCTAssertEqual(sent.last, .chatDone(ChatDone(chat: chat.uuidString, finish: AIFinishRow(kind: .done), leftOut: "6 earlier turns did not fit on this Mac and were left out.", notes: ["Pier.md"])))
        XCTAssertEqual(try ChatStore(folder: folder).load(chat)?.turns.count, 12, "the saved chat keeps every turn")
    }

    func testWithClaudeEveryTurnGoes() async throws {
        let long = String(repeating: "word ", count: 500)
        let turns = (0..<10).map { ChatTurn(role: $0.isMultiple(of: 2) ? .user : .assistant, text: long) }
        try ChatStore(folder: folder).save(Chat(id: chat, title: "Long", updated: Date(timeIntervalSince1970: 1), turns: turns))
        await ask(runner(onDevice: false), "And at low tide?")
        XCTAssertEqual(provider.requests.last?.history, turns)
        XCTAssertEqual(sent.last, .chatDone(ChatDone(chat: chat.uuidString, finish: AIFinishRow(kind: .done), leftOut: nil, notes: ["Pier.md"])))
    }

    func testANoteKeptOutOfAISendsNothingAndSavesNothing() async throws {
        await ask(runner(prepare: { _, _ in .refused("This note says ai: false, so it stays out of AI.") }), "How deep is it?")
        XCTAssertEqual(provider.requests, [])
        XCTAssertEqual(sent, [.chatDone(ChatDone(chat: chat.uuidString, finish: AIFinishRow(kind: .failed, reason: "This note says ai: false, so it stays out of AI."), leftOut: nil))])
        XCTAssertNil(try ChatStore(folder: folder).load(chat))
    }

    func testWithAIOffTheTurnSaysSo() async throws {
        await ask(runner(ai: false), "How deep is it?")
        XCTAssertEqual(sent, [.chatDone(ChatDone(chat: chat.uuidString, finish: AIFinishRow(kind: .failed, reason: "AI is off in Settings."), leftOut: nil))])
    }

    func testAFailedReplySavesNothing() async throws {
        provider.pieces = ["Fo"]
        provider.finish = .failed("Claude is busy. Try again soon.")
        await ask(runner(), "How deep is it?")
        XCTAssertEqual(sent.last, .chatDone(ChatDone(chat: chat.uuidString, finish: AIFinishRow(kind: .failed, reason: "Claude is busy. Try again soon."), leftOut: nil)))
        XCTAssertNil(try ChatStore(folder: folder).load(chat))
    }
}
