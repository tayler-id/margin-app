import CryptoKit
import Foundation
import NaturalLanguage

/// Turns text into a unit vector. Tests pass their own, so no model loads in a test.
protocol TextEmbedder: Sendable {
    func vector(for text: String) throws -> [Float]
}

/// Apple's on-device model, loaded on first use. `spikes/semantic` measured it at about 16 MB
/// and 20 ms a note. It reads only the first 256 tokens of what it is given.
final class ContextualEmbedder: TextEmbedder, @unchecked Sendable {
    private let lock = NSLock()
    private var model: NLContextualEmbedding?

    private struct Unavailable: Error {}

    private func loaded() throws -> NLContextualEmbedding {
        if let model { return model }
        guard let made = NLContextualEmbedding(language: .english), made.hasAvailableAssets else { throw Unavailable() }
        try made.load()
        model = made
        return made
    }

    func vector(for text: String) throws -> [Float] {
        try lock.withLock {
            let model = try loaded()
            // Each result holds its buffers until the pool drains, which cost 150 MB over 500 notes in the spike.
            return try autoreleasepool {
                let result = try model.embeddingResult(for: text, language: .english)
                var sum = [Double](repeating: 0, count: model.dimension)
                var tokens = 0.0
                result.enumerateTokenVectors(in: text.startIndex..<text.endIndex) { vector, _ in
                    for (at, value) in vector.enumerated() { sum[at] += value }
                    tokens += 1
                    return true
                }
                let mean = sum.map { Float($0 / max(tokens, 1)) }
                let length = sqrt(mean.reduce(0) { $0 + $1 * $1 })
                return length == 0 ? mean : mean.map { $0 / length }
            }
        }
    }
}

