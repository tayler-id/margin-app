import Foundation
import OSLog

/// Text folded for case and diacritics, kept as UTF-8 bytes, with its unique words sorted
/// byte-wise in one buffer so a prefix lookup is a binary search over memcmp.
struct FoldedText: Sendable {
    /// The folded text. A built index's texts all slice one memory-mapped file, see `Packer`.
    let bytes: Data
    /// Each unique word followed by a zero byte, in byte order.
    private let wordBuffer: Data
    /// Where each word starts in `wordBuffer`, as native Int32s.
    private let wordStarts: Data

    init(_ raw: String) {
        let folded = Self.fold(raw)
        bytes = Data(folded.utf8)
        let words = Set(Self.words(in: folded)).map { Array($0.utf8) }.sorted { $0.lexicographicallyPrecedes($1) }
        var buffer: [UInt8] = []
        var starts: [Int32] = []
        starts.reserveCapacity(words.count)
        for word in words {
            starts.append(Int32(buffer.count))
            buffer += word
            buffer.append(0)
        }
        wordBuffer = Data(buffer)
        wordStarts = starts.withUnsafeBytes { Data($0) }
    }

    private init(bytes: Data, wordBuffer: Data, wordStarts: Data) {
        self.bytes = bytes
        self.wordBuffer = wordBuffer
        self.wordStarts = wordStarts
    }

    /// Writes folded texts one after another to a temporary file, maps it and deletes its name, so
    /// a built index sits in clean pages the system can drop and read back, which do not count
    /// against Margin's memory. Thousands of small arrays held the same text in dirty memory, and
    /// the heap kept their pages after they were freed (M12.1). Without a file it keeps the bytes
    /// in memory.
    final class Packer {
        private let file: URL?
        private var handle: FileHandle?
        private var written = 0
        private var pending = Data()
        private var ranges: [(bytes: Range<Int>, words: Range<Int>, starts: Range<Int>)] = []

        init(inMemory: Bool = false) {
            let file = FileManager.default.temporaryDirectory.appendingPathComponent("Margin index \(UUID().uuidString)")
            if !inMemory, FileManager.default.createFile(atPath: file.path, contents: nil), let handle = try? FileHandle(forWritingTo: file) {
                self.file = file
                self.handle = handle
            } else {
                try? FileManager.default.removeItem(at: file)
                self.file = nil
            }
        }

        deinit {
            try? handle?.close()
            if let file { try? FileManager.default.removeItem(at: file) }
        }

        private var offset: Int { written + pending.count }

        func append(_ text: FoldedText) {
            let b = offset
            pending.append(text.bytes)
            let w = offset
            pending.append(text.wordBuffer)
            pending.append(contentsOf: repeatElement(0, count: (4 - offset % 4) % 4))
            let s = offset
            pending.append(text.wordStarts)
            ranges.append((b..<b + text.bytes.count, w..<w + text.wordBuffer.count, s..<s + text.wordStarts.count))
            if pending.count >= 1 << 20 { flush() }
        }

        private func flush() {
            guard let handle, !pending.isEmpty else { return }
            do {
                try handle.write(contentsOf: pending)
                written += pending.count
                pending.removeAll(keepingCapacity: true)
            } catch {
                self.handle = nil
            }
        }

