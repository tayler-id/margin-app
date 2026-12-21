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
        let epoch = agentEpoch
        await flush()
        let workspace = await Task.detached { AIWorkspace.read(root: folder) }.value
        // The file may be all that keeps a note out, so a broken one stops every tool.
        if let problem = workspace.problem { return .failure("AI is paused for this folder. \(problem)") }
        switch tool {
        case "search_notes": return await agentSearch(arguments["query"], store, workspace)
        case "list_notes": return await agentList(arguments["folder"], store, workspace)
        case "read_note":
            return await agentNote(tool, arguments["path"], store, workspace) { text in
                text.utf8.count > Self.answerLimit ? .failure("\(arguments["path"] ?? "That note") is over 8 MB, more than one answer holds.") : .text(text)
            }
        case "outline":
            return await agentNote(tool, arguments["path"], store, workspace) { text in
                Self.json(["headings": AskPassages.headings(of: text).map { ["level": $0.level, "text": $0.text] }])
            }
        case "propose_edit": return await agentEdit(arguments, client, store, workspace, epoch)
        case "propose_note": return await agentNewNote(arguments, client, store, workspace, epoch)
        default: return .failure("Margin does not know that tool.")
        }
    }

    private static let proposed = AgentResult.text("Proposed. The user reviews it in Margin, and nothing changes until they accept it.")
    private static let proposalLimit = 50
    private static let answerLimit = 8 * 1_048_576

    /// Queues a proposal, which changes nothing on disk. Only the user's Apply writes (SPEC "Agents").
    private func queue(_ proposal: AgentProposal, replacing old: Int? = nil, since epoch: Int) async -> AgentResult {
        guard epoch == agentEpoch else { return .failure("The notes folder changed or Agents turned off while this ran, so Margin dropped the proposal.") }
        let others = agentProposals.filter { $0.id != old }
        guard others.count < Self.proposalLimit else { return .failure("Margin is holding 50 proposals for review. Ask the user to review them.") }
        let bytes = (others + [proposal]).reduce(0) { $0 + $1.base.utf8.count + $1.text.utf8.count }
        guard bytes <= proposalByteLimit else { return .failure("Margin is holding too much for review. Ask the user to review it.") }
        if let at = agentProposals.firstIndex(where: { $0.id == old }) {
            agentProposals[at] = proposal
        } else {
            agentProposals.append(proposal)
        }
        await sendProposals()
        return Self.proposed
    }

    private func agentEdit(_ arguments: [String: String], _ client: String, _ store: NoteStore, _ workspace: AIWorkspace, _ epoch: Int) async -> AgentResult {
        for (field, word) in [("path", "a path"), ("find", "find"), ("why", "why")] where arguments[field]?.isEmpty != false {
            return .failure("propose_edit needs \(word).")
        }
        guard let path = arguments["path"], let find = arguments["find"], let why = arguments["why"] else { return .failure("propose_edit needs a path.") }
        let id = NoteID(relativePath: path)
        guard (try? await store.url(for: id)) != nil else { return .failure("That path is outside the notes folder.") }
        guard notes.contains(where: { $0.id == id }), let note = try? await store.peek(id), workspace.refusal(note: id, text: note.text) == nil else { return .failure("No note at \(path).") }
        // A later edit from the same agent builds on its first, so the user reviews the note once.
        // One made from older bytes would only be held at Apply, so the note as it stands replaces it.
        let earlier = agentProposals.first { $0.client == client && $0.path == id }
        let waiting = earlier?.digest == note.diskDigest.hex ? earlier : nil
        let text = waiting?.text ?? note.text
        let found = AskPassages.matches(of: find, in: text)
        guard found.count == 1, let match = found.first else {
            return .stale("stale: find matches \(found.count) times, and it must match once. Read the note again.")
        }
        let edited = text.replacingCharacters(in: match, with: arguments["replace"] ?? "")
        // A new id, so a review already open on the first cannot settle what it never showed.
        nextProposal += 1
        if let waiting { return await queue(AgentProposal(id: nextProposal, client: client, why: "\(waiting.why). \(why)", path: id, base: waiting.base, digest: waiting.digest, text: edited), replacing: waiting.id, since: epoch) }
        return await queue(AgentProposal(id: nextProposal, client: client, why: why, path: id, base: note.text, digest: note.diskDigest.hex, text: edited), replacing: earlier?.id, since: epoch)
    }

    private func agentNewNote(_ arguments: [String: String], _ client: String, _ store: NoteStore, _ workspace: AIWorkspace, _ epoch: Int) async -> AgentResult {
        for (field, word) in [("title", "a title"), ("text", "text"), ("why", "why")] where arguments[field]?.isEmpty != false {
            return .failure("propose_note needs \(word).")
        }
        guard let title = arguments["title"], let text = arguments["text"], let why = arguments["why"] else { return .failure("propose_note needs a title.") }
        let folder = arguments["folder"] ?? ""
        let file = "\(NoteName.clean(title)).md"
        let id = NoteID(relativePath: folder.isEmpty ? file : "\(folder)/\(file)")
        let hidden = id.relativePath.split(separator: "/").contains { $0.hasPrefix(".") }
        guard !hidden, (try? await store.url(for: id)) != nil else { return .failure("That path is outside the notes folder.") }
        // Apply holds a note in a kept-out folder, so this answers as for any other and an agent cannot map the rules.
        if AIWorkspace.optsOut(text) { return .failure("This note says ai: false, so it stays out of AI.") }
        nextProposal += 1
        return await queue(AgentProposal(id: nextProposal, client: client, why: why, path: id, base: "", digest: "", text: text), since: epoch)
    }

    /// Reads a note the rules let through, with its marked passages taken out, and hands it to `answer`.
    private func agentNote(_ tool: String, _ path: String?, _ store: NoteStore, _ workspace: AIWorkspace, answer: (String) -> AgentResult) async -> AgentResult {
        guard let path, !path.isEmpty else { return .failure("\(tool) needs a path.") }
        let id = NoteID(relativePath: path)
        guard (try? await store.url(for: id)) != nil else { return .failure("That path is outside the notes folder.") }
        // A kept-out note answers as a missing one does, so an agent cannot find it by trying paths.
        guard notes.contains(where: { $0.id == id }), let note = try? await store.peek(id), workspace.refusal(note: id, text: note.text) == nil else { return .failure("No note at \(path).") }
        return answer(AskPassages.withoutProtected(note.text))
    }

    /// Runs `work` on every item at once, off the main actor, and keeps the answers in the items' order.
    private nonisolated static func inOrder<Item: Sendable, Answer: Sendable>(_ items: some Collection<Item>, _ work: @escaping @Sendable (Item) async -> Answer?) async -> [Answer] {
        await withTaskGroup(of: (Int, Answer?).self) { group in
            for (place, item) in items.enumerated() {
                group.addTask { (place, await work(item)) }
            }
            var answers: [(place: Int, answer: Answer)] = []
            for await (place, answer) in group {
                if let answer { answers.append((place, answer)) }
            }
            return answers.sorted { $0.place < $1.place }.map(\.answer)
        }
    }

    private nonisolated static func searchRow(_ meta: NoteMeta, _ query: String, _ store: NoteStore, _ workspace: AIWorkspace) async -> [String: String]? {
        guard let note = try? await store.peek(meta.id), workspace.refusal(note: meta.id, text: note.text) == nil else { return nil }
        let body = AskPassages.withoutProtected(note.text)
        // The index holds marked passages too, so a note with one must match on what an agent may see, or a search could confirm a guess at them.
        if body != note.text {
            var visible = SearchCore(notes: [IndexedNote(meta: meta, text: body)])
            guard !visible.search(query).isEmpty else { return nil }
        }
        return ["path": meta.id.relativePath, "title": meta.title, "line": Snippet.make(body: body, query: query)?.text ?? ""]
    }

    private func agentSearch(_ query: String?, _ store: NoteStore, _ workspace: AIWorkspace) async -> AgentResult {
        guard let query, !query.isEmpty else { return .failure("search_notes needs a query.") }
        let hits = await index.search(query)
        var rows: [[String: String]] = []
        // A hit can drop out, so reading goes on a batch at a time until the rows are full.
        for start in stride(from: 0, to: hits.count, by: Self.resultLimit) where rows.count < Self.resultLimit {
            rows += await Self.inOrder(hits[start..<min(start + Self.resultLimit, hits.count)]) { await Self.searchRow($0, query, store, workspace) }
        }
        return Self.json(["notes": Array(rows.prefix(Self.resultLimit))])
    }

    private func agentList(_ wanted: String?, _ store: NoteStore, _ workspace: AIWorkspace) async -> AgentResult {
        let chosen = notes.sorted { $0.id.relativePath < $1.id.relativePath }.filter { meta in
            guard !meta.isPlaceholder else { return false }
            guard let wanted, !wanted.isEmpty else { return true }
            return meta.folder == wanted || meta.folder.hasPrefix(wanted + "/")
        }
        let rows = await Self.inOrder(chosen) { meta -> [String: String]? in
            guard let note = try? await store.peek(meta.id), workspace.refusal(note: meta.id, text: note.text) == nil else { return nil }
            return ["path": meta.id.relativePath, "title": meta.title]
        }
        return Self.json(["notes": rows])
    }
}
