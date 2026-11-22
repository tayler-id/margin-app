import Foundation

/// Runs one turn of a chat at a time per chat (M41.3, D32). The folder's rules decide what may go,
/// as they do for a run, the open note goes along, and on this Mac the earlier turns that fit go
/// with it. Both turns are saved once the answer is complete, so a failed turn leaves the chat as it was.
@MainActor final class ChatRunner {
    /// What the on-device model holds in one session, and what a turn keeps free for the answer.
    static let window = 4_096
    static let answerRoom = 1_024

    private let provider: () -> (any AIProvider)?
    private let send: (NativeToWeb) async -> Void
    private let store: ChatStore
    private let onDevice: () -> Bool
    /// The folder's rules for a turn: the open note, unless the list left it out, and the notes and folders the list adds.
    private let prepare: (NoteID?, [String]) async -> AIPreparation
    /// The passages All notes found, read again from the section store (M50.7), and its count from
    /// the index when the list still holds it (M50.8).
    private let passages: ([ChatPassageRef], _ question: String, _ count: Bool) async -> [AIContextNote]
    /// Margin's note tools for a turn whose list holds All notes, and the rounds they may take (M50.9).
    private let notesTools: (ChatSend) async -> (box: NotesToolbox, rounds: Int)?
    private let now: () -> Date
    /// Whether Claude is chosen, so a turn may search the web (M41.20).
    private let searches: () -> Bool
    /// The user's MCP servers for a chat, when Settings lists any (M41.21). Only Claude calls them.
    private let makeToolbox: () -> (any ChatToolbox)?
    private var toolboxes: [String: any ChatToolbox] = [:]
    /// Each turn's row in the AI log, with its provider, model and rates (M41.F9).
    private let log: AILog
    private let describe: () -> (name: String, model: String?, rates: AIRates?)
    /// Calls that wait for Allow Once or Deny, by call id, with the chat each belongs to.
    private var approvals: [String: (chat: String, answer: CheckedContinuation<Bool, Never>)] = [:]
    /// At most this many rounds of tool calls in one turn.
    static let toolRounds = 8
    private var tasks: [String: Task<Void, Never>] = [:]

    init(provider: @escaping () -> (any AIProvider)?, send: @escaping (NativeToWeb) async -> Void, store: ChatStore, onDevice: @escaping () -> Bool, prepare: @escaping (NoteID?, [String]) async -> AIPreparation, passages: @escaping ([ChatPassageRef], String, Bool) async -> [AIContextNote] = { _, _, _ in [] }, notesTools: @escaping (ChatSend) async -> (box: NotesToolbox, rounds: Int)? = { _ in nil }, now: @escaping () -> Date = Date.init, searches: @escaping () -> Bool = { false }, toolbox: @escaping () -> (any ChatToolbox)? = { nil }, log: AILog = AILog(file: nil), describe: @escaping () -> (name: String, model: String?, rates: AIRates?) = { ("", nil, nil) }) {
        self.provider = provider
        self.send = send
        self.store = store
        self.onDevice = onDevice
        self.prepare = prepare
        self.passages = passages
        self.notesTools = notesTools
        self.now = now
        self.searches = searches
        makeToolbox = toolbox
        self.log = log
        self.describe = describe
    }

    /// Allow Once or Deny, for the call that waits.
    func answer(_ answer: ChatToolAnswer) {
        approvals.removeValue(forKey: answer.id)?.answer.resume(returning: answer.allow)
    }

    /// The chat closed: a call still waiting is denied, and its servers stop.
    func close(_ chat: String) async {
        tasks[chat]?.cancel()
        for (id, waiting) in approvals where waiting.chat == chat {
            approvals.removeValue(forKey: id)
            waiting.answer.resume(returning: false)
        }
        if let box = toolboxes.removeValue(forKey: chat) { await box.stop() }
    }

