import Foundation
import OSLog

/// Text folded for case and diacritics, kept as UTF-8 bytes, with its unique words sorted
/// byte-wise in one buffer so a prefix lookup is a binary search over memcmp.
struct FoldedText: Sendable {
    let bytes: [UInt8]
    /// Each unique word followed by a zero byte, in byte order.
    private let wordBuffer: [UInt8]
    private let wordStarts: [Int32]

    init(_ raw: String) {
        let folded = Self.fold(raw)
        bytes = Array(folded.utf8)
        let words = Set(Self.words(in: folded)).map { Array($0.utf8) }.sorted { $0.lexicographicallyPrecedes($1) }
        var buffer: [UInt8] = []
        var starts: [Int32] = []
        starts.reserveCapacity(words.count)
        for word in words {
            starts.append(Int32(buffer.count))
            buffer += word
            buffer.append(0)
        }
        wordBuffer = buffer
        wordStarts = starts
    }

    var text: String { String(decoding: bytes, as: UTF8.self) }

    static func fold(_ raw: String) -> String {
        raw.folding(options: [.caseInsensitive, .diacriticInsensitive], locale: nil)
    }

    static func words(in folded: String) -> [String] {
        folded.components(separatedBy: CharacterSet.alphanumerics.inverted).filter { !$0.isEmpty }
    }

    /// Binary search for the first word at or after `prefix`, then a prefix check.
    func containsWord(withPrefix prefix: [UInt8]) -> Bool {
        wordBuffer.withUnsafeBufferPointer { buffer in
            prefix.withUnsafeBufferPointer { wanted in
                guard let base = buffer.baseAddress, let key = wanted.baseAddress else { return wanted.isEmpty }
                func compare(_ index: Int) -> Int32 {
                    let start = Int(wordStarts[index])
                    let end = index + 1 < wordStarts.count ? Int(wordStarts[index + 1]) - 1 : buffer.count - 1
                    let length = end - start
                    let shared = memcmp(base + start, key, min(length, wanted.count))
                    if shared != 0 { return shared }
                    return length < wanted.count ? -1 : 0
                }
                var low = 0, high = wordStarts.count
                while low < high {
                    let mid = (low + high) / 2
                    if compare(mid) < 0 { low = mid + 1 } else { high = mid }
                }
                return low < wordStarts.count && compare(low) == 0
            }
        }
    }

    func contains(_ phrase: [UInt8]) -> Bool {
        guard !phrase.isEmpty else { return true }
        return bytes.withUnsafeBytes { haystack in
            phrase.withUnsafeBytes { needle in
                memmem(haystack.baseAddress, haystack.count, needle.baseAddress, needle.count) != nil
            }
        }
    }

    func hasPrefix(_ prefix: [UInt8]) -> Bool {
        bytes.starts(with: prefix)
    }

    func matches(_ term: Query.Term) -> Bool {
        switch term {
        case .word(let word): containsWord(withPrefix: Array(word.utf8))
        case .phrase(let phrase): contains(Array(phrase.utf8))
        }
    }

