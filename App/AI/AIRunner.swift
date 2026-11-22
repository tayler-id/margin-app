import Foundation

/// The prompt for each AI command in the page's table.
enum AICommand {
    static let instructions = "You edit Markdown notes. Return only the edited text, with no preamble and no quotes around it. Keep the Markdown, the numbers, the names and the links unless the task changes them."

    /// The built-in commands \`request(for:)\` knows.
    static let commands = ["ai.rewrite", "ai.shorten", "ai.expand", "ai.fixGrammar", "ai.changeTone", "ai.changeReadingLevel", "ai.translate", "ai.across", "ai.ask", "ai.reviewDraft", "ai.checkAgainst", "ai.outline", "ai.summarize", "ai.notesToDraft", "ai.draftFromTemplate", "ai.suggestHeadings", "ai.suggestTitle", "ai.proseToTable", "ai.proseToChecklist", "ai.actionItems", "ai.meetingNotes", "ai.proseToDiagram", "ai.explain", "ai.writeTests", "ai.explainFinding", "ai.proposeFix", "ai.fillProperty"]

    /// The bytes native's instructions and the longest built-in task add to a run, so the page's
    /// estimate counts them and errs high rather than low (M25-P3-2). The page counts a run's detail.
    static let promptBytes: Int = commands.compactMap { (id: String) -> Int? in
        // A one-byte property stands for Fill Property's key, which the page does not count, so the estimate errs high.
        guard let built = request(for: AIRun(run: 0, command: id, scope: .selection, text: "", detail: "x", property: "x")) else { return nil }
        let detail = request(for: AIRun(run: 0, command: id, scope: .selection, text: "", detail: nil)) == nil ? 1 : 0
        return built.instructions.utf8.count + built.task.utf8.count - detail
    }.max() ?? instructions.utf8.count

    static func request(for run: AIRun) -> AIRequest? {
        let detail = run.detail?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let task: String?
        var format: AIFormat?
        switch run.command {
        case "ai.rewrite": task = "Rewrite this so it reads better."
        case "ai.shorten": task = "Make this shorter."
        case "ai.expand": task = "Expand this with more detail."
        case "ai.fixGrammar": task = "Fix the spelling and grammar."
        case "ai.changeTone": task = detail.isEmpty ? nil : "Change the tone to: \(detail)."
        case "ai.changeReadingLevel": task = detail.isEmpty ? nil : "Change the reading level to: \(detail)."
        case "ai.translate": task = detail.isEmpty ? nil : "Translate this into \(detail)."
        case "ai.across": task = detail.isEmpty ? nil : detail
        // M41.12: the page writes the value into the property's line itself, so only the value comes back.
        case "ai.fillProperty":
            let key = run.property?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
            task = detail.isEmpty || key.isEmpty ? nil : "Write the value of this note's front matter property \(key). Return only the value, on one line, with no key, no quotes and no Markdown. What to write: \(detail)"
        case "ai.ask": task = detail.isEmpty ? nil : "Answer this question using only the notes given. After each claim, cite its note as [[Note#Heading]] followed by a short exact quote in double quotes. If the notes do not answer it, say so. Question: \(detail)"
        case "ai.reviewDraft":
            task = "Review this draft. Find unclear assumptions, undefined terms, contradictions, duplicate explanations, missing counterarguments, requirements without acceptance criteria and claims that need evidence. Quote the exact words from the draft for each."
            format = .findings
        case "ai.checkAgainst":
            task = detail.isEmpty ? nil : "Check this draft against each item of the checklist or style note below. Mark each pass, fail or cannotTell, and quote the exact words from the draft that show it. A thing the draft leaves out has no quote. Checklist: \(detail)"
            format = .checks
        case "ai.outline": task = "Write a Markdown outline of this as a nested bullet list. Return only the outline."
        case "ai.summarize": task = "Summarize this in one short paragraph. Return only the summary."
        case "ai.notesToDraft": task = "Turn these rough notes into a clear draft in full sentences. Keep every fact and add none."
        case "ai.draftFromTemplate":
            task = detail.isEmpty ? nil : "Write a draft from these notes that follows the template below. Keep the template's headings in their order, fill each part from the notes, and leave a part empty when the notes say nothing for it. Keep every fact and add none. Template:\n\n\(detail)"
        case "ai.suggestHeadings": task = "Add Markdown headings where the topic changes, and change nothing else."
        case "ai.suggestTitle": task = "Suggest one short title for this note. Return only the title, on one line, with no Markdown."
        case "ai.proseToTable": task = "Turn this into a Markdown table with a header row. Return only the table, with any heading it sits under."
        case "ai.proseToChecklist": task = "Turn this into a Markdown task list, with one - [ ] item a line. Return only the list."
        case "ai.actionItems": task = "List the action items in these meeting notes as a Markdown task list, with one - [ ] item a line. After an item, put the person who owns it and its due date in parentheses when the notes name them, such as - [ ] Send the budget (Ada, Friday). Leave out anything the notes already write as a task. Return only the list, or nothing when there are none."
        // M41.9: the page sends only text that holds a transcript's times, as Transcribe Audio… writes them.
        case "ai.meetingNotes": task = "Turn this meeting transcript into meeting notes under three level 2 headings, in this order: ## Summary, with a short paragraph of what was discussed; ## Decisions, with a bullet list of what was decided; ## Action items, with a Markdown task list, one - [ ] item a line, and the person who owns an item and its due date in parentheses when the transcript names them. Write None. under a heading the transcript gives nothing for. Leave the transcript's times out. Return only the notes."
        case "ai.proseToDiagram": task = "Draw this as a Mermaid diagram. Return only one fenced mermaid code block."
        case "ai.explain": task = "Explain what this code or equation does, in a few plain sentences."
        // M35.4: the page runs the code and then the tests as one program, so the exit status is the verdict.
        case "ai.writeTests": task = "Write tests for this code, in the language its fence names. They run after the code in one program, so call its functions and names directly, and do not import or repeat the code. A failed check must end the program with a non-zero exit status: use assert in Python, throw an Error in JavaScript, test and exit 1 in a shell, and precondition in Swift. Return only one fenced code block whose info string is the code's language and then test, such as ```python test."
        // Review hands a finding over as the detail: its title and its rule's own explanation (M23.7).
        case "ai.explainFinding": task = detail.isEmpty ? nil : "A review of this SQL found: \(detail) Explain in a few plain sentences why that matters for this SQL and what could be done about it. Write plain text only, with no Markdown, no code block and no rewritten SQL."
        case "ai.proposeFix": task = detail.isEmpty ? nil : "A review of this SQL found: \(detail) Rewrite the SQL so that this no longer holds, and change nothing else. Return only the SQL, with no code fence around it."
        default: task = nil
        }
        return task.map { AIRequest(instructions: instructions, context: [], task: $0, text: run.text, format: format) }
    }
}

