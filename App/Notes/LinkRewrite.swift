import Foundation

/// Points the links in one note's text at a renamed note's new name. Wikilinks keep their heading,
/// alias and embed mark, and relative `.md` links keep their folder, fragment and encoding. When
/// the new note is in another folder, as after a merge (M24.181), a wikilink names it as its own
/// links would and a relative link's path is written from the note that holds it. Links inside
/// code spans and fenced code blocks stay as written.
enum LinkRewrite {
    struct Result: Equatable, Sendable {
        let text: String
        let count: Int
    }

    /// `before` is the note list in which `old` exists, which decides what each link names, and
    /// `after` holds `new` instead, which decides whether a bare new title would name it.
    static func rewrite(_ text: String, in note: NoteID, from old: NoteID, to new: NoteID, before: [NoteMeta], after: [NoteMeta]) -> Result {
        let chars = Array(text)
        let code = codeMask(chars)
        var output = ""
        var count = 0
        var i = 0
        while i < chars.count {
            if !code[i], chars[i] == "[", i + 1 < chars.count, chars[i + 1] == "[", let end = wikilinkEnd(chars, from: i + 2) {
                let inner = String(chars[(i + 2)..<end])
                var split = inner.firstIndex { $0 == "#" || $0 == "|" } ?? inner.endIndex
                // In a table cell the alias's pipe is written \| (M3-P3-4).
                if split < inner.endIndex, inner[split] == "|", split > inner.startIndex, inner[inner.index(before: split)] == "\\" { split = inner.index(before: split) }
                let target = String(inner[..<split])
                if LinkRoute.wikilink(target, among: before) == old {
                    output += "[[" + wikilinkTarget(target, from: old, to: new, after: after) + inner[split...] + "]]"
                    count += 1
                    i = end + 2
                    continue
                }
            }
            if !code[i], chars[i] == "]", i + 1 < chars.count, chars[i + 1] == "(", let destination = destination(chars, from: i + 2) {
                if case .note(let id) = LinkRoute.decide(destination.href, from: note), id.relativePath.lowercased() == old.relativePath.lowercased() {
                    let href = rewritten(destination.href, in: note, from: old, to: new, encoded: !destination.angled)
                    output += "](" + (destination.angled ? "<\(href)>" : href)
                    count += 1
                    i = destination.end
                    continue
                }
            }
            output.append(chars[i])
            i += 1
        }
        let inline = Result(text: count == 0 ? text : output, count: count)
        let defined = definitions(inline.text, in: note, from: old, to: new, before: before, after: after)
        return Result(text: defined.text, count: inline.count + defined.count)
    }

    /// A reference definition, `[label]: Old.md`, names the note as an inline link does, so each
    /// destination goes through the inline rewrite and keeps its form (M3-P3-4).
    private static func definitions(_ text: String, in note: NoteID, from old: NoteID, to new: NoteID, before: [NoteMeta], after: [NoteMeta]) -> Result {
        let chars = Array(text)
        let code = codeMask(chars)
        var output = ""
        var count = 0
        var i = 0
        while i < chars.count {
            if i == 0 || chars[i - 1].isNewline, !code[i], let start = definitionStart(chars, from: i), let found = destination(chars, from: start) {
                let written = String(chars[start..<found.end])
                let done = rewrite("[](\(written))", in: note, from: old, to: new, before: before, after: after)
                if done.count > 0 {
                    output += String(chars[i..<start]) + done.text.dropFirst(3).dropLast()
                    count += 1
                    i = found.end
                    continue
                }
            }
            output.append(chars[i])
            i += 1
        }
        return Result(text: count == 0 ? text : output, count: count)
    }

    /// Where the destination of a reference definition on the line from `start` begins: up to
    /// three spaces, a label in brackets, a colon, then spaces or tabs.
    private static func definitionStart(_ chars: [Character], from start: Int) -> Int? {
        var j = start
        while j < chars.count, j - start < 3, chars[j] == " " { j += 1 }
        guard j < chars.count, chars[j] == "[" else { return nil }
        var k = j + 1
        while k < chars.count, chars[k] != "]", chars[k] != "[", !chars[k].isNewline { k += 1 }
        guard k < chars.count, chars[k] == "]", k > j + 1, k + 1 < chars.count, chars[k + 1] == ":" else { return nil }
        var d = k + 2
        while d < chars.count, chars[d] == " " || chars[d] == "\t" { d += 1 }
        return d < chars.count && !chars[d].isNewline ? d : nil
    }

    /// The index of the "]]" that closes a wikilink whose inside starts at `start`, on the same
    /// line and with no bracket inside.
    static func wikilinkEnd(_ chars: [Character], from start: Int) -> Int? {
        var j = start
        while j + 1 < chars.count {
            let c = chars[j]
            if c.isNewline || c == "[" { return nil }
            if c == "]" { return chars[j + 1] == "]" && j > start ? j : nil }
            j += 1
        }
        return nil
    }