    /// Runs one call the model asked for. A tool that only reads runs at once, and any other waits for the user.
    private func run(_ use: AIToolUse, row: ChatToolRow?, box: any ChatToolbox, chat: String) async -> AIToolResult {
        guard let row else { return AIToolResult(id: use.id, text: "Margin has no tool named \(use.name).", isError: true) }
        if !row.readOnly {
            // The call waits before the ask goes, so an answer that comes at once finds it (M41.F10).
            let ask = ChatToolAsk(chat: chat, id: use.id, server: row.server, tool: row.name, arguments: use.input)
            let allowed = await withCheckedContinuation { (waiting: CheckedContinuation<Bool, Never>) in
                approvals[use.id] = (chat, waiting)
                Task { await self.send(.chatToolAsk(ask)) }
            }
            guard allowed else {
                await send(.chatToolCall(ChatToolCall(chat: chat, id: use.id, server: row.server, tool: row.name, arguments: use.input, result: "", state: .denied)))
                return AIToolResult(id: use.id, text: "The user denied this call.", isError: true)
            }
        }
        let result = await box.call(use.name, argumentsJSON: use.input)
        let text = Self.capped(result.text)
        await send(.chatToolCall(ChatToolCall(chat: chat, id: use.id, server: row.server, tool: row.name, arguments: use.input, result: text, state: result.isError ? .failed : .ran)))
        return AIToolResult(id: use.id, text: text, isError: result.isError)
    }

    /// A tool's result goes to the model whole only up to 20,000 characters (M41.F10).
    static func capped(_ text: String) -> String {
        text.count > 20_000 ? String(text.prefix(20_000)) + "\n[Margin cut this result at 20,000 characters.]" : text
    }

    func send(_ turn: ChatSend) async {
        guard let id = UUID(uuidString: turn.chat) else { return await done(turn.chat, .failed("Margin could not read that chat."), nil) }
        guard let provider = provider() else { return await done(turn.chat, .failed("AI is off in Settings."), nil) }
        var context: [AIContextNote]
        switch await prepare(turn.note, turn.adds ?? []) {
        case .refused(let reason): return await done(turn.chat, .failed(reason), nil)
        case .ready(let notes): context = notes
        }
        context += await passages(turn.passages ?? [], turn.question, turn.count == true)
        if let note = turn.note, !turn.text.isEmpty { context.append(AIContextNote(title: note.relativePath, text: turn.text, note: note)) }
        let notes = context.compactMap(\.note).map(\.relativePath)
        if let reason = await provider.availability() { return await done(turn.chat, .failed(reason.sentence), nil) }
        let chat = (try? store.load(id)) ?? Chat(id: id, title: Self.title(turn.question), updated: now(), turns: [])
        var request = AIRequest(instructions: Chat.instructions, context: context, task: turn.question, text: "", format: nil)
        request.webSearch = turn.webSearch == true && searches()
        var catalog: [String: ChatToolRow] = [:]
        var boxes: [String: any ChatToolbox] = [:]
        var listed: [(row: ChatToolRow, tool: AITool)] = []
        if searches(), let box = toolboxes[turn.chat] ?? makeToolbox() {
            toolboxes[turn.chat] = box
            for entry in await box.tools() {
                listed.append(entry)
                boxes[entry.tool.name] = box
            }
        }
        // M50.9: a list that holds All notes lets a model that takes tools search and read the notes.
        var rounds = Self.toolRounds
        var reading = false
        if turn.notes == true, let notes = await notesTools(turn) {
            rounds = min(rounds, notes.rounds)
            reading = true
            for entry in await notes.box.tools() {
                listed.append(entry)
                boxes[entry.tool.name] = notes.box
            }
        }
        if !listed.isEmpty {
            request.tools = listed.map(\.tool)
            for entry in listed { catalog[entry.tool.name] = entry.row }
            await send(.chatTools(ChatTools(chat: turn.chat, tools: listed.map(\.row))))
        }
        var leftOut: String?
        if onDevice() {
            let used = OnDeviceProvider.estimate("\(request.instructions)\n\(OnDeviceProvider.prompt(for: request))")
            let fitted = ChatWindow.fit(chat.turns, budget: max(0, Self.window - Self.answerRoom - used), tokens: OnDeviceProvider.estimate)
            request.history = fitted.kept
            leftOut = ChatWindow.leftOut(fitted.dropped)
        } else {
            request.history = chat.turns
        }
        tasks[turn.chat]?.cancel()
        let task = Task { [weak self] in
            var answer = ""
            var used: [AIUsage] = []
            var sources: [AIPage] = []
            var finish = AIFinish.failed("The reply stopped partway.")
            var request = request
            var exchanges: [AIToolExchange] = []
            // Set until a round asks for no more calls, so a turn that never stops calling ends as failed.
            var ranOut = true
            do {
                for _ in 0..<rounds {
                    var uses: [AIToolUse] = []
                    var said = ""
                    request.exchanges = exchanges
                    for try await event in provider.stream(request) {
                        guard let self, !Task.isCancelled else { return }
                        switch event {
                        case .text(let text):
                            answer += text
                            said += text
                            await self.send(.chatText(ChatText(chat: turn.chat, text: text)))
                        case .searched(let search):
                            await self.send(.chatSearch(ChatSearch(chat: turn.chat, query: search.query, pages: search.pages, problem: search.problem)))
                        case .cited(let page):
                            if !sources.contains(page) { sources.append(page) }
                        case .toolUse(let use):
                            uses.append(use)
                        case .finished(let ended, let usage):
                            finish = ended
                            if let usage { used.append(usage) }
                        }
                    }
                    // M41.21: the turn goes on while the model calls tools, each round's results going back with it.
                    guard let self, !Task.isCancelled, case .done = finish, !uses.isEmpty, !boxes.isEmpty else {
                        ranOut = false
                        break
                    }
                    var results: [AIToolResult] = []
                    for use in uses {
                        guard let box = boxes[use.name] else {
                            results.append(AIToolResult(id: use.id, text: "Margin has no tool named \(use.name).", isError: true))
                            continue
                        }
                        results.append(await self.run(use, row: catalog[use.name], box: box, chat: turn.chat))
                    }
                    exchanges.append(AIToolExchange(text: said, uses: uses, results: results))
                }
            } catch {
                finish = .failed(error.localizedDescription)
            }
            guard let self, !Task.isCancelled else { return }
            if ranOut, case .done = finish {
                finish = .failed(reading ? "The model asked for more than \(rounds) rounds of reads in your notes, so Margin stopped this answer." : "Claude asked for more than eight rounds of tool calls, so Margin stopped this answer.")
            }
            self.record(used, finish)
            if case .done = finish, !answer.isEmpty {
                var saved = chat
                saved.turns += [ChatTurn(role: .user, text: turn.question), ChatTurn(role: .assistant, text: answer, notes: notes, sources: sources.isEmpty ? nil : sources)]
                saved.updated = self.now()
                try? self.store.save(saved)
            }
            await self.done(turn.chat, finish, leftOut, notes: notes, sources: sources)
        }
        tasks[turn.chat] = task
        await task.value
        if tasks[turn.chat] == task { tasks[turn.chat] = nil }
    }