/// Carries one page run through a provider, and sends each piece back to the page.
@MainActor final class AIRunner {
    private let provider: () -> (any AIProvider)?
    private let send: (NativeToWeb) async -> Void
    /// The provider's name and Claude's model, for the log.
    private let describe: () -> (name: String, model: ClaudeModel?)
    /// A hosted provider's model and its dated rates, for the log (M41.15).
    private let hosted: () -> (model: String, rates: AIRates)?
    /// The model a run's command names, and a named model's rates, for the run and the log (M41.19).
    private let named: (AIRun) async -> String?
    private let priced: (String) -> AIRates?
    private var runModels: [Int: String] = [:]
    private let log: AILog
    private let now: () -> Date

    /// The folder's rules for this run. Native holds the decision, whatever the page showed.
    private let prepare: (NoteID?) async -> AIPreparation
    /// A saved command by its id, read fresh, so an edit to its file counts at once.
    private let saved: (String) async -> AISavedCommand?

    init(provider: @escaping () -> (any AIProvider)?, send: @escaping (NativeToWeb) async -> Void, describe: @escaping () -> (name: String, model: ClaudeModel?) = { ("", nil) }, hosted: @escaping () -> (model: String, rates: AIRates)? = { nil }, named: @escaping (AIRun) async -> String? = { _ in nil }, priced: @escaping (String) -> AIRates? = { _ in nil }, log: AILog = AILog(file: nil), now: @escaping () -> Date = Date.init, prepare: @escaping (NoteID?) async -> AIPreparation = { _ in .ready([]) }, saved: @escaping (String) async -> AISavedCommand? = { _ in nil }) {
        self.prepare = prepare
        self.saved = saved
        self.provider = provider
        self.send = send
        self.describe = describe
        self.hosted = hosted
        self.named = named
        self.priced = priced
        self.log = log
        self.now = now
    }

    private var running: Set<Int> = []
    private var scopes: [Int: AIScopeKind] = [:]
    /// What each run sent and has taken back, in bytes, so a stopped run logs an estimate (M25-P3-1).
    private var sizes: [Int: (sent: Int, back: Int)] = [:]
    /// Which call owns a run number, so an old run ending cannot clear a new one with the same number.
    private var tokens: [Int: UUID] = [:]
    private var tasks: [Int: Task<Void, Never>] = [:]

