import Foundation

/// The prompt for each AI command in the page's table.
enum AICommand {
    static let instructions = "You edit Markdown notes. Return only the edited text, with no preamble and no quotes around it. Keep the Markdown, the numbers, the names and the links unless the task changes them."

    static func request(for run: AIRun) -> AIRequest? {
        let detail = run.detail?.trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let task: String?
        switch run.command {
        case "ai.rewrite": task = "Rewrite this so it reads better."
        case "ai.shorten": task = "Make this shorter."
        case "ai.expand": task = "Expand this with more detail."
        case "ai.fixGrammar": task = "Fix the spelling and grammar."
        case "ai.changeTone": task = detail.isEmpty ? nil : "Change the tone to: \(detail)."
        case "ai.changeReadingLevel": task = detail.isEmpty ? nil : "Change the reading level to: \(detail)."
        case "ai.translate": task = detail.isEmpty ? nil : "Translate this into \(detail)."
        default: task = nil
        }
        return task.map { AIRequest(instructions: instructions, context: [], task: $0, text: run.text) }
    }
}

/// Carries one page run through a provider, and sends each piece back to the page.
@MainActor final class AIRunner {
    private let provider: () -> (any AIProvider)?
    private let send: (NativeToWeb) async -> Void

    init(provider: @escaping () -> (any AIProvider)?, send: @escaping (NativeToWeb) async -> Void) {
        self.provider = provider
        self.send = send
    }

    private var running: Set<Int> = []
    private var tasks: [Int: Task<Void, Never>] = [:]

    /// Returns when the run has ended. The page gets exactly one aiDone for it.
    func run(_ run: AIRun) async {
        guard let provider = provider() else { return await finish(run.run, .failed("AI is off in Settings."), nil) }
        guard let request = AICommand.request(for: run) else { return await finish(run.run, .failed("Margin does not know that command."), nil) }
        if let reason = await provider.availability() { return await finish(run.run, .failed(reason.sentence), nil) }
        running.insert(run.run)
        let task = Task { [weak self] in
            do {
                for try await event in provider.stream(request) {
                    guard let self, !Task.isCancelled else { return }
                    switch event {
                    case .text(let text): await send(.aiText(AIText(run: run.run, text: text)))
                    case .finished(let finish, let usage): await self.finish(run.run, finish, usage)
                    }
                }
            } catch {
                await self?.finish(run.run, .failed(error.localizedDescription), nil)
            }
        }
        tasks[run.run] = task
        await task.value
        tasks[run.run] = nil
        running.remove(run.run)
    }

    func cancel(_ cancel: AICancel) async {
        guard running.remove(cancel.run) != nil else { return }
        tasks[cancel.run]?.cancel()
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
        await send(.aiDone(AIDone(run: run, finish: row, usage: usage.map { AIUsageRow(input: $0.input, output: $0.output, cacheRead: $0.cacheRead) })))
    }
}
