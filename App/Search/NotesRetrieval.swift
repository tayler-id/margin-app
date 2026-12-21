import Foundation

/// The passages a question points at across the folder (M50.4 to M50.6): BM25 over the section
/// store, Find by meaning's vectors when it is on, and the notes whose titles hold the question's
/// words, fused by reciprocal rank, one best section a note, each note's rules checked again
/// against its text as it is now.
enum NotesRetrieval {
    /// One section that goes, cut to the room, with the hash that names it in the section store.
    struct Found: Equatable, Sendable {
        let id: NoteID
        let heading: String?
        let text: String
        let hash: String

        var passage: AskPassage { AskPassage(id: id, heading: heading, text: text) }
    }

    /// A follow-up's search with the last two questions before it, so "when was it built?" keeps the
    /// words of the question it follows (M50.7).
    static func query(_ question: String, earlier: [String]) -> String {
        (earlier.suffix(2) + [question]).joined(separator: "\n")
    }

    struct Sources: Sendable {
        let sections: SectionStore
        let semantic: SemanticIndex?
        /// Every note listed, for the title list.
        let notes: [NoteID]
        /// The best hits and the notes one link away, with their links among them (M50.8).
        var neighbourhood: @Sendable ([NoteID]) async -> [NoteID: Set<NoteID>] = { _ in [:] }
        /// Every note listed with its properties and tags, for the question's dates and values (M50.8).
        var properties: @Sendable () async -> [(note: NoteID, properties: NoteProperties)] = { [] }
        /// A note's text as it is now. The index reads properties from the whole text, so a count reads
        /// each candidate again without its protected passages (M50.F2).
        var text: @Sendable (NoteID) async -> String? = { _ in nil }
    }

    /// A note's properties and tags from its text as it is now, its protected passages taken out.
    static func open(_ note: NoteID, from sources: Sources) async -> NoteProperties? {
        guard let text = await sources.text(note) else { return nil }
        return NoteProperties.read(AskPassages.withoutProtected(text))
    }

    /// "How many" answered from the index: the notes AI may read that hold every word of the question
    /// some note holds as a tag or a property's value, on any date the question names (M50.8).
    static func count(_ question: String, from sources: Sources) async -> String? {
        let filters = QuestionFilters(question)
        guard filters.counts else { return nil }
        // The index finds the candidates, and each that AI may read is checked again from its text as it is now.
        let candidates = await sources.properties().filter { entry in
            !filters.values(in: entry.properties).isEmpty || (!filters.dates.isEmpty && QuestionFilters.date(of: entry.properties).map(filters.matches) == true)
        }.map(\.note)
        let allowed = await sources.sections.holds(candidates)
        var all: [(note: NoteID, properties: NoteProperties)] = []
        for note in candidates where allowed.contains(note) {
            if let properties = await open(note, from: sources) { all.append((note, properties)) }
        }
        let wanted = filters.words.filter { word in all.contains { filters.values(in: $0.properties).contains(word) } }
        guard !wanted.isEmpty || !filters.dates.isEmpty else { return nil }
        let held = all.filter { entry in
            Set(wanted).isSubset(of: filters.values(in: entry.properties)) && (filters.dates.isEmpty || QuestionFilters.date(of: entry.properties).map(filters.matches) == true)
        }.map(\.note)
        let named = described(wanted, filters.dates)
        return "Counted from the index: \(held.count == 1 ? "1 note" : "\(held.count) notes") AI may read match \(named)."
    }

    private static func described(_ words: [String], _ dates: [String]) -> String {
        let parts = words + dates.map { $0.trimmingCharacters(in: CharacterSet(charactersIn: "-")) }
        return ListFormatter.localizedString(byJoining: parts)
    }

    /// One hop of links and backlinks from the best hits, by Personalized PageRank from them (M50.8,
    /// D42), the hits left out. A note the rules keep out is no node of the graph, so it neither joins
    /// nor carries a score from one note to another.
    static func expanded(seeds: [NoteID], neighbourhood: [NoteID: Set<NoteID>], allowed: Set<NoteID>) -> [NoteID] {
        var graph: [NoteID: Set<NoteID>] = [:]
        for (note, links) in neighbourhood where allowed.contains(note) { graph[note] = links.intersection(allowed) }
        let weights = Dictionary(uniqueKeysWithValues: seeds.enumerated().filter { allowed.contains($0.element) }.map { ($0.element, 1 / Double($0.offset + 1)) })
        let scores = PageRank.personalized(graph, seeds: weights)
        let hits = Set(seeds)
        return scores.filter { !hits.contains($0.key) && $0.value > 0 }.sorted { ($0.value, $1.key.relativePath) > ($1.value, $0.key.relativePath) }.map(\.key)
    }