    /// Returns when the run has ended. The page gets exactly one aiDone for it.
    func run(_ run: AIRun) async {
        guard let provider = provider() else { return await finish(run.run, .failed("AI is off in Settings."), nil) }
        let token = UUID()
        tokens[run.run] = token
        running.insert(run.run)
        let checked = await request(for: run, provider)
        // A cancel or a dead page during those checks has already ended this run.
        guard tokens[run.run] == token, running.contains(run.run) else {
            if tokens[run.run] == token { tokens[run.run] = nil }
            return
        }
        guard case .success(let request) = checked else {
            tokens[run.run] = nil
            running.remove(run.run)
            if case .failure(let refusal) = checked { await finish(run.run, .failed(refusal.reason), nil) }
            return
        }
        scopes[run.run] = run.scope
        sizes[run.run] = (request.instructions.utf8.count + request.task.utf8.count + request.text.utf8.count + request.context.reduce(0) { $0 + $1.title.utf8.count + $1.text.utf8.count }, 0)
        let task = Task { [weak self] in
            do {
                for try await event in provider.stream(request) {
                    guard let self, !Task.isCancelled else { return }
                    switch event {
                    case .text(let text):
                        self.sizes[run.run]?.back += text.utf8.count
                        await send(.aiText(AIText(run: run.run, text: text)))
                    case .searched, .cited, .toolUse: break
                    case .finished(let finish, let usage): await self.finish(run.run, finish, usage)
                    }
                }
            } catch {
                if !Task.isCancelled { await self?.finish(run.run, .failed(error.localizedDescription), nil) }
            }
        }
        tasks[run.run] = task
        await task.value
        guard tokens[run.run] == token else { return }
        tokens[run.run] = nil
        tasks[run.run] = nil
        running.remove(run.run)
        scopes[run.run] = nil
    }

    private struct Refusal: Error { let reason: String }

    /// What goes to the provider, or why nothing may.
    private func request(for run: AIRun, _ provider: any AIProvider) async -> Result<AIRequest, Refusal> {
        var built = AICommand.request(for: run)
        if run.command.hasPrefix(AISavedCommand.prefix), let command = await saved(run.command) {
            if let problem = command.problem { return .failure(Refusal(reason: problem)) }
            built = AIRequest(instructions: AICommand.instructions, context: [], task: command.prompt, text: run.text)
        }
        guard var request = built else { return .failure(Refusal(reason: "Margin does not know that command.")) }
        switch await prepare(run.note) {
        case .refused(let reason): return .failure(Refusal(reason: reason))
        case .ready(let notes): request.context = notes
        }
        if let reason = await provider.availability() { return .failure(Refusal(reason: reason.sentence)) }
        request.model = await named(run)
        runModels[run.run] = request.model
        return .success(request)
    }

    /// The page died or reloaded, so it cannot stop its own runs and will number new ones from 1
    /// again. Every run stops here, and nothing is sent, since no page is left to hear it.
    func pageGone() async {
        for run in running { record(run, .cancelled, nil) }
        running.removeAll()
        tasks.values.forEach { $0.cancel() }
        tasks.removeAll()
        tokens.removeAll()
    }

    func cancel(_ cancel: AICancel) async {
        guard running.remove(cancel.run) != nil else { return }
        tasks[cancel.run]?.cancel()
        record(cancel.run, .cancelled, nil)
        await send(.aiDone(AIDone(run: cancel.run, finish: AIFinishRow(kind: .cancelled))))
    }

    private func finish(_ run: Int, _ finish: AIFinish, _ usage: AIUsage?) async {
        let row: AIFinishRow
        switch finish {
        case .done: row = AIFinishRow(kind: .done)
        case .cancelled: row = AIFinishRow(kind: .cancelled)
        case .length: row = AIFinishRow(kind: .length)
        case .refused(let reason): row = AIFinishRow(kind: .refused, reason: reason)
        case .failed(let reason): row = AIFinishRow(kind: .failed, reason: reason)
        }
        record(run, row.kind, usage)
        await send(.aiDone(AIDone(run: run, finish: row, usage: usage.map { AIUsageRow(input: $0.input, output: $0.output, cacheRead: $0.cacheRead, cacheWrite: $0.cacheWrite) })))
    }

    /// A run that never started sent nothing, so only a run with a scope goes in the log.
    private func record(_ run: Int, _ finish: AIFinishKind, _ usage: AIUsage?) {
        guard let scope = scopes.removeValue(forKey: run) else { return }
        let size = sizes.removeValue(forKey: run)
        // A stopped run was billed for what went and what came back, which the provider never counted, so Margin's count stands in, marked as one.
        let estimate = finish == .cancelled && usage == nil ? size.map { AIUsage(input: ($0.sent + 3) / 4, output: ($0.back + 3) / 4, cacheRead: 0) } : nil
        let counted = usage ?? estimate
        let (name, defaultModel) = describe()
        // A model the command named stands for the provider's own, with its own rates.
        let chosen = runModels.removeValue(forKey: run).flatMap { named in priced(named).map { (model: named, rates: $0) } }
        let model = chosen == nil ? defaultModel : nil
        let hostedModel = chosen ?? (model == nil ? hosted() : nil)
        let cost = model.flatMap { model in counted.map { AIPrices.cost($0, model: model) } } ?? hostedModel.flatMap { chosen in counted.map { AIPrices.cost($0, rates: chosen.rates) } }
        log.append(AILogEntry(
            time: now().formatted(.iso8601), provider: name, model: model?.rawValue ?? hostedModel?.model, scope: scope,
            input: counted?.input ?? 0, output: counted?.output ?? 0, cacheRead: counted?.cacheRead ?? 0, cacheWrite: counted?.cacheWrite ?? 0,
            cost: cost.map { ($0 * 100_000).rounded() / 100_000 }, finish: finish,
            estimated: estimate == nil ? nil : true
        ))
    }
}