    /// One row a turn, its rounds' counts summed and its searches in the cost. It holds no text (M41.F9).
    private func record(_ used: [AIUsage], _ finish: AIFinish) {
        let total = used.reduce(AIUsage(input: 0, output: 0, cacheRead: 0)) { sum, next in
            AIUsage(input: sum.input + next.input, output: sum.output + next.output, cacheRead: sum.cacheRead + next.cacheRead, cacheWrite: sum.cacheWrite + next.cacheWrite, webSearches: sum.webSearches + next.webSearches)
        }
        let (name, model, rates) = describe()
        let cost = used.isEmpty ? nil : rates.map { (AIPrices.cost(total, rates: $0) * 100_000).rounded() / 100_000 }
        let kind: AIFinishKind = switch finish {
        case .done: .done
        case .cancelled: .cancelled
        case .length: .length
        case .refused: .refused
        case .failed: .failed
        }
        log.append(AILogEntry(time: now().formatted(.iso8601), provider: name, model: model, scope: .chat, input: total.input, output: total.output, cacheRead: total.cacheRead, cacheWrite: total.cacheWrite, cost: cost, finish: kind))
    }

    /// A chat is named by its first question, cut at 60 characters.
    static func title(_ question: String) -> String {
        let line = question.split(whereSeparator: \.isNewline).first.map(String.init) ?? question
        return line.count > 60 ? String(line.prefix(59)) + "…" : line
    }

    private func done(_ chat: String, _ finish: AIFinish, _ leftOut: String?, notes: [String]? = nil, sources: [AIPage] = []) async {
        let row: AIFinishRow = switch finish {
        case .done: AIFinishRow(kind: .done)
        case .cancelled: AIFinishRow(kind: .cancelled)
        case .length: AIFinishRow(kind: .length)
        case .refused(let reason): AIFinishRow(kind: .refused, reason: reason)
        case .failed(let reason): AIFinishRow(kind: .failed, reason: reason)
        }
        // Only a done answer has quotes to check.
        let checked: [String]? = if case .done = finish, let notes, !notes.isEmpty { notes } else { nil }
        await send(.chatDone(ChatDone(chat: chat, finish: row, leftOut: leftOut, notes: checked, sources: sources.isEmpty ? nil : sources)))
    }
}