        /// The texts, in the order they were appended, or nil when the file broke partway, so the
        /// caller can read the notes again into memory.
        func finish() -> [FoldedText]? {
            flush()
            let storage: Data
            if let file {
                guard let handle, pending.isEmpty else { return nil }
                try? handle.close()
                self.handle = nil
                guard let mapped = try? Data(contentsOf: file, options: .alwaysMapped), mapped.count == written else { return nil }
                try? FileManager.default.removeItem(at: file)
                storage = mapped
            } else {
                storage = pending
            }
            return ranges.map { FoldedText(bytes: storage[$0.bytes], wordBuffer: storage[$0.words], wordStarts: storage[$0.starts]) }
        }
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
        wordBuffer.withUnsafeBytes { buffer in
            wordStarts.withUnsafeBytes { starts in
                prefix.withUnsafeBufferPointer { wanted in
                    guard let base = buffer.baseAddress, let key = wanted.baseAddress else { return wanted.isEmpty }
                    let count = starts.count / 4
                    func begin(_ index: Int) -> Int { Int(starts.loadUnaligned(fromByteOffset: 4 * index, as: Int32.self)) }
                    func compare(_ index: Int) -> Int32 {
                        let start = begin(index)
                        let end = index + 1 < count ? begin(index + 1) - 1 : buffer.count - 1
                        let length = end - start
                        let shared = memcmp(base + start, key, min(length, wanted.count))
                        if shared != 0 { return shared }
                        return length < wanted.count ? -1 : 0
                    }
                    var low = 0, high = count
                    while low < high {
                        let mid = (low + high) / 2
                        if compare(mid) < 0 { low = mid + 1 } else { high = mid }
                    }
                    return low < count && compare(low) == 0
                }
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

    /// Whether the pattern matches the folded text. With a deadline it stops once the deadline
    /// passes, reporting no match, since ICU calls back during a long match only when asked.
    func matches(_ pattern: NSRegularExpression, before deadline: ContinuousClock.Instant?) -> Bool {
        let text = self.text
        var found = false
        var calls = 0
        pattern.enumerateMatches(in: text, options: deadline == nil ? [] : .reportProgress, range: NSRange(text.startIndex..., in: text)) { result, _, stop in
            if result != nil {
                found = true
                stop.pointee = true
            } else if let deadline {
                // ICU calls back at each position, and reading the clock on every call made a
                // search of the corpus five times slower than the match itself (M24.191).
                calls &+= 1
                if calls & 1023 == 0, ContinuousClock.now >= deadline { stop.pointee = true }
            }
        }
        return found
    }
}

/// A search query: words that each match the start of a word, quoted phrases that match as
/// written, and patterns between slashes that match anywhere (M24.191). All ignore case and
/// diacritics.
struct Query: Sendable {
    enum Term: Equatable, Sendable {
        case word(String)
        case phrase(String)
        /// The source between the slashes, folded for diacritics alone, since folding case
        /// would read \D as \d.
        case pattern(String)

        var text: String {
            switch self {
            case .word(let text), .phrase(let text), .pattern(let text): text
            }
        }

        var isPattern: Bool {
            if case .pattern = self { true } else { false }
        }
    }

    /// `tag:work` or `status:draft` (M28.8), each value folded as search folds text,
    /// `modified:` or `created:` with the days a date covers, from `from` up to `to` (M24.21), or
    /// `kind:` with what a note holds (M24.211).
    enum Filter: Equatable, Sendable {
        case tag(String)
        case property(key: String, value: String)
        case date(DateField, from: Date?, to: Date?)
        case kind(Kind)
    }

    /// What `kind:` asks a note to hold (M24.211), from the words Bear's search help uses.
    enum Kind: Equatable, Sendable {
        case images, files, attachments, tasks, todo, done, code, links

        init?(word: String) {
            switch word.lowercased() {
            case "image", "images": self = .images
            case "file", "files": self = .files
            case "attachment", "attachments": self = .attachments
            case "task", "tasks": self = .tasks
            case "todo", "todos": self = .todo
            case "done": self = .done
            case "code": self = .code
            case "link", "links", "wikilink", "wikilinks": self = .links
            default: return nil
            }
        }

        func holds(_ kinds: NoteKinds) -> Bool {
            switch self {
            case .images: kinds.contains(.images)
            case .files: kinds.contains(.files)
            case .attachments: !kinds.isDisjoint(with: [.images, .files])
            case .tasks: kinds.contains(.tasks)
            case .todo: kinds.contains(.openTasks)
            case .done: kinds.contains(.tasks) && !kinds.contains(.openTasks)
            case .code: kinds.contains(.code)
            case .links: kinds.contains(.links)
            }
        }
    }

    enum DateField: String, Equatable, Sendable {
        case modified, created
    }

    let terms: [Term]
    let filters: [Filter]
    /// The words and phrases joined by single spaces, compared with titles for the two title tiers.
    let normalized: String
    /// A query that starts with # matches headings alone (M16.4). Tags filter as `tag:`.
    let headingsOnly: Bool
    /// Each term's pattern, compiled to match folded text, and nil for a word or a phrase.
    let patterns: [Pattern?]
    let problem: SearchProblem?
    /// The calendar a date filter's days and a front matter date are read in.
    let calendar: Calendar
    fileprivate let termBytes: [[UInt8]]
    fileprivate let normalizedBytes: [UInt8]

    /// `keys` holds each property name some note has. `name:value` filters when the name is `tag` or
    /// one of them, so `http://x` and `10:30` stay text. A quoted value keeps its spaces.
    init(_ raw: String, keys: Set<String> = [], now: Date = Date(), calendar: Calendar = .current) {
        var terms: [Term] = []
        var filters: [Filter] = []
        var current = ""
        var inPhrase = false
        var phraseKey: String?
        var pattern: String?
        var escaped = false
        func known(_ key: Substring) -> String? {
            guard let first = key.first, first.isLetter || first == "_", key.allSatisfy({ $0.isLetter || $0.isNumber || $0 == "_" || $0 == "-" }) else { return nil }
            if key.lowercased() == "tag" { return "tag" }
            return keys.contains(String(key)) ? String(key) : keys.first { $0.caseInsensitiveCompare(key) == .orderedSame }
        }
        func filter(_ key: String, _ value: String) {
            var folded = FoldedText.fold(value).trimmingCharacters(in: .whitespaces)
            if key == "tag", folded.hasPrefix("#") { folded.removeFirst() }
            guard !folded.isEmpty else { return }
            filters.append(key == "tag" ? .tag(folded) : .property(key: key, value: folded))
        }
        func flush() {
            defer { current = "" }
            if !inPhrase, let colon = current.firstIndex(of: ":"), let field = DateField(rawValue: current[..<colon].lowercased()),
               let span = Self.span(String(current[current.index(after: colon)...]), now: now, calendar: calendar) {
                filters.append(.date(field, from: span.from, to: span.to))
                return
            }
            if !inPhrase, let colon = current.firstIndex(of: ":"), current[..<colon].lowercased() == "kind", let kind = Kind(word: String(current[current.index(after: colon)...])) {
                filters.append(.kind(kind))
                return
            }
            if let key = phraseKey {
                filter(key, current)
                phraseKey = nil
                return
            }
            if !inPhrase, let colon = current.firstIndex(of: ":"), let key = known(current[..<colon]) {
                filter(key, String(current[current.index(after: colon)...]))
                return
            }
            let folded = FoldedText.fold(current)
            if inPhrase {
                let phrase = FoldedText.words(in: folded).joined(separator: " ")
                if !phrase.isEmpty { terms.append(.phrase(phrase)) }
            } else {
                terms += FoldedText.words(in: folded).map(Term.word)
            }
        }
        for character in raw {
            if var source = pattern {
                if character == "/", !escaped {
                    if !source.isEmpty { terms.append(.pattern(source.folding(options: .diacriticInsensitive, locale: nil))) }
                    pattern = nil
                } else {
                    escaped = character == "\\" && !escaped
                    source.append(character)
                    pattern = source
                }
            } else if character == "/", current.isEmpty, !inPhrase {
                pattern = ""
                escaped = false
            } else if character == "\"" {
                if !inPhrase, current.hasSuffix(":"), let key = known(current.dropLast()) {
                    phraseKey = key
                    current = ""
                } else {
                    flush()
                }
                inPhrase.toggle()
            } else if character.isWhitespace && !inPhrase {
                flush()
            } else {
                current.append(character)
            }
        }
        if let source = pattern { current = "/" + source }
        flush()
        self.terms = terms
        self.filters = filters
        headingsOnly = raw.drop { $0.isWhitespace }.first == "#"
        normalized = terms.filter { !$0.isPattern }.map(\.text).joined(separator: " ")
        termBytes = terms.map { Array($0.text.utf8) }
        patterns = terms.map { term in
            guard case .pattern(let source) = term else { return nil }
            return (try? NSRegularExpression(pattern: source, options: [.caseInsensitive, .anchorsMatchLines])).map(Pattern.init)
        }
        problem = zip(terms, patterns).contains { $0.isPattern && $1 == nil } ? .invalidPattern : nil
        normalizedBytes = Array(normalized.utf8)
        self.calendar = calendar
    }

    /// The days a date filter's value covers, or nil when the value is not a date: one date, a
    /// date after <, <=, > or >=, or two dates joined by `..`, as Bear's @date reads them.
    static func span(_ value: String, now: Date, calendar: Calendar) -> (from: Date?, to: Date?)? {
        if let dots = value.range(of: "..") {
            guard let first = days(String(value[..<dots.lowerBound]), now: now, calendar: calendar),
                  let last = days(String(value[dots.upperBound...]), now: now, calendar: calendar), first.start < last.end else { return nil }
            return (first.start, last.end)
        }
        for sign in ["<=", ">=", "<", ">"] where value.hasPrefix(sign) {
            guard let named = days(String(value.dropFirst(sign.count)), now: now, calendar: calendar) else { return nil }
            switch sign {
            case "<": return (nil, named.start)
            case "<=": return (nil, named.end)
            case ">": return (named.end, nil)
            default: return (named.start, nil)
            }
        }
        return days(value, now: now, calendar: calendar).map { ($0.start, $0.end) }
    }

    /// The days one date names, from the start of the first to the start of the day after the
    /// last: a day, a month or a year written as numbers, today, yesterday, or the last N days.
    private static func days(_ text: String, now: Date, calendar: Calendar) -> (start: Date, end: Date)? {
        let today = calendar.startOfDay(for: now)
        func moved(_ count: Int, _ unit: Calendar.Component, from date: Date) -> Date? { calendar.date(byAdding: unit, value: count, to: date) }
        switch text.lowercased() {
        case "today": return moved(1, .day, from: today).map { (today, $0) }
        case "yesterday": return moved(-1, .day, from: today).map { ($0, today) }
        default: break
        }
        if let last = text.wholeMatch(of: /(\d{1,4})d/), let count = Int(last.1), count >= 1 {
            guard let start = moved(1 - count, .day, from: today), let end = moved(1, .day, from: today) else { return nil }
            return (start, end)
        }
        guard let written = text.wholeMatch(of: /(\d{4})(?:-(\d{2})(?:-(\d{2}))?)?/), let year = Int(written.1) else { return nil }
        let month = written.2.flatMap { Int($0) }
        let day = written.3.flatMap { Int($0) }
        let wanted = DateComponents(year: year, month: month ?? 1, day: day ?? 1)
        // The calendar rolls 2026-02-30 over to March, which is not the day written.
        guard let start = calendar.date(from: wanted), calendar.dateComponents([.year, .month, .day], from: start) == wanted else { return nil }
        return moved(1, day != nil ? .day : month != nil ? .month : .year, from: start).map { (start, $0) }
    }
}

extension Query {
    /// A compiled pattern. NSRegularExpression is immutable, and Apple documents it as safe to use
    /// from many threads at once, which a search across the cores does.
    struct Pattern: @unchecked Sendable {
        let regex: NSRegularExpression
    }

    var hasPattern: Bool { terms.contains(where: \.isPattern) }

    /// Whether the term at `index` matches the folded text.
    func holds(_ index: Int, in text: FoldedText, before deadline: ContinuousClock.Instant? = nil) -> Bool {
        if let pattern = patterns[index] { return text.matches(pattern.regex, before: deadline) }
        switch terms[index] {
        case .word: return text.containsWord(withPrefix: termBytes[index])
        case .phrase: return text.contains(termBytes[index])
        case .pattern: return false
        }
    }

    /// Whether every term matches the folded text.
    func allHold(in text: FoldedText) -> Bool {
        terms.indices.allSatisfy { holds($0, in: text) }
    }
}

extension Query {
    /// Whether a note's properties and tags pass every filter. A tag matches itself and the tags
    /// under it, and a list property matches when any of its items does.
    func admits(_ note: NoteProperties, modified: Date? = nil, created: Date? = nil, kinds: NoteKinds = []) -> Bool {
        filters.allSatisfy { filter in
            switch filter {
            case .tag(let tag):
                return note.tags.contains { name in
                    let folded = FoldedText.fold(name)
                    return folded == tag || folded.hasPrefix(tag + "/")
                }
            case .property(let key, let value):
                guard let held = note.properties[key] else { return false }
                return Self.texts(held).contains { FoldedText.fold($0) == value }
            case .kind(let kind):
                return kind.holds(kinds)
            case .date(let field, let from, let to):
                guard let date = day(note.properties[field.rawValue]) ?? (field == .modified ? modified : created) else { return false }
                return (from.map { date >= $0 } ?? true) && (to.map { date < $0 } ?? true)
            }
        }
    }

    /// The start of the day a front matter date names, such as 2026-11-13 or 2026-11-13T10:00.
    private func day(_ value: PropertyValue?) -> Date? {
        let text: String
        switch value {
        case .date(let written)?, .text(let written)?: text = written
        default: return nil
        }
        guard let written = text.prefixMatch(of: /(\d{4})-(\d{2})-(\d{2})/),
              let year = Int(written.1), let month = Int(written.2), let day = Int(written.3) else { return nil }
        let wanted = DateComponents(year: year, month: month, day: day)
        guard let start = calendar.date(from: wanted), calendar.dateComponents([.year, .month, .day], from: start) == wanted else { return nil }
        return start
    }

    private static func texts(_ value: PropertyValue) -> [String] {
        switch value {
        case .text(let text), .date(let text): [text]
        case .number(let number): [number.rounded() == number && abs(number) < 1e15 ? String(Int64(number)) : String(number)]
        case .bool(let flag): [flag ? "true" : "false"]
        case .list(let items): items.flatMap(texts)
        }
    }
}

/// Why a search found nothing, said in the list's empty row (M24.191).
enum SearchProblem: Equatable, Sendable {
    case invalidPattern, patternTooSlow

    var words: String {
        switch self {
        case .invalidPattern: "Invalid pattern"
        case .patternTooSlow: "Pattern took too long"
        }
    }
}

struct SearchAnswer: Equatable, Sendable {
    var notes: [NoteMeta]
    var problem: SearchProblem?
}

struct IndexedNote: Sendable {
    let meta: NoteMeta
    let title: FoldedText
    let folder: FoldedText
    let headings: FoldedText
    let body: FoldedText
    /// Front matter keys and tags, read once here so a base needs no second pass over the folder.
    let properties: NoteProperties
    let kinds: NoteKinds

    init(meta: NoteMeta, text: String) {
        self.meta = meta
        title = FoldedText(meta.title)
        folder = FoldedText(meta.folder)
        headings = FoldedText(Self.headings(in: text).joined(separator: "\n"))
        body = FoldedText(text)
        properties = NoteProperties.read(text)
        kinds = NoteKinds(text: text)
    }

    /// Packs notes one at a time as they are read, so their own small arrays are freed as they
    /// go instead of all living until the end.
    struct Packer {
        private var texts: FoldedText.Packer
        private var metas: [NoteMeta] = []
        private var properties: [NoteProperties] = []
        private var kinds: [NoteKinds] = []

        init(inMemory: Bool = false) {
            texts = FoldedText.Packer(inMemory: inMemory)
        }

        mutating func append(_ note: IndexedNote) {
            metas.append(note.meta)
            properties.append(note.properties)
            kinds.append(note.kinds)
            for text in [note.title, note.folder, note.headings, note.body] { texts.append(text) }
        }

        func finish() -> [IndexedNote]? {
            guard let packed = texts.finish() else { return nil }
            return metas.indices.map { i in
                IndexedNote(meta: metas[i], title: packed[4 * i], folder: packed[4 * i + 1], headings: packed[4 * i + 2], body: packed[4 * i + 3], properties: properties[i], kinds: kinds[i])
            }
        }
    }

    private init(meta: NoteMeta, title: FoldedText, folder: FoldedText, headings: FoldedText, body: FoldedText, properties: NoteProperties, kinds: NoteKinds) {
        self.meta = meta
        self.title = title
        self.folder = folder
        self.headings = headings
        self.body = body
        self.properties = properties
        self.kinds = kinds
    }

    /// The text of each heading outside front matter and fenced code blocks.
    static func headings(in text: String) -> [String] {
        headingLines(in: text).map { String($0) }
    }

    /// Each heading's text as a slice of `text`, so its indices give where the heading sits (M16.4).
    /// An ATX heading is read without its marks, a closing run of # and the spaces around it. The
    /// line above an underline of = or - is a Setext heading when it is a paragraph's line, and a
    /// paragraph of several lines gives its last one (M16.F4). A heading with no text is left out.
    static func headingLines(in text: String) -> [Substring] {
        var headings: [Substring] = []
        var fence: Substring?
        // The line before this one, when an underline below it would make it a heading.
        var above: Substring?
        for line in FrontMatter.lines(FrontMatter.split(text).body) {
            let trimmed = line.drop { $0 == " " }
            if let open = fence {
                if trimmed.hasPrefix(open) { fence = nil }
                continue
            }
            let paragraph = above
            above = nil
            if trimmed.hasPrefix("```") || trimmed.hasPrefix("~~~") {
                fence = trimmed.prefix(3)
                continue
            }
            let hashes = trimmed.prefix { $0 == "#" }
            let rest = trimmed.dropFirst(hashes.count)
            if (1...6).contains(hashes.count), rest.isEmpty || rest.first == " " || rest.first == "\t" {
                let heading = atxText(rest)
                if !heading.isEmpty { headings.append(heading) }
                continue
            }
            let content = spaceTrimmed(trimmed)
            guard let first = content.first else { continue }
            if first == "=" || first == "-", content.allSatisfy({ $0 == first }) {
                if let paragraph { headings.append(paragraph) }
                continue
            }
            if !opensBlock(content) { above = content }
        }
        return headings
    }

    /// An ATX heading's text from what follows its marks. A closing run of # counts only alone or
    /// after a space, as CommonMark has it, so `# C#` keeps its #.
    private static func atxText(_ rest: Substring) -> Substring {
        let text = spaceTrimmed(rest)
        var end = text.endIndex
        while end > text.startIndex, text[text.index(before: end)] == "#" { end = text.index(before: end) }
        guard end < text.endIndex else { return text }
        guard end > text.startIndex else { return text[end..<end] }
        let before = text[text.index(before: end)]
        return before == " " || before == "\t" ? spaceTrimmed(text[..<end]) : text
    }

    private static func spaceTrimmed(_ text: Substring) -> Substring {
        var text = text.drop { $0 == " " || $0 == "\t" }
        while let last = text.last, last == " " || last == "\t" { text = text.dropLast() }
        return text
    }

    /// Whether a line opens a quote or a list item, or is a rule of * or _, so an underline below
    /// it makes no heading.
    private static func opensBlock(_ line: Substring) -> Bool {
        guard let first = line.first else { return true }
        let spaced = { (next: Character?) in next == nil || next == " " || next == "\t" }
        switch first {
        case ">":
            return true
        case "-", "*", "+":
            return spaced(line.dropFirst().first) || line.allSatisfy { $0 == first || $0 == " " }
        case "_":
            return line.allSatisfy { $0 == "_" || $0 == " " }
        default:
            let digits = line.prefix { $0.isASCII && $0.isNumber }
            guard !digits.isEmpty, let mark = line.dropFirst(digits.count).first, mark == "." || mark == ")" else { return false }
            return spaced(line.dropFirst(digits.count + 1).first)
        }
    }
}

enum Tier: Int, Comparable, CaseIterable, Sendable {
    /// A search that starts with # ranks by a heading equal to the query, then one that starts with
    /// it, then the headings holding every word (M16.4); the others rank by title first.
    case exactTitle, titlePrefix, allInTitle, exactHeading, headingPrefix, inHeading, anywhere

    static func < (a: Tier, b: Tier) -> Bool { a.rawValue < b.rawValue }
}

/// Where a note ranks for a query, or nil when some term matches nowhere in its title, folder
/// or text. A pattern stops at the deadline and counts as no match.
func rank(query: Query, note: IndexedNote, before deadline: ContinuousClock.Instant? = nil) -> Tier? {
    let terms = query.terms.indices
    func all(in text: FoldedText) -> Bool { terms.allSatisfy { query.holds($0, in: text, before: deadline) } }
    if query.headingsOnly {
        guard !note.headings.bytes.isEmpty, all(in: note.headings) else { return nil }
        var best = Tier.inHeading
        for line in note.headings.text.split(separator: "\n") {
            let words = FoldedText.words(in: String(line)).joined(separator: " ")
            if words == query.normalized { return .exactHeading }
            if words.hasPrefix(query.normalized) { best = .headingPrefix }
        }
        return best
    }
    for term in terms where !(query.holds(term, in: note.title, before: deadline) || query.holds(term, in: note.folder, before: deadline) || query.holds(term, in: note.body, before: deadline)) {
        return nil
    }
    // A query of patterns alone has no words, and every title starts with no words.
    if !query.normalizedBytes.isEmpty {
        if note.title.bytes.elementsEqual(query.normalizedBytes) { return .exactTitle }
        if note.title.hasPrefix(query.normalizedBytes) { return .titlePrefix }
    }
    if all(in: note.title) { return .allInTitle }
    if all(in: note.headings) { return .inHeading }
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
    /// Indices into `ordered` of the last query's matches, and whether it filtered.
    private var last: (raw: String, generation: Int, matches: [Int], filtered: Bool)?
    /// Each property name a note has, which decides what `name:value` filters.
    private var keys: Set<String> = []
    private var keysGeneration = -1
    /// The notes as a base lists them, by name and then path, kept until a note changes (M28.10).
    private var byName: [BaseNote] = []
    private var byNameIDs: [NoteID] = []
    private var byNameGeneration = -1

    /// The notes in a base's order, sorted once per change rather than on every view drawn.
    mutating func baseNotes() -> (notes: [BaseNote], ids: [NoteID]) {
        if byNameGeneration != generation {
            let sorted = notes.values.sorted {
                let order = $0.meta.title.localizedStandardCompare($1.meta.title)
                return order == .orderedSame ? $0.meta.id.relativePath < $1.meta.id.relativePath : order == .orderedAscending
            }
            byName = sorted.map { BaseNote(name: $0.meta.title, folder: $0.meta.folder, modified: $0.meta.modified, properties: $0.properties) }
            byNameIDs = sorted.map(\.meta.id)
            byNameGeneration = generation
        }
        return (byName, byNameIDs)
    }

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
        answer(raw).notes
    }

    /// The search's notes, or none and why: a pattern that does not compile, or one still
    /// running after `patternTimeLimit`.
    mutating func answer(_ raw: String, patternTimeLimit: Duration = .seconds(1)) -> SearchAnswer {
        if orderedGeneration != generation {
            ordered = notes.values.sorted { a, b in
                if a.meta.modified != b.meta.modified { return a.meta.modified > b.meta.modified }
                return a.meta.id.relativePath < b.meta.id.relativePath
            }
            orderedGeneration = generation
        }
        if keysGeneration != generation {
            keys = Set(notes.values.flatMap { $0.properties.properties.keys })
            keysGeneration = generation
        }
        let query = Query(raw, keys: keys)
        if let problem = query.problem {
            last = nil
            return SearchAnswer(notes: [], problem: problem)
        }
        var candidates: [Int]
        // A longer query matches within the shorter one's matches, but not once a filter's value grows,
        // as "tag:wo" matches nothing that "tag:work" does, nor once a slash closes a pattern, as
        // "/ar/" matches Harbour and the word "ar" in "/ar" does not.
        if let last, last.generation == generation, !last.raw.isEmpty, raw.hasPrefix(last.raw), !last.filtered, query.filters.isEmpty, !query.hasPattern {
            candidates = last.matches
        } else {
            candidates = Array(ordered.indices)
        }
        if !query.filters.isEmpty { candidates = candidates.filter { query.admits(ordered[$0].properties, modified: ordered[$0].meta.modified, created: ordered[$0].meta.created, kinds: ordered[$0].kinds) } }
        var tiers = [[Int]](repeating: [], count: Tier.allCases.count)
        if query.terms.isEmpty, query.headingsOnly {
            tiers[Tier.inHeading.rawValue] = candidates.filter { !ordered[$0].headings.bytes.isEmpty }
        } else if query.terms.isEmpty {
            tiers[Tier.anywhere.rawValue] = candidates
        } else if query.hasPattern {
            let deadline = ContinuousClock.now + patternTimeLimit
            let found = Self.rankAcrossCores(candidates.map { ordered[$0] }, query: query, before: deadline)
            guard ContinuousClock.now < deadline else {
                last = nil
                return SearchAnswer(notes: [], problem: .patternTooSlow)
            }
            for (index, tier) in zip(candidates, found) {
                if let tier { tiers[tier.rawValue].append(index) }
            }
        } else {
            for index in candidates {
                if let tier = rank(query: query, note: ordered[index]) { tiers[tier.rawValue].append(index) }
            }
        }
        let matches = tiers.flatMap { $0 }.sorted()
        last = (raw, generation, matches, !query.filters.isEmpty)
        return SearchAnswer(notes: tiers.flatMap { $0.map { ordered[$0].meta } }, problem: nil)
    }

    /// A pattern reads every note's whole text, which took 107 to 1,141 ms on one core for the
    /// 52 MB corpus and 13 to 136 ms across 18 (M24.191), so the notes are ranked in parallel.
    /// Each slot is written by one iteration alone.
    private static func rankAcrossCores(_ notes: [IndexedNote], query: Query, before deadline: ContinuousClock.Instant) -> [Tier?] {
        var tiers = [Tier?](repeating: nil, count: notes.count)
        let lanes = min(notes.count, ProcessInfo.processInfo.activeProcessorCount * 4)
        tiers.withUnsafeMutableBufferPointer { out in
            DispatchQueue.concurrentPerform(iterations: lanes) { lane in
                for slot in stride(from: lane, to: notes.count, by: lanes) {
                    out[slot] = rank(query: query, note: notes[slot], before: deadline)
                }
            }
        }
        return tiers
    }
}

/// Holds every note's folded text in memory and answers queries by scanning it.
actor NoteIndex {
    private var core = SearchCore()
    /// Which notes link to which, from the same reads and deliveries as the search text (M16.1).
    private(set) var links = LinkGraph()

    func update(_ meta: NoteMeta, text: String) {
        core.update(IndexedNote(meta: meta, text: text))
        links.update(meta, links: LinkScan.links(in: text))
    }

    /// A delivery's notes, with the link graph resolved once for all of them (M16.F5).
    func update(_ batch: [(meta: NoteMeta, text: String)]) {
        for (meta, text) in batch { core.update(IndexedNote(meta: meta, text: text)) }
        links.update(batch.map { (meta: $0.meta, links: LinkScan.links(in: $0.text)) })
    }

    /// The other notes that link to `id`, by path.
    func backlinks(to id: NoteID) -> [NoteID] {
        links.backlinks(to: id)
    }

    /// The best hits and the notes one link or backlink away from them, each with its links among
    /// those notes, read both ways (M50.8).
    func neighbourhood(of seeds: [NoteID]) -> [NoteID: Set<NoteID>] {
        func linked(_ id: NoteID) -> Set<NoteID> {
            var found = Set(links.backlinks(to: id))
            for ref in links.outgoing(of: id) {
                switch ref.target {
                case .note(let target), .heading(let target, _): found.insert(target)
                default: break
                }
            }
            found.remove(id)
            return found
        }
        var nodes = Set(seeds)
        for seed in seeds { nodes.formUnion(linked(seed)) }
        return Dictionary(uniqueKeysWithValues: nodes.map { ($0, linked($0).intersection(nodes)) })
    }

    /// What each link in `text`, the text of `id`, names (M16.3).
    func resolvedLinks(in text: String, of id: NoteID) -> [(link: RawLink, target: LinkTarget)] {
        links.resolved(LinkScan.links(in: text), from: id)
    }

    /// A note's headings, folded as search keeps them, or nil for a note the index does not hold.
    func headings(of id: NoteID) -> [String]? {
        core.notes[id].map { $0.headings.text.split(separator: "\n").map(String.init) }
    }

    /// Every note's properties and tags, by path (M50.8).
    var allProperties: [(note: NoteID, properties: NoteProperties)] {
        core.notes.values.map { ($0.meta.id, $0.properties) }.sorted { $0.note.relativePath < $1.note.relativePath }
    }

    func properties(of id: NoteID) -> NoteProperties? {
        core.notes[id]?.properties
    }

    /// The notes whose properties and tags pass `test`, by path (M28.9).
    func notes(where test: @Sendable (NoteProperties) -> Bool) -> [NoteID] {
        core.notes.values.filter { test($0.properties) }.map(\.meta.id).sorted { $0.relativePath < $1.relativePath }
    }

    /// The notes that hold each of `kinds`, by path, such as those with an open task (M24.24).
    func notes(of kinds: NoteKinds) -> [NoteID] {
        core.notes.values.filter { $0.kinds.isSuperset(of: kinds) }.map(\.meta.id).sorted { $0.relativePath < $1.relativePath }
    }

    /// The notes whose text holds each of `texts`, folded as search folds, by path. A rename
    /// across notes reads only these (M22.5). With no texts every note passes.
    /// The notes whose text holds every one of `texts`, and those of `listed` the index has not
    /// read yet, which may, so a caller reads them from disk (M22-P3.7).
    func notes(holding texts: [String], among listed: [NoteID] = []) -> [NoteID] {
        let wanted = texts.map { Array(FoldedText.fold($0).utf8) }
        let held = core.notes.values.filter { note in wanted.allSatisfy(note.body.contains) }.map(\.meta.id)
        let unread = listed.filter { core.notes[$0] == nil }
        return (held + unread).sorted { $0.relativePath < $1.relativePath }
    }

    /// A base's rows over every indexed note, by name and then path, with the columns it asks for (M28.5).
    func evaluate(_ request: EvaluateBase, today: String, timeZone: TimeZone = .current) -> BaseRows {
        let (notes, ids) = core.baseNotes()
        let found = BaseEvaluator.select(request.filter, over: notes, today: today, timeZone: timeZone)
        guard found.unreadable.isEmpty else { return BaseRows(unreadable: found.unreadable) }
        let stamp = DateFormatter()
        stamp.locale = Locale(identifier: "en_US_POSIX")
        stamp.timeZone = timeZone
        stamp.dateFormat = "yyyy-MM-dd HH:mm"
        return BaseRows(rows: found.indices.map { at in
            let note = notes[at]
            var values: [String: PropertyValue] = [:]
            for column in request.columns {
                switch column {
                case "file.name": values[column] = .text(note.name)
                case "file.folder": values[column] = .text(note.folder)
                case "file.mtime": values[column] = .text(stamp.string(from: note.modified))
                case "file.tags": values[column] = .list(note.properties.tags.map { .text($0) })
                default: values[column] = note.properties.properties[column.hasPrefix("note.") ? String(column.dropFirst(5)) : column]
                }
            }
            return BaseRow(id: ids[at].relativePath, values: values)
        })
    }

    func remove(_ id: NoteID) {
        core.remove(id)
        links.remove(id)
    }

    func remove(_ ids: [NoteID]) {
        for id in ids { core.remove(id) }
        links.remove(ids)
    }

    /// Reads and folds every note in a task group, off this actor, then stores the results. A note
    /// indexed before the build that the new scan no longer has leaves the index, so search never
    /// offers a note from another folder or one a setting stopped listing.
    func build(root: URL, notes metas: [NoteMeta]) async {
        let before = Set(core.notes.keys)
        let signposter = OSSignposter(subsystem: "com.tayler.margin", category: "index")
        let interval = signposter.beginInterval("index build", "\(metas.count) notes")
        defer { signposter.endInterval("index build", interval) }
        let (read, found) = await read(root: root, notes: metas)
        for note in read { core.update(note) }
        for id in before.subtracting(metas.map(\.id)) { core.remove(id) }
        // A note this read could not open keeps the text and links it had.
        let kept = links
        links = LinkGraph(notes: core.notes.values.map { ($0.meta, found[$0.meta.id] ?? kept.raw[$0.meta.id] ?? []) })
    }

    /// Reads with at most a few notes per core in flight and packs each as it arrives. Reading all
    /// of them first left every note's small arrays alive at once, and the heap kept their pages
    /// after packing (M12.1).
    /// Each note's links are found in the same task that folds its text, from the text as written.
    private nonisolated func read(root: URL, notes metas: [NoteMeta], inMemory: Bool = false) async -> ([IndexedNote], [NoteID: [RawLink]]) {
        let packed = await withTaskGroup(of: (IndexedNote, [RawLink])?.self, returning: ([IndexedNote], [NoteID: [RawLink]])?.self) { group in
            var packer = IndexedNote.Packer(inMemory: inMemory)
            var found: [NoteID: [RawLink]] = [:]
            var queue = metas.makeIterator()
            func readNext() {
                guard let meta = queue.next() else { return }
                group.addTask {
                    // An encrypted note is indexed by its name alone, and its file is not read (M42.3).
                    if meta.id.isEncrypted { return (IndexedNote(meta: meta, text: ""), []) }
                    guard let data = try? Data(contentsOf: root.appendingPathComponent(meta.id.relativePath)) else {
                        return meta.isPlaceholder ? (IndexedNote(meta: meta, text: ""), []) : nil
                    }
                    let text = TextCodec.decode(data).text
                    return (IndexedNote(meta: meta, text: text), LinkScan.links(in: text))
                }
            }
            for _ in 0..<(2 * ProcessInfo.processInfo.activeProcessorCount) { readNext() }
            for await result in group {
                if let (note, links) = result {
                    packer.append(note)
                    if !links.isEmpty { found[note.meta.id] = links }
                }
                readNext()
            }
            return packer.finish().map { ($0, found) }
        }
        if let packed { return packed }
        return await read(root: root, notes: metas, inMemory: true)
    }

    var count: Int { core.notes.count }

    /// Every note the index holds, so a test can compare it with the disk.
    var ids: Set<NoteID> { Set(core.notes.keys) }

    /// The indexed notes, so the perf test can drive a SearchCore without the actor hop.
    var snapshot: [IndexedNote] { Array(core.notes.values) }

    /// How long a pattern may run before its search stops and says so.
    private var patternTimeLimit: Duration = .seconds(1)

    func search(_ raw: String) -> [NoteMeta] {
        core.answer(raw, patternTimeLimit: patternTimeLimit).notes
    }

    func searchReporting(_ raw: String) -> SearchAnswer {
        core.answer(raw, patternTimeLimit: patternTimeLimit)
    }

    func setPatternTimeLimit(_ limit: Duration) {
        patternTimeLimit = limit
    }
}
