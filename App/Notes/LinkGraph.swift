import Foundation

/// A link as a note writes it, before the note list says what it names (M16.1).
struct RawLink: Hashable, Sendable {
    enum Kind: UInt8, Hashable, Sendable { case wikilink, embed, markdown, image }
    let kind: Kind
    /// A wikilink's name and heading without its alias, or a Markdown link's destination.
    let target: String
    /// The 0-based line the link is on.
    let line: Int
}

/// What a link names once the note list is known.
enum LinkTarget: Hashable, Sendable {
    case note(NoteID)
    case heading(NoteID, String)
    case file(String)
    case missing(String)
    case external(URL)
}

struct LinkRef: Hashable, Sendable {
    let target: LinkTarget
    let line: Int
    let kind: RawLink.Kind
}

/// Finds the links in a note's text, outside code, on its UTF-8 bytes, since the index build reads
/// every note and most hold no link at all.
enum LinkScan {
    private static let open = UInt8(ascii: "["), close = UInt8(ascii: "]"), paren = UInt8(ascii: "("), closing = UInt8(ascii: ")")
    private static let bang = UInt8(ascii: "!"), newline = UInt8(ascii: "\n"), less = UInt8(ascii: "<"), greater = UInt8(ascii: ">")
    private static let space = UInt8(ascii: " "), tab = UInt8(ascii: "\t"), pipe = UInt8(ascii: "|"), quote = UInt8(ascii: "\"")

    static func links(in text: String) -> [RawLink] {
        let bytes = Array(text.utf8)
        guard bytes.contains(open) else { return [] }
        let code = codeMask(bytes)
        var found: [RawLink] = []
        var line = 0
        var i = 0
        while i < bytes.count {
            let byte = bytes[i]
            if byte == newline { line += 1 }
            if code[i] || (byte != open && byte != close) {
                i += 1
                continue
            }
            if byte == open, i + 1 < bytes.count, bytes[i + 1] == open, let end = wikilinkEnd(bytes, from: i + 2) {
                let inner = bytes[(i + 2)..<end]
                let target = inner.firstIndex(of: pipe).map { inner[..<$0] } ?? inner
                found.append(RawLink(kind: i > 0 && bytes[i - 1] == bang ? .embed : .wikilink, target: String(decoding: target, as: UTF8.self), line: line))
                i = end + 2
                continue
            }
            if byte == close, i + 1 < bytes.count, bytes[i + 1] == paren, let start = labelStart(bytes, before: i), let link = destination(bytes, from: i + 2) {
                found.append(RawLink(kind: start > 0 && bytes[start - 1] == bang ? .image : .markdown, target: link.href, line: line))
                i = link.end
                continue
            }
            i += 1
        }
        return found
    }

    /// The index of the "]]" that closes a wikilink whose inside starts at `start`, on the same line and with no bracket inside.
    private static func wikilinkEnd(_ bytes: [UInt8], from start: Int) -> Int? {
        var j = start
        while j + 1 < bytes.count {
            let byte = bytes[j]
            if byte == newline || byte == open { return nil }
            if byte == close { return bytes[j + 1] == close && j > start ? j : nil }
            j += 1
        }
        return nil
    }

    /// The "[" that opens the link text ending at the "]" at `end`, on the same line.
    private static func labelStart(_ bytes: [UInt8], before end: Int) -> Int? {
        var depth = 0
        var j = end - 1
        while j >= 0, bytes[j] != newline {
            if bytes[j] == close { depth += 1 }
            if bytes[j] == open {
                if depth == 0 { return j }
                depth -= 1
            }
            j -= 1
        }
        return nil
    }

