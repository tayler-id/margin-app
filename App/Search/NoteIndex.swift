import Foundation

/// Text folded for case and diacritics, with its sorted unique words for prefix lookups.
struct FoldedText: Sendable {
    let text: String
    let words: [String]

    init(_ raw: String) {
        text = Self.fold(raw)
        words = Array(Set(Self.words(in: text))).sorted()
    }

    static func fold(_ raw: String) -> String {
        raw.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
    }

    static func words(in folded: String) -> [String] {
        folded.components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }
    }

    /// Binary search for the first word at or after `prefix`, then a prefix check.
    func containsWord(withPrefix prefix: String) -> Bool {
        var low = 0, high = words.count
        while low < high {
            let mid = (low + high) / 2
            if words[mid] < prefix { low = mid + 1 } else { high = mid }
        }
        return low < words.count && words[low].hasPrefix(prefix)
    }

    func matches(_ term: Query.Term) -> Bool {
        switch term {
        case .word(let word): containsWord(withPrefix: word)
        case .phrase(let phrase): text.contains(phrase)
        }
    }
}

/// A search query: words that each match the start of a word, and quoted phrases that match
/// as written. Both ignore case and diacritics.
struct Query: Sendable {
    enum Term: Equatable, Sendable {
        case word(String)
        case phrase(String)

        var text: String {
            switch self {
            case .word(let text), .phrase(let text): text
            }
        }
    }

    let terms: [Term]
    /// The terms joined by single spaces, compared with titles for the two title tiers.
    let normalized: String

    init(_ raw: String) {
        var terms: [Term] = []
        var current = ""
        var inPhrase = false
        func flush() {
            let folded = FoldedText.fold(current)
            if inPhrase {
                let phrase = FoldedText.words(in: folded).joined(separator: " ")
                if !phrase.isEmpty { terms.append(.phrase(phrase)) }
            } else {
                terms += FoldedText.words(in: folded).map(Term.word)
            }
            current = ""
        }
        for character in raw {
            if character == "\"" {
                flush()
                inPhrase.toggle()
            } else if character.isWhitespace && !inPhrase {
                flush()
            } else {
                current.append(character)
            }
        }
        flush()
        self.terms = terms
        normalized = terms.map(\.text).joined(separator: " ")
    }
}

struct IndexedNote: Sendable {
    let meta: NoteMeta
    let title: FoldedText
    let folder: FoldedText
    let headings: FoldedText
    let body: FoldedText

    init(meta: NoteMeta, text: String) {
        self.meta = meta
        title = FoldedText(meta.title)
        folder = FoldedText(meta.folder)
        headings = FoldedText(Self.headings(in: text).joined(separator: "\n"))
        body = FoldedText(text)
    }

    /// ATX heading text outside fenced code blocks.
    static func headings(in text: String) -> [String] {
        var headings: [String] = []
        var fence: Substring?
        for line in text.split(separator: "\n", omittingEmptySubsequences: false) {
            let trimmed = line.drop { $0 == " " }
            if let open = fence {
                if trimmed.hasPrefix(open) { fence = nil }
                continue
            }
            if trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") {
                fence = trimmed.prefix(3)
                continue
            }
            let hashes = trimmed.prefix { $0 == "#" }
            let rest = trimmed.dropFirst(hashes.count)
            if (1...6).contains(hashes.count), rest.isEmpty || rest.first == " " || rest.first == "\t" {
                headings.append(String(rest))
            }
        }
        return headings
    }
}

enum Tier: Int, Comparable, Sendable {
    case exactTitle, titlePrefix, allInTitle, inHeading, anywhere

    static func < (a: Tier, b: Tier) -> Bool { a.rawValue < b.rawValue }
}

/// Where a note ranks for a query, or nil when some term matches nowhere in its title, folder
/// or text.
func rank(query: Query, note: IndexedNote) -> Tier? {
    let searched = [note.title, note.folder, note.body]
    guard query.terms.allSatisfy({ term in searched.contains { $0.matches(term) } }) else { return nil }
    if note.title.text == query.normalized { return .exactTitle }
    if note.title.text.hasPrefix(query.normalized) { return .titlePrefix }
    if query.terms.allSatisfy(note.title.matches) { return .allInTitle }
    if query.terms.allSatisfy(note.headings.matches) { return .inHeading }
    return .anywhere
}

/// Holds every note's folded text in memory and answers queries by scanning it.
actor NoteIndex {
    private var notes: [NoteID: IndexedNote] = [:]

    func update(_ meta: NoteMeta, text: String) {
        notes[meta.id] = IndexedNote(meta: meta, text: text)
    }

    func remove(_ id: NoteID) {
        notes[id] = nil
    }

    /// Matching notes, best tier first, most recently modified first within a tier. An empty
    /// query lists every note, most recently modified first.
    func search(_ raw: String) -> [NoteMeta] {
        let query = Query(raw)
        let ranked: [(meta: NoteMeta, tier: Tier)] = query.terms.isEmpty
            ? notes.values.map { ($0.meta, .anywhere) }
            : notes.values.compactMap { note in rank(query: query, note: note).map { (note.meta, $0) } }
        return ranked.sorted { a, b in
            if a.tier != b.tier { return a.tier < b.tier }
            if a.meta.modified != b.meta.modified { return a.meta.modified > b.meta.modified }
            return a.meta.id.relativePath < b.meta.id.relativePath
        }.map(\.meta)
    }
}
