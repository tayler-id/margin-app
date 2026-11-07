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
        let result = await runAgentTool(tool, arguments, client)
        var outcome = AgentEvent.Outcome.ok
        if case .failure = result { outcome = .refused }
        if case .stale = result { outcome = .stale }
        agentEvents.append(AgentEvent(at: Date(), client: client, tool: tool, note: arguments["path"], outcome: outcome))
        agentEvents.removeFirst(max(0, agentEvents.count - Self.eventLimit))
        onAgentEvents(agentEvents)
        return result
    }

    private func runAgentTool(_ tool: String, _ arguments: [String: String], _ client: String) async -> AgentResult {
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
        case "propose_edit": return await agentEdit(arguments, client, store, workspace)
        case "propose_note": return await agentNewNote(arguments, client, store, workspace)
        default: return .failure("Margin does not know that tool.")
        }
    }

    private static let proposed = AgentResult.text("Proposed. The user reviews it in Margin, and nothing changes until they accept it.")
    private static let proposalLimit = 50

    /// Queues a proposal, which changes nothing on disk. Only the user's Apply writes (SPEC "Agents").
    private func queue(_ proposal: AgentProposal) async -> AgentResult {
        if let at = agentProposals.firstIndex(where: { $0.id == proposal.id }) {
            agentProposals[at] = proposal
        } else {
            guard agentProposals.count < Self.proposalLimit else { return .failure("Margin is holding 50 proposals for review. Ask the user to review them.") }
            agentProposals.append(proposal)
        }
        await sendProposals()
        return Self.proposed
    }

    private func agentEdit(_ arguments: [String: String], _ client: String, _ store: NoteStore, _ workspace: AIWorkspace) async -> AgentResult {
        for (field, word) in [("path", "a path"), ("find", "find"), ("why", "why")] where arguments[field]?.isEmpty != false {
            return .failure("propose_edit needs \(word).")
        }
        guard let path = arguments["path"], let find = arguments["find"], let why = arguments["why"] else { return .failure("propose_edit needs a path.") }
        let id = NoteID(relativePath: path)
        guard (try? await store.url(for: id)) != nil else { return .failure("That path is outside the notes folder.") }
        guard notes.contains(where: { $0.id == id }), let note = try? await store.read(id) else { return .failure("No note at \(path).") }
        if let reason = workspace.refusal(note: id, text: note.text) { return .failure(reason) }
        // A later edit from the same agent builds on its first, so the user reviews the note once.
        let waiting = agentProposals.first { $0.client == client && $0.path == id }
        let text = waiting?.text ?? note.text
        let found = AskPassages.matches(of: find, in: text)
        guard found.count == 1, let match = found.first else {
            return .stale("stale: find matches \(found.count) times, and it must match once. Read the note again.")
        }
        let edited = text.replacingCharacters(in: match, with: arguments["replace"] ?? "")
        if let waiting { return await queue(AgentProposal(id: waiting.id, client: client, why: "\(waiting.why). \(why)", path: id, base: waiting.base, digest: waiting.digest, text: edited)) }
        nextProposal += 1
        return await queue(AgentProposal(id: nextProposal, client: client, why: why, path: id, base: note.text, digest: note.diskDigest.hex, text: edited))
    }

    private func agentNewNote(_ arguments: [String: String], _ client: String, _ store: NoteStore, _ workspace: AIWorkspace) async -> AgentResult {
        for (field, word) in [("title", "a title"), ("text", "text"), ("why", "why")] where arguments[field]?.isEmpty != false {
            return .failure("propose_note needs \(word).")
        }
        guard let title = arguments["title"], let text = arguments["text"], let why = arguments["why"] else { return .failure("propose_note needs a title.") }
        let folder = arguments["folder"] ?? ""
        let file = "\(NoteName.clean(title)).md"
        let id = NoteID(relativePath: folder.isEmpty ? file : "\(folder)/\(file)")
        let hidden = id.relativePath.split(separator: "/").contains { $0.hasPrefix(".") }
        guard !hidden, (try? await store.url(for: id)) != nil else { return .failure("That path is outside the notes folder.") }
        if let reason = workspace.refusal(note: id, text: text) { return .failure(reason) }
        nextProposal += 1
        return await queue(AgentProposal(id: nextProposal, client: client, why: why, path: id, base: "", digest: "", text: text))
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