    /// A destination from `start`: `<...>` or a run without spaces whose parentheses balance, then
    /// an optional quoted title, then ")". `end` is the index after the ")".
    private static func destination(_ bytes: [UInt8], from start: Int) -> (href: String, end: Int)? {
        var j = start
        while j < bytes.count, bytes[j] == space || bytes[j] == tab { j += 1 }
        let href: ArraySlice<UInt8>
        if j < bytes.count, bytes[j] == less {
            guard let shut = bytes[(j + 1)...].firstIndex(where: { $0 == greater || $0 == newline }), bytes[shut] == greater else { return nil }
            href = bytes[(j + 1)..<shut]
            j = shut + 1
        } else {
            let from = j
            var depth = 0
            while j < bytes.count, bytes[j] != space, bytes[j] != tab, bytes[j] != newline {
                if bytes[j] == paren { depth += 1 }
                if bytes[j] == closing {
                    if depth == 0 { break }
                    depth -= 1
                }
                j += 1
            }
            href = bytes[from..<j]
        }
        while j < bytes.count, bytes[j] == space || bytes[j] == tab { j += 1 }
        if j < bytes.count, bytes[j] == quote {
            guard let shut = bytes[(j + 1)...].firstIndex(where: { $0 == quote || $0 == newline }), bytes[shut] == quote else { return nil }
            j = shut + 1
            while j < bytes.count, bytes[j] == space || bytes[j] == tab { j += 1 }
        }
        guard j < bytes.count, bytes[j] == closing, !href.isEmpty else { return nil }
        return (String(decoding: href, as: UTF8.self), j + 1)
    }

    /// True for each byte inside a fenced code block or an inline code span, as `LinkRewrite` reads them.
    private static func codeMask(_ bytes: [UInt8]) -> [Bool] {
        let tick = UInt8(ascii: "`"), tilde = UInt8(ascii: "~")
        var code = [Bool](repeating: false, count: bytes.count)
        var lineStart = 0
        var fence: (mark: UInt8, length: Int)?
        while lineStart < bytes.count {
            var lineEnd = lineStart
            while lineEnd < bytes.count, bytes[lineEnd] != newline { lineEnd += 1 }
            var indent = lineStart
            while indent < lineEnd, bytes[indent] == space { indent += 1 }
            let mark: UInt8? = indent < lineEnd ? bytes[indent] : nil
            var run = indent
            while let mark, run < lineEnd, bytes[run] == mark { run += 1 }
            let length = run - indent
            if let open = fence {
                for k in lineStart..<min(lineEnd + 1, bytes.count) { code[k] = true }
                let rest = bytes[run..<lineEnd].allSatisfy { $0 == space || $0 == tab || $0 == UInt8(ascii: "\r") }
                if indent - lineStart <= 3, mark == open.mark, length >= open.length, rest { fence = nil }
            } else if indent - lineStart <= 3, let mark, mark == tick || mark == tilde, length >= 3 {
                fence = (mark, length)
                for k in lineStart..<min(lineEnd + 1, bytes.count) { code[k] = true }
            }
            lineStart = lineEnd + 1
        }
        var i = 0
        while i < bytes.count {
            guard bytes[i] == tick, !code[i] else {
                i += 1
                continue
            }
            var run = 0
            while i + run < bytes.count, bytes[i + run] == tick { run += 1 }
            var j = i + run
            var shut: Int?
            while j < bytes.count {
                if bytes[j] == tick {
                    var other = 0
                    while j + other < bytes.count, bytes[j + other] == tick { other += 1 }
                    if other == run {
                        shut = j + other
                        break
                    }
                    j += other
                } else if bytes[j] == newline, j + 1 < bytes.count, bytes[j + 1] == newline || code[j + 1] {
                    break
                } else {
                    j += 1
                }
            }
            if let shut {
                for k in i..<shut { code[k] = true }
                i = shut
            } else {
                i += run
            }
        }
        return code
    }
}

/// Resolves wikilinks by the rule `LinkRoute.wikilink` follows, from maps built once per note list:
/// the path from the notes folder, then a path that ends with the link, then the title, ignoring
/// case, and a shallower note wins a tie.
struct LinkResolver: Sendable {
    private var byPath: [String: NoteID] = [:]
    private var byTitle: [String: NoteID] = [:]
    private var ordered: [NoteID] = []

