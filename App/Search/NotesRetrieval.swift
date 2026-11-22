import Foundation

/// The passages a question points at across the folder (M50.4 to M50.6): BM25 over the section
/// store, Find by meaning's vectors when it is on, and the notes whose titles hold the question's
/// words, fused by reciprocal rank, one best section a note, each note's rules checked again
/// against its text as it is now.
enum NotesRetrieval {
    struct Sources: Sendable {
        let sections: SectionStore
        let semantic: SemanticIndex?
        /// Every note listed, for the title list.
        let notes: [NoteID]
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
    private static func section(of note: NoteID, heading: String?, in sections: SectionStore) async -> (heading: String?, text: String)? {
        let stored = await sections.sections(of: note)
        if let heading, let match = stored.first(where: { $0.heading == heading }) { return (match.heading, match.text) }
        let prose = stored.first { !$0.text.hasPrefix("---") && !$0.text.hasPrefix("+++") } ?? stored.first
        return prose.map { ($0.heading, $0.text) }
    }

    static func passages(for question: String, from sources: Sources, rules: AIWorkspace, room: Int, read: @Sendable (NoteID) async -> String?) async -> [AskPassage] {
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
        var room = room
        var passages: [AskPassage] = []
        for id in Fusion.fuse([keyword, meaning, titles]) where room > 0 && passages.count < 8 {
            guard let text = await read(id), rules.refusal(note: id, text: text) == nil else { continue }
            let chosen: (heading: String?, text: String)?
            if let hit = best[id] { chosen = (hit.heading, hit.text) } else { chosen = await section(of: id, heading: headings[id], in: sources.sections) }
            guard let chosen else { continue }
            let cut = AskPassages.firstWords(of: chosen.text, min(600, room))
            room -= cut.split(whereSeparator: \.isWhitespace).count
            passages.append(AskPassage(id: id, heading: chosen.heading, text: cut))
        }
        return passages
    }
}
