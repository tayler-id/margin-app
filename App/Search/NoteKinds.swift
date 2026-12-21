import Foundation

/// What a note holds, which `kind:` filters on (M24.211), from the set Bear's search help names:
/// images, files, tasks open or done, code, and links to notes. The index reads it with the text.
struct NoteKinds: OptionSet, Sendable, Hashable {
    let rawValue: UInt8

    static let images = NoteKinds(rawValue: 1)
    static let files = NoteKinds(rawValue: 2)
    static let tasks = NoteKinds(rawValue: 4)
    static let openTasks = NoteKinds(rawValue: 8)
    static let code = NoteKinds(rawValue: 16)
    static let links = NoteKinds(rawValue: 32)
    static let repository = NoteKinds(rawValue: 64)

    init(rawValue: UInt8) { self.rawValue = rawValue }

    static let imageExtensions: Set<String> = ["png", "jpg", "jpeg", "gif", "webp", "heic", "heif", "svg", "avif", "bmp", "tif", "tiff"]

    /// A fenced block holds code and nothing else. Outside one, only a line with `[`, `<` or a
    /// backtick can hold a kind, so the rest are passed over by their bytes.
    init(text: String) {
        var kinds: NoteKinds = []
        var fence: UInt8 = 0
        let bytes = text.utf8
        var start = bytes.startIndex
        while start < bytes.endIndex {
            let end = bytes[start...].firstIndex(of: 10) ?? bytes.endIndex
            let line = bytes[start..<end]
            let marked = line.drop { $0 == 32 }
            if line.count - marked.count <= 3, let first = marked.first, first == 96 || first == 126, marked.prefix(while: { $0 == first }).count >= 3 {
                if fence == 0 {
                    fence = first
                    kinds.insert(.code)
                    // A snippet's fence records where its lines came from (M36.5), which Affected Docs… reads.
                    if text[start..<end].contains("origin=") { kinds.insert(.repository) }
                } else if fence == first {
                    fence = 0
                }
            } else if fence == 0, line.contains(where: { $0 == 91 || $0 == 60 || $0 == 96 }) {
                kinds.formUnion(Self.read(text[start..<end]))
            }
            start = end == bytes.endIndex ? end : bytes.index(after: end)
        }
        self = kinds
    }

    /// The kinds one line outside a fence holds.
    private static func read(_ line: Substring) -> NoteKinds {
        var kinds: NoteKinds = []
        if line.filter({ $0 == "`" }).count >= 2 { kinds.insert(.code) }
        if line.range(of: "<img", options: .caseInsensitive) != nil { kinds.insert(.images) }
        if let open = task(line) { kinds.formUnion(open ? [.tasks, .openTasks] : .tasks) }
        var rest = line[...]
        while let link = rest.range(of: "[[") {
            guard let close = rest[link.upperBound...].range(of: "]]") else { break }
            let embedded = link.lowerBound > line.startIndex && line[line.index(before: link.lowerBound)] == "!"
            let target = rest[link.upperBound..<close.lowerBound].prefix { $0 != "|" }
            kinds.formUnion(kind(of: String(target), embedded: embedded))
            rest = rest[close.upperBound...]
        }
        rest = line[...]
        while let middle = rest.range(of: "](") {
            guard let close = rest[middle.upperBound...].firstIndex(of: ")") else { break }
            let opening = line[..<middle.lowerBound].lastIndex(of: "[")
            let embedded = opening.map { $0 > line.startIndex && line[line.index(before: $0)] == "!" } ?? false
            // A path in angle brackets may hold spaces, and otherwise a space starts the link's title.
            let inside = rest[middle.upperBound..<close].drop { $0 == " " }
            let target = inside.first == "<" ? inside.dropFirst().prefix { $0 != ">" } : inside.prefix { $0 != " " }
            kinds.formUnion(kind(of: String(target), embedded: embedded))
            rest = rest[close...].dropFirst()
        }
        return kinds
    }

    /// Whether the line is a task list item, and if so whether it is open.
    static func task(_ line: Substring) -> Bool? {
        let body = line.drop { $0 == " " || $0 == "\t" }
        let marker: Substring
        if let first = body.first, "-*+".contains(first) {
            marker = body.dropFirst()
        } else {
            let digits = body.prefix { $0.isASCII && $0.isNumber }
            guard !digits.isEmpty, let after = body.dropFirst(digits.count).first, after == "." || after == ")" else { return nil }
            marker = body.dropFirst(digits.count + 1)
        }
        guard marker.first == " " else { return nil }
        let box = marker.drop { $0 == " " }
        guard box.count >= 3, box.first == "[", box.dropFirst(2).first == "]" else { return nil }
        let mark = box[box.index(after: box.startIndex)]
        guard mark == " " || mark == "x" || mark == "X" else { return nil }
        let after = box.dropFirst(3).first
        guard after == nil || after == " " || after == "\t" else { return nil }
        return mark == " "
    }

    /// A link's target: an image when it is one and shown, a file when it names a file that is not
    /// a note, and a link when it names a note. A web or mail address names nothing in the folder.
    private static func kind(of target: String, embedded: Bool) -> NoteKinds {
        if target.lowercased().hasPrefix("repo:") { return .repository }
        let path = target.prefix { $0 != "#" && $0 != "?" }
        let ext = (String(path) as NSString).pathExtension.lowercased()
        if target.contains("://") || target.lowercased().hasPrefix("mailto:") || path.isEmpty {
            return embedded && imageExtensions.contains(ext) ? .images : []
        }
        if imageExtensions.contains(ext) { return embedded ? .images : .files }
        if ext.isEmpty || ext == "md" || ext == "markdown" { return .links }
        return .files
    }
}