    init(notes: some Sequence<NoteMeta>) {
        let depth = { (note: NoteMeta) in note.id.relativePath.split(separator: "/").count }
        let sorted = notes.sorted { depth($0) != depth($1) ? depth($0) < depth($1) : $0.id.relativePath < $1.id.relativePath }
        ordered = sorted.map(\.id)
        for note in sorted {
            let path = note.id.relativePath.lowercased()
            if byPath[path] == nil { byPath[path] = note.id }
            let title = note.title.lowercased()
            if byTitle[title] == nil { byTitle[title] = note.id }
        }
    }

    func wikilink(_ target: String) -> NoteID? {
        let name = target.prefix { $0 != "#" }.trimmingCharacters(in: .whitespaces).precomposedStringWithCanonicalMapping
        guard !name.isEmpty else { return nil }
        let path = (name.lowercased().hasSuffix(".md") ? name : name + ".md").lowercased()
        if let exact = byPath[path] { return exact }
        if name.contains("/"), let ending = ordered.first(where: { $0.relativePath.lowercased().hasSuffix("/" + path) }) { return ending }
        return byTitle[String(String(path.split(separator: "/").last ?? "").dropLast(3))]
    }

    func note(atPath path: String) -> NoteID? { byPath[path.lowercased()] }
}

/// Which notes link to which (M16.1). It keeps each note's links as written and the notes that link
/// to each note, and works out a note's own targets when asked, so the graph of a large folder stays
/// small. A change to which notes exist resolves every link again; an edit resolves only its note's.
struct LinkGraph: Sendable {
    private(set) var raw: [NoteID: [RawLink]] = [:]
    private(set) var incoming: [NoteID: Set<NoteID>] = [:]
    private var notes: [NoteID: NoteMeta] = [:]
    private var resolver = LinkResolver(notes: [])

    init(notes: [(meta: NoteMeta, links: [RawLink])] = []) {
        for (meta, links) in notes {
            self.notes[meta.id] = meta
            if !links.isEmpty { raw[meta.id] = links }
        }
        resolveAll()
    }

    mutating func update(_ meta: NoteMeta, links: [RawLink]) {
        let isNew = notes[meta.id] == nil
        notes[meta.id] = meta
        let before = raw[meta.id] ?? []
        raw[meta.id] = links.isEmpty ? nil : links
        if isNew {
            resolveAll()
            return
        }
        guard before != links else { return }
        for target in linked(from: meta.id, before) {
            incoming[target]?.remove(meta.id)
            if incoming[target]?.isEmpty == true { incoming[target] = nil }
        }
        for target in linked(from: meta.id, links) { incoming[target, default: []].insert(meta.id) }
    }

    mutating func remove(_ id: NoteID) {
        guard notes.removeValue(forKey: id) != nil else { return }
        raw[id] = nil
        resolveAll()
    }

    /// How many times every link was resolved again, so a test can count them (M16.F5).
    private(set) var resolutions = 0

    /// A delivery's notes at once. When any is new, every link resolves again once, after all of
    /// them, rather than once per note, which took minutes for a checkout of 2,000 notes (M16.F5).
    mutating func update(_ batch: [(meta: NoteMeta, links: [RawLink])]) {
        guard batch.contains(where: { notes[$0.meta.id] == nil }) else {
            for (meta, links) in batch { update(meta, links: links) }
            return
        }
        for (meta, links) in batch {
            notes[meta.id] = meta
            raw[meta.id] = links.isEmpty ? nil : links
        }
        resolveAll()
    }

    /// Notes that left the folder, with every link resolved again once.
    mutating func remove(_ ids: [NoteID]) {
        var removed = false
        for id in ids where notes.removeValue(forKey: id) != nil {
            raw[id] = nil
            removed = true
        }
        if removed { resolveAll() }
    }

    /// What each link in `id` names, in the order the note writes them.
    func outgoing(of id: NoteID) -> [LinkRef] {
        (raw[id] ?? []).map { LinkRef(target: resolve($0, from: id), line: $0.line, kind: $0.kind) }
    }

