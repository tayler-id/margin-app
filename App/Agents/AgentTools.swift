import Foundation

/// What an agent did, for the Agents pane.
struct AgentEvent: Equatable, Sendable {
    enum Outcome: Equatable, Sendable { case ok, refused, stale }
    let at: Date
    let client: String
    let tool: String
    let note: String?
    let outcome: Outcome
}

/// The six tools, over what the app already knows (SPEC "Agents").
struct AppAgentTools: AgentToolbox {
    let model: AppModel

    func call(_ tool: String, _ arguments: [String: String], client: String) async -> AgentResult {
        await model.agentCall(tool, arguments, client: client)
    }
}

extension AppModel {
    private static let eventLimit = 100
    private static let resultLimit = 50

    private static func json(_ value: Any) -> AgentResult {
        guard let data = try? JSONSerialization.data(withJSONObject: value, options: [.sortedKeys, .withoutEscapingSlashes]) else { return .failure("Margin could not write that answer.") }
        return .text(String(decoding: data, as: UTF8.self))
    }

    /// Every tool runs through here, so the folder's rules and the event list hold for all of them.
    func agentCall(_ tool: String, _ arguments: [String: String], client: String) async -> AgentResult {
        let result = await runAgentTool(tool, arguments)
        var outcome = AgentEvent.Outcome.ok
        if case .failure = result { outcome = .refused }
        agentEvents.append(AgentEvent(at: Date(), client: client, tool: tool, note: arguments["path"], outcome: outcome))
        agentEvents.removeFirst(max(0, agentEvents.count - Self.eventLimit))
        return result
    }

    private func runAgentTool(_ tool: String, _ arguments: [String: String]) async -> AgentResult {
        guard let folder, let store else { return .failure("Margin has no notes folder yet.") }
        await flush()
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        // The file may be all that keeps a note out, so a broken one stops every tool.
        if let problem = workspace.problem { return .failure("AI is paused for this folder. \(problem)") }
        switch tool {
        case "search_notes": return await agentSearch(arguments["query"], store, workspace)
        case "list_notes": return await agentList(arguments["folder"], store, workspace)
        case "read_note":
            return await agentNote(tool, arguments["path"], store, workspace) { .text($0) }
        case "outline":
            return await agentNote(tool, arguments["path"], store, workspace) { text in
                Self.json(["headings": AskPassages.headings(of: text).map { ["level": $0.level, "text": $0.text] }])
            }
        default: return .failure("Margin does not know that tool.")
        }
    }

    /// Reads a note the rules let through, with its marked passages taken out, and hands it to `answer`.
    private func agentNote(_ tool: String, _ path: String?, _ store: NoteStore, _ workspace: AIWorkspace, answer: (String) -> AgentResult) async -> AgentResult {
        guard let path, !path.isEmpty else { return .failure("\(tool) needs a path.") }
        let id = NoteID(relativePath: path)
        guard (try? await store.url(for: id)) != nil else { return .failure("That path is outside the notes folder.") }
        guard notes.contains(where: { $0.id == id }), let note = try? await store.read(id) else { return .failure("No note at \(path).") }
        if let reason = workspace.refusal(note: id, text: note.text) { return .failure(reason) }
        return answer(AskPassages.withoutProtected(note.text))
    }

    private func agentSearch(_ query: String?, _ store: NoteStore, _ workspace: AIWorkspace) async -> AgentResult {
        guard let query, !query.isEmpty else { return .failure("search_notes needs a query.") }
        var rows: [[String: String]] = []
        for meta in await index.search(query) where rows.count < Self.resultLimit {
            guard let note = try? await store.read(meta.id), workspace.refusal(note: meta.id, text: note.text) == nil else { continue }
            // The index holds marked passages too, so a hit must stand without them, or a search would show what they say.
            let snippet = Snippet.make(body: AskPassages.withoutProtected(note.text), query: query)
            guard snippet?.highlights.isEmpty == false || meta.title.localizedCaseInsensitiveContains(query) else { continue }
            rows.append(["path": meta.id.relativePath, "title": meta.title, "line": snippet?.text ?? ""])
        }
        return Self.json(["notes": rows])
    }

    private func agentList(_ wanted: String?, _ store: NoteStore, _ workspace: AIWorkspace) async -> AgentResult {
        var rows: [[String: String]] = []
        for meta in notes.sorted(by: { $0.id.relativePath < $1.id.relativePath }) where !meta.isPlaceholder {
            if let wanted, !wanted.isEmpty, meta.folder != wanted, !meta.folder.hasPrefix(wanted + "/") { continue }
            guard let note = try? await store.read(meta.id), workspace.refusal(note: meta.id, text: note.text) == nil else { continue }
            rows.append(["path": meta.id.relativePath, "title": meta.title])
        }
        return Self.json(["notes": rows])
    }
}