    /// A link destination starting at `start`, either `<...>` or a run without spaces or ")".
    static func destination(_ chars: [Character], from start: Int) -> (href: String, angled: Bool, end: Int)? {
        guard start < chars.count else { return nil }
        if chars[start] == "<" {
            var j = start + 1
            while j < chars.count, chars[j] != ">", !chars[j].isNewline { j += 1 }
            guard j < chars.count, chars[j] == ">", j > start + 1 else { return nil }
            return (String(chars[(start + 1)..<j]), true, j + 1)
        }
        var j = start
        while j < chars.count, chars[j] != ")", !chars[j].isWhitespace { j += 1 }
        guard j > start else { return nil }
        return (String(chars[start..<j]), false, j)
    }

    /// The new target for a wikilink that named the renamed note: the same form, a bare title or a
    /// path, with or without ".md", or the full path when a bare title would name another note. A
    /// folder the link named is kept only when the note stayed in it.
    private static func wikilinkTarget(_ target: String, from old: NoteID, to new: NoteID, after: [NoteMeta]) -> String {
        let core = target.trimmingCharacters(in: .whitespaces)
        let withExtension = core.lowercased().hasSuffix(".md")
        let newPath = withExtension ? new.relativePath : String(new.relativePath.dropLast(3))
        let newName = (newPath as NSString).lastPathComponent
        let stayed = folder(of: old) == folder(of: new)
        let kept = stayed ? (core.lastIndex(of: "/").map { String(core[...$0]) } ?? "") : ""
        let candidate = kept + newName
        return LinkRoute.wikilink(candidate, among: after) == new ? candidate : newPath
    }

    /// Characters a file name may keep in a link destination. Spaces and parentheses would end
    /// the destination early, so they are escaped.
    static let destinationAllowed = CharacterSet.urlPathAllowed.subtracting(CharacterSet(charactersIn: "/() "))

    /// `href`, written in `note`, with its last path segment replaced by the new file name,
    /// keeping the folder and the fragment or query. When the new note is in another folder, the
    /// path is written from `note`'s folder.
    private static func rewritten(_ href: String, in note: NoteID, from old: NoteID, to new: NoteID, encoded: Bool) -> String {
        let end = href.firstIndex { $0 == "#" || $0 == "?" } ?? href.endIndex
        if folder(of: old) != folder(of: new) {
            let path = NoteMerge.relative(from: folder(of: note), to: new.relativePath)
            return (encoded ? NoteMerge.encode(path) : path) + href[end...]
        }
        let path = href[..<end]
        let kept = path.lastIndex(of: "/").map { String(path[...$0]) } ?? ""
        let name = (new.relativePath as NSString).lastPathComponent
        let segment = encoded ? (name.addingPercentEncoding(withAllowedCharacters: destinationAllowed) ?? name) : name
        return kept + segment + href[end...]
    }

    private static func folder(of id: NoteID) -> String {
        (id.relativePath as NSString).deletingLastPathComponent
    }

    /// True for each character inside a fenced code block or an inline code span.
    static func codeMask(_ chars: [Character]) -> [Bool] {
        var code = [Bool](repeating: false, count: chars.count)
        var lineStart = 0
        var fence: (mark: Character, length: Int)?
        while lineStart < chars.count {
            var lineEnd = lineStart
            while lineEnd < chars.count, !chars[lineEnd].isNewline { lineEnd += 1 }
            let line = chars[lineStart..<lineEnd]
            let indent = line.prefix { $0 == " " }.count
            let body = line.dropFirst(indent)
            let mark = body.first
            let run = mark.map { m in body.prefix { $0 == m }.count } ?? 0
            if let open = fence {
                for k in lineStart..<min(lineEnd + 1, chars.count) { code[k] = true }
                if indent <= 3, mark == open.mark, run >= open.length, body.dropFirst(run).allSatisfy(\.isWhitespace) { fence = nil }
            } else if indent <= 3, let mark, mark == "`" || mark == "~", run >= 3 {
                fence = (mark, run)
                for k in lineStart..<min(lineEnd + 1, chars.count) { code[k] = true }
            }
            lineStart = lineEnd + 1
        }
        var i = 0
        while i < chars.count {
            guard chars[i] == "`", !code[i] else {
                i += 1
                continue
            }
            var run = 0
            while i + run < chars.count, chars[i + run] == "`" { run += 1 }
            var j = i + run
            var close: Int?
            while j < chars.count {
                if chars[j] == "`" {
                    var other = 0
                    while j + other < chars.count, chars[j + other] == "`" { other += 1 }
                    if other == run {
                        close = j + other
                        break
                    }
                    j += other
                } else if chars[j].isNewline, j + 1 < chars.count, chars[j + 1].isNewline || code[j + 1] {
                    break
                } else {
                    j += 1
                }
            }
            if let close {
                for k in i..<close { code[k] = true }
                i = close
            } else {
                i += run
            }
        }
        return code
    }
}