    /// Each link in `id` as written, with what it names.
    func resolved(of id: NoteID) -> [(link: RawLink, target: LinkTarget)] {
        resolved(raw[id] ?? [], from: id)
    }

    /// What `links`, written in `id`, name, for text the graph may not have yet.
    func resolved(_ links: [RawLink], from id: NoteID) -> [(link: RawLink, target: LinkTarget)] {
        links.map { ($0, resolve($0, from: id)) }
    }

    /// The other notes that link to `id`, by path.
    func backlinks(to id: NoteID) -> [NoteID] {
        (incoming[id] ?? []).sorted { $0.relativePath < $1.relativePath }
    }

    private mutating func resolveAll() {
        resolutions += 1
        resolver = LinkResolver(notes: notes.values)
        incoming = [:]
        for (source, links) in raw {
            for target in linked(from: source, links) { incoming[target, default: []].insert(source) }
        }
    }

    /// The other notes `links` name.
    private func linked(from source: NoteID, _ links: [RawLink]) -> Set<NoteID> {
        var found = Set<NoteID>()
        for link in links {
            switch resolve(link, from: source) {
            case .note(let id), .heading(let id, _): if id != source { found.insert(id) }
            default: break
            }
        }
        return found
    }

    private func resolve(_ link: RawLink, from source: NoteID) -> LinkTarget {
        switch link.kind {
        case .wikilink, .embed:
            let name = String(link.target.prefix { $0 != "#" })
            let heading = link.target.firstIndex(of: "#").map { String(link.target[link.target.index(after: $0)...]).trimmingCharacters(in: .whitespaces) }
            if name.trimmingCharacters(in: .whitespaces).isEmpty {
                if let heading, !heading.isEmpty { return .heading(source, heading) }
                return .missing(link.target)
            }
            // An embed of a file other than a note starts at the notes folder, as the editor draws it.
            let ext = (name as NSString).pathExtension.lowercased()
            if link.kind == .embed, !ext.isEmpty, ext != "md" { return .file(name.trimmingCharacters(in: .whitespaces)) }
            guard let id = resolver.wikilink(name) else { return .missing(link.target) }
            if let heading, !heading.isEmpty { return .heading(id, heading) }
            return .note(id)
        case .markdown, .image:
            if let url = URL(string: link.target), url.scheme != nil { return .external(url) }
            let fragment = link.target.firstIndex(of: "#").map { String(link.target[link.target.index(after: $0)...]).removingPercentEncoding ?? "" }
            let path = String(link.target.prefix { $0 != "#" && $0 != "?" })
            if path.isEmpty {
                if let fragment, !fragment.isEmpty { return .heading(source, fragment) }
                return .missing(link.target)
            }
            // A percent sign that is not an escape, as in 100%.md, is the name's own (M16.F3).
            let decoded = path.removingPercentEncoding ?? path
            guard !decoded.hasPrefix("/") else { return .missing(link.target) }
            var names = source.relativePath.split(separator: "/").dropLast().map(String.init)
            for part in decoded.split(separator: "/", omittingEmptySubsequences: true) {
                switch part {
                case ".": continue
                case "..": if names.popLast() == nil { return .missing(link.target) }
                default: names.append(String(part))
                }
            }
            let resolved = names.joined(separator: "/").precomposedStringWithCanonicalMapping
            // A note of any kind the folder lists, such as Ideas.markdown, is a note (M10-P3-3).
            guard let id = resolver.note(atPath: resolved) else { return decoded.lowercased().hasSuffix(".md") ? .missing(link.target) : .file(resolved) }
            if let fragment, !fragment.isEmpty { return .heading(id, fragment) }
            return .note(id)
        }
    }
}

extension LinkGraph: Equatable {
    /// Two graphs are equal when they hold the same notes, the same links and the same backlinks.
    static func == (lhs: LinkGraph, rhs: LinkGraph) -> Bool {
        lhs.raw == rhs.raw && lhs.incoming == rhs.incoming && Set(lhs.notes.keys) == Set(rhs.notes.keys)
    }
}