    fileprivate func matches(_ term: Query.Term, bytes termBytes: [UInt8]) -> Bool {
        switch term {
        case .word: containsWord(withPrefix: termBytes)
        case .phrase: contains(termBytes)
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
    fileprivate let termBytes: [[UInt8]]
    fileprivate let normalizedBytes: [UInt8]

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
        termBytes = terms.map { Array($0.text.utf8) }
        normalizedBytes = Array(normalized.utf8)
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
    let pairs = zip(query.terms, query.termBytes)
    for (term, bytes) in pairs where !(note.title.matches(term, bytes: bytes) || note.folder.matches(term, bytes: bytes) || note.body.matches(term, bytes: bytes)) {
        return nil
    }
    if note.title.bytes == query.normalizedBytes { return .exactTitle }
    if note.title.hasPrefix(query.normalizedBytes) { return .titlePrefix }
    if pairs.allSatisfy({ note.title.matches($0, bytes: $1) }) { return .allInTitle }
    if pairs.allSatisfy({ note.headings.matches($0, bytes: $1) }) { return .inHeading }
    return .anywhere
}

/// The notes, kept in recency order, and the last query's matches. A query that extends the
/// previous one, as each typed key does, can only match a subset of its notes, so only those
/// are checked again.
struct SearchCore: Sendable {
    private(set) var notes: [NoteID: IndexedNote] = [:]
    private var generation = 0
    /// Most recently modified first, then by path. Rebuilt on the first search after a change.
    private var ordered: [IndexedNote] = []
    private var orderedGeneration = -1
    /// Indices into `ordered` of the last query's matches.
    private var last: (raw: String, generation: Int, matches: [Int])?

    init(notes: [IndexedNote] = []) {
        for note in notes { self.notes[note.meta.id] = note }
    }

    mutating func update(_ note: IndexedNote) {
        notes[note.meta.id] = note
        generation += 1
    }

    mutating func remove(_ id: NoteID) {
        notes[id] = nil
        generation += 1
    }

    /// Matching notes, best tier first, most recently modified first within a tier. An empty
    /// query lists every note, most recently modified first.
    mutating func search(_ raw: String) -> [NoteMeta] {
        if orderedGeneration != generation {
            ordered = notes.values.sorted { a, b in
                if a.meta.modified != b.meta.modified { return a.meta.modified > b.meta.modified }
                return a.meta.id.relativePath < b.meta.id.relativePath
            }
            orderedGeneration = generation
        }
        let query = Query(raw)
        let candidates: [Int]
        if let last, last.generation == generation, !last.raw.isEmpty, raw.hasPrefix(last.raw) {
            candidates = last.matches
        } else {
            candidates = Array(ordered.indices)
        }
        var tiers = [[Int]](repeating: [], count: 5)
        if query.terms.isEmpty {
            tiers[Tier.anywhere.rawValue] = candidates
        } else {
            for index in candidates {
                if let tier = rank(query: query, note: ordered[index]) { tiers[tier.rawValue].append(index) }
            }
        }
        let matches = tiers.flatMap { $0 }.sorted()
        last = (raw, generation, matches)
        return tiers.flatMap { $0.map { ordered[$0].meta } }
    }
}

/// Holds every note's folded text in memory and answers queries by scanning it.
actor NoteIndex {
    private var core = SearchCore()

    func update(_ meta: NoteMeta, text: String) {
        core.update(IndexedNote(meta: meta, text: text))
    }

    func remove(_ id: NoteID) {
        core.remove(id)
    }

    /// Reads and folds every note in a task group, off this actor, then stores the results. A note
    /// indexed before the build that the new scan no longer has leaves the index, so search never
    /// offers a note from another folder or one a setting stopped listing.
    func build(root: URL, notes metas: [NoteMeta]) async {
        let before = Set(core.notes.keys)
        let signposter = OSSignposter(subsystem: "com.tayler.margin", category: "index")
        let interval = signposter.beginInterval("index build", "\(metas.count) notes")
        defer { signposter.endInterval("index build", interval) }
        let built = await withTaskGroup(of: IndexedNote?.self, returning: [IndexedNote].self) { group in
            for meta in metas {
                group.addTask {
                    guard let data = try? Data(contentsOf: root.appendingPathComponent(meta.id.relativePath)) else {
                        return meta.isPlaceholder ? IndexedNote(meta: meta, text: "") : nil
                    }
                    return IndexedNote(meta: meta, text: TextCodec.decode(data).text)
                }
            }
            var built: [IndexedNote] = []
            built.reserveCapacity(metas.count)
            for await note in group { if let note { built.append(note) } }
            return built
        }
        for note in built { core.update(note) }
        for id in before.subtracting(metas.map(\.id)) { core.remove(id) }
    }

    var count: Int { core.notes.count }

    /// Every note the index holds, so a test can compare it with the disk.
    var ids: Set<NoteID> { Set(core.notes.keys) }

    /// The indexed notes, so the perf test can drive a SearchCore without the actor hop.
    var snapshot: [IndexedNote] { Array(core.notes.values) }

    func search(_ raw: String) -> [NoteMeta] {
        core.search(raw)
    }
}