    /// The section of `text` as it is now that matches a stored one: the same text, else the same
    /// heading, else none. A PDF page is not in the note's text, so it goes as stored (M50.F3).
    static func current(_ stored: (heading: String?, text: String, hash: String), in text: String) -> (heading: String?, text: String, hash: String)? {
        if stored.heading?.range(of: #", page \d+$"#, options: .regularExpression) != nil, !text.contains(stored.text) { return stored }
        let sections = AskPassages.sections(of: AskPassages.withoutProtected(text)).filter { !$0.text.isEmpty }
        if sections.contains(where: { $0.text == stored.text }) { return stored }
        guard let same = sections.first(where: { $0.heading == stored.heading }) else { return nil }
        return (same.heading, same.text, SectionStore.hash(same.text))
    }

    /// Notes whose title holds the most of the question's words, then the shortest title, then by path.
    static func titleMatches(_ question: String, in notes: [NoteID], limit: Int = 20) -> [NoteID] {
        let terms = AskPassages.terms(of: question)
        guard !terms.isEmpty else { return [] }
        let scored = notes.compactMap { note -> (note: NoteID, count: Int, length: Int)? in
            let title = SectionHeader.title(of: note).lowercased()
            let count = terms.filter { title.contains($0) }.count
            return count > 0 ? (note, count, title.count) : nil
        }
        return scored.sorted { ($1.count, $0.length, $0.note.relativePath) < ($0.count, $1.length, $1.note.relativePath) }.prefix(limit).map(\.note)
    }

    /// The section a note found without a keyword hit goes out with: the one meaning matched, or
    /// its first section that is not front matter.
    private static func section(of note: NoteID, heading: String?, in sections: SectionStore) async -> (heading: String?, text: String, hash: String)? {
        let stored = await sections.sections(of: note)
        if let heading, let match = stored.first(where: { $0.heading == heading }) { return (match.heading, match.text, match.hash) }
        let prose = stored.first { !$0.text.hasPrefix("---") && !$0.text.hasPrefix("+++") } ?? stored.first
        return prose.map { ($0.heading, $0.text, $0.hash) }
    }

    /// `inside` keeps the search to the notes it passes, such as a folder's (M50.10), and `excluding`
    /// leaves out notes an answer already had, for Search Harder.
    static func passages(for question: String, from sources: Sources, rules: AIWorkspace, room: Int, inside: (@Sendable (NoteID) -> Bool)? = nil, excluding: Set<NoteID> = [], read: @Sendable (NoteID) async -> String?) async -> [Found] {
        let wanted: (NoteID) -> Bool = { note in !excluding.contains(note) && inside?(note) != false }
        var best: [NoteID: SectionStore.Hit] = [:]
        var keyword: [NoteID] = []
        for hit in await sources.sections.search(question) {
            let id = NoteID(relativePath: hit.note)
            if best[id] == nil {
                best[id] = hit
                keyword.append(id)
            }
        }
        var headings: [NoteID: String] = [:]
        var meaning: [NoteID] = []
        for match in await sources.semantic?.nearest(question) ?? [] {
            meaning.append(match.note)
            if let heading = match.heading { headings[match.note] = heading }
        }
        let titles = titleMatches(question, in: sources.notes)
        let fused = Fusion.fuse([keyword, meaning, titles])
        // M50.8: the notes one link away from the five best fill the room the lists leave, so a linked
        // note never pushes a found one down. As a fused list it cost thematic questions a note.
        let seeds = Array(fused.prefix(5))
        let neighbourhood = await sources.neighbourhood(seeds)
        let allowed = await sources.sections.holds(Array(neighbourhood.keys))
        let listed = Set(fused)
        let linked = expanded(seeds: seeds, neighbourhood: neighbourhood, allowed: allowed).filter { !listed.contains($0) }
        var room = room
        var passages: [Found] = []
        for id in (fused + linked).filter(wanted) where room > 0 && passages.count < 8 {
            guard let text = await read(id), rules.refusal(note: id, text: text) == nil else { continue }
            let found: (heading: String?, text: String, hash: String)?
            if let hit = best[id] { found = (hit.heading, hit.text, hit.hash) } else { found = await section(of: id, heading: headings[id], in: sources.sections) }
            // M50.F3: what goes is the note's section as it is now, in case the store is a file event behind.
            guard let found, let chosen = current(found, in: text) else { continue }
            let cut = AskPassages.firstWords(of: chosen.text, min(600, room))
            room -= cut.split(whereSeparator: \.isWhitespace).count
            passages.append(Found(id: id, heading: chosen.heading, text: cut, hash: chosen.hash))
        }
        return passages
    }
}
