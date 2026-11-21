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
    private let now: () -> Date
    /// Whether Claude is chosen, so a turn may search the web (M41.20).
    private let searches: () -> Bool
    private var tasks: [String: Task<Void, Never>] = [:]

    init(provider: @escaping () -> (any AIProvider)?, send: @escaping (NativeToWeb) async -> Void, store: ChatStore, onDevice: @escaping () -> Bool, prepare: @escaping (NoteID?, [String]) async -> AIPreparation, now: @escaping () -> Date = Date.init, searches: @escaping () -> Bool = { false }) {
        self.provider = provider
        self.send = send
        self.store = store
        self.onDevice = onDevice
        self.prepare = prepare
        self.now = now
        self.searches = searches
    }

    func send(_ turn: ChatSend) async {
        guard let id = UUID(uuidString: turn.chat) else { return await done(turn.chat, .failed("Margin could not read that chat."), nil) }
        guard let provider = provider() else { return await done(turn.chat, .failed("AI is off in Settings."), nil) }
        var context: [AIContextNote]
        switch await prepare(turn.note, turn.adds ?? []) {
        case .refused(let reason): return await done(turn.chat, .failed(reason), nil)
        case .ready(let notes): context = notes
        }
        if let note = turn.note, !turn.text.isEmpty { context.append(AIContextNote(title: note.relativePath, text: turn.text, note: note)) }
        let notes = context.compactMap(\.note).map(\.relativePath)
        if let reason = await provider.availability() { return await done(turn.chat, .failed(reason.sentence), nil) }
        let chat = (try? store.load(id)) ?? Chat(id: id, title: Self.title(turn.question), updated: now(), turns: [])
        var request = AIRequest(instructions: Chat.instructions, context: context, task: turn.question, text: "", format: nil)
        request.webSearch = turn.webSearch == true && searches()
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
            var sources: [AIPage] = []
            var finish = AIFinish.failed("The reply stopped partway.")
            do {
                for try await event in provider.stream(request) {
                    guard let self, !Task.isCancelled else { return }
                    switch event {
                    case .text(let text):
                        answer += text
                        await self.send(.chatText(ChatText(chat: turn.chat, text: text)))
                    case .searched(let search):
                        await self.send(.chatSearch(ChatSearch(chat: turn.chat, query: search.query, pages: search.pages, problem: search.problem)))
                    case .cited(let page):
                        if !sources.contains(page) { sources.append(page) }
                    case .finished(let ended, _):
                        finish = ended
                    }
                }
            } catch {
                finish = .failed(error.localizedDescription)
            }
            guard let self, !Task.isCancelled else { return }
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