/// Finds notes by meaning rather than by their words (SPEC "Search"). Each section of a note gets
/// one vector, kept with the hash of the note's text, so unchanged notes cost nothing next time.
actor SemanticIndex {
    struct Match: Equatable, Sendable {
        let note: NoteID
        let snippet: String
    }

    /// A note close to the section at the caret (M41.2), at its closest passage. The heading is
    /// the passage's own when it is second level or deeper, since a first-level one titles the note.
    struct Related: Equatable, Sendable {
        let note: NoteID
        let heading: String?
        let snippet: String
    }

    private struct Passage: Codable {
        let snippet: String
        /// Empty when the passage links its note rather than a heading. A file saved before M41.2
        /// has no headings, fails to decode, and is built again.
        let heading: String
        let vector: [Float]
    }

    private struct Entry: Codable {
        let hash: String
        let passages: [Passage]
    }

    private static let sectionsPerNote = 16

    private let embedder: any TextEmbedder
    private let file: URL?
    private var entries: [NoteID: Entry] = [:]

    init(embedder: any TextEmbedder, file: URL?) {
        self.embedder = embedder
        self.file = file
    }

    var count: Int { entries.values.reduce(0) { $0 + $1.passages.count } }

    /// Goes before each note's hash, so an entry saved by an earlier format is embedded again.
    /// 2 is M41.F2's plain passages, 3 M50.5's headers.
    private static let format = "3"

    private static func hash(_ text: String) -> String {
        format + ":" + SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
    }

    /// A section with the marks each line opens with taken off: quote marks, a callout's label,
    /// a list marker and a task box, and code fences emptied, so a passage reads as prose (M41.F2).
    static func plain(_ section: String) -> String {
        section.split(separator: "\n", omittingEmptySubsequences: false).map { raw -> String in
            var line = Substring(raw.trimmingCharacters(in: .whitespaces))
            if line.hasPrefix("```") || line.hasPrefix("~~~") { return "" }
            while line.first == ">" { line = line.dropFirst().drop { $0 == " " } }
            if let callout = line.prefixMatch(of: /\[![A-Za-z-]+\][+-]?\s*/) { line = line[callout.range.upperBound...] }
            if let marker = line.prefixMatch(of: /(?:[-*+]|\d{1,9}[.)])\s+/) { line = line[marker.range.upperBound...] }
            if let box = line.prefixMatch(of: /\[[ xX]\]\s+/) { line = line[box.range.upperBound...] }
            return String(line)
        }.joined(separator: "\n")
    }

    /// A change's add.
    func add(_ note: NoteID, text: String) {
        changed.insert(note)
        insert(note, text: text)
    }

    private func insert(_ note: NoteID, text: String) {
        let hash = Self.hash(text)
        guard entries[note]?.hash != hash else { return }
        let open = AskPassages.withoutProtected(text)
        let all = AskPassages.sections(of: open)
        let headers = SectionHeader.headers(of: all, title: SectionHeader.title(of: note), properties: NoteProperties.read(open))
        let sections = zip(all, headers).filter { !$0.0.text.isEmpty }.prefix(Self.sectionsPerNote)
        var passages: [Passage] = []
        for (section, header) in sections {
            // M50.5: the header gives the vector the title, headings and tags the section sits under.
            guard let snippet = Snippet.make(body: Self.plain(section.text), query: "")?.text, !snippet.isEmpty, let vector = try? embedder.vector(for: header + "\n\n" + section.text) else { continue }
            let level = section.text.prefix { $0 == "#" }.count
            passages.append(Passage(snippet: snippet, heading: level >= 2 ? section.heading ?? "" : "", vector: vector))
        }
        entries[note] = passages.isEmpty ? nil : Entry(hash: hash, passages: passages)
    }

    /// Notes a change wrote while a build was reading, which the build leaves as the change put them (M50.F3).
    private var changed: Set<NoteID> = []

    func beginBuild() {
        changed = []
    }

    /// A build's add, which a change since the build began overrules.
    func add(_ note: NoteID, text: String, fromBuild: Bool) {
        guard !fromBuild || !changed.contains(note) else { return }
        insert(note, text: text)
    }

    func remove(_ note: NoteID) {
        changed.insert(note)
        entries[note] = nil
    }

    /// Drops what a saved index still holds for notes gone or kept out since it was written.
    func keep(only notes: Set<NoteID>) {
        entries = entries.filter { notes.contains($0.key) }
    }

    private static func closeness(_ a: [Float], _ b: [Float]) -> Float {
        zip(a, b).reduce(0) { $0 + $1.0 * $1.1 }
    }

    /// Each note's closest passage to the query, closest first.
    private func closest(_ query: String, limit: Int) -> [(note: NoteID, passage: Passage)] {
        guard let vector = try? embedder.vector(for: query) else { return [] }
        let best = entries.compactMap { note, entry -> (note: NoteID, passage: Passage, score: Float)? in
            let scored = entry.passages.map { (passage: $0, score: Self.closeness(vector, $0.vector)) }
            return scored.max { $0.score < $1.score }.map { (note, $0.passage, $0.score) }
        }
        return best.sorted { ($0.score, $1.note.relativePath) > ($1.score, $0.note.relativePath) }.prefix(limit).map { ($0.note, $0.passage) }
    }

    /// The notes nearest the query, each at its best passage.
    func search(_ query: String, limit: Int = 20) -> [Match] {
        closest(query, limit: limit).map { Match(note: $0.note, snippet: $0.passage.snippet) }
    }

    /// The notes nearest the query with the heading of each one's closest passage, nil when that
    /// passage is a note's first-level section, for the fused search (M50.6).
    func nearest(_ query: String, limit: Int = 20) -> [(note: NoteID, heading: String?)] {
        closest(query, limit: limit).map { ($0.note, $0.passage.heading.isEmpty ? nil : $0.passage.heading) }
    }

    /// The notes whose passages lie closest to `section`, each at its closest passage, closest
    /// first. `keep` runs from the closest down until `limit` notes pass it.
    func related(to section: String, leavingOut: Set<NoteID>, limit: Int = 5, keeping keep: @Sendable (NoteID) -> Bool = { _ in true }) -> [Related] {
        guard !entries.isEmpty, let vector = try? embedder.vector(for: AskPassages.withoutProtected(section)) else { return [] }
        let best = entries.compactMap { note, entry -> (related: Related, score: Float)? in
            guard !leavingOut.contains(note) else { return nil }
            let scored = entry.passages.map { (passage: $0, score: Self.closeness(vector, $0.vector)) }
            return scored.max { $0.score < $1.score }.map { (Related(note: note, heading: $0.passage.heading.isEmpty ? nil : $0.passage.heading, snippet: $0.passage.snippet), $0.score) }
        }
        var kept: [Related] = []
        for candidate in best.sorted(by: { ($0.score, $1.related.note.relativePath) > ($1.score, $0.related.note.relativePath) }) where kept.count < limit {
            if keep(candidate.related.note) { kept.append(candidate.related) }
        }
        return kept
    }

    func save() {
        guard let file, let data = try? PropertyListEncoder().encode(entries.reduce(into: [String: Entry]()) { $0[$1.key.relativePath] = $1.value }) else { return }
        try? FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try? data.write(to: file, options: .atomic)
    }

    func load() {
        guard let file, let data = try? Data(contentsOf: file), let saved = try? PropertyListDecoder().decode([String: Entry].self, from: data) else { return }
        entries = saved.reduce(into: [:]) { $0[NoteID(relativePath: $1.key)] = $1.value }
    }

    func clear() {
        entries = [:]
        if let file { try? FileManager.default.removeItem(at: file) }
    }
}
