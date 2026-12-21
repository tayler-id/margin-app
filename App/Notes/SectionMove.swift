import Foundation

/// Points links at a section that moved to its own note (M24.18). A wikilink keeps its alias and
/// embed mark, and a Markdown link keeps its folder, its brackets and its fragment's shape. A link
/// to the section's own heading names the new note alone, since that heading is the new note's
/// title. Links inside code spans and fenced code blocks stay as written.
enum SectionMove {
    typealias Edit = HeadingRewrite.Edit

    /// A link in a note's text: a wikilink's name and heading, or a Markdown link's path and
    /// fragment, with where each sits as character indices.
    private enum Link {
        case wiki(name: Range<Int>, heading: Range<Int>)
        case markdown(href: Range<Int>, hash: Int, angled: Bool)
    }

    /// The edits that point each link in `text`, written in `note`, at a heading of `origin` that
    /// moved, at `new` instead. `moved` holds the moved headings, the section's own first, and
    /// `notes` holds `new`, so its wikilink name is the shortest that finds it.
    static func retarget(in text: String, of note: NoteID, origin: NoteID, moved: [String], to new: NoteID, among notes: [NoteMeta]) -> [Edit] {
        guard let top = moved.first.map(folded) else { return [] }
        let wanted = Set(moved.map(folded))
        let slugs = Dictionary(moved.map { (HeadingID.slug($0), folded($0)) }, uniquingKeysWith: { first, _ in first })
        let newName = bare(LinkRoute.wikilinkText(for: new, among: notes))
        let fileName = (new.relativePath as NSString).lastPathComponent
        let chars = Array(text)
        let offsets = utf16Offsets(chars)
        var edits: [Edit] = []
        for link in links(in: chars) {
            switch link {
            case .wiki(let name, let heading):
                let written = String(chars[heading])
                guard names(origin, String(chars[name]), from: note, among: notes), wanted.contains(folded(written)) else { continue }
                let insert = newName + (folded(written) == top ? "" : "#" + written)
                edits.append(Edit(from: offsets[name.lowerBound], to: offsets[heading.upperBound], insert: insert))
            case .markdown(let href, let hash, let angled):
                let path = String(chars[href.lowerBound..<hash])
                let written = String(chars[(hash + 1)..<href.upperBound])
                let fragment = written.removingPercentEncoding ?? written
                guard let heading = slugs[fragment] ?? (wanted.contains(folded(fragment)) ? folded(fragment) : nil) else { continue }
                let target: Bool
                if path.isEmpty {
                    target = same(note, origin)
                } else if case .note(let id) = LinkRoute.decide(String(chars[href]), from: note) {
                    target = same(id, origin)
                } else {
                    target = false
                }
                guard target else { continue }
                let folder = path.lastIndex(of: "/").map { String(path[...$0]) } ?? ""
                let segment = angled ? fileName : (fileName.addingPercentEncoding(withAllowedCharacters: LinkRewrite.destinationAllowed) ?? fileName)
                let insert = folder + segment + (heading == top ? "" : "#" + written)
                edits.append(Edit(from: offsets[href.lowerBound], to: offsets[href.upperBound], insert: insert))
            }
        }
        return edits
    }

    /// The moved text with each link to a heading of its own note that did not move written with
    /// `origin`'s name, since the text now lives in another note in `origin`'s folder.
    static func outward(_ body: String, origin: NoteID, moved: [String], among notes: [NoteMeta]) -> String {
        let wanted = Set(moved.map(folded))
        let slugs = Set(moved.map(HeadingID.slug))
        let originName = bare(LinkRoute.wikilinkText(for: origin, among: notes))
        let fileName = (origin.relativePath as NSString).lastPathComponent
        let chars = Array(body)
        let offsets = utf16Offsets(chars)
        var edits: [Edit] = []
        for link in links(in: chars) {
            switch link {
            case .wiki(let name, let heading):
                guard String(chars[name]).trimmingCharacters(in: .whitespaces).isEmpty, !wanted.contains(folded(String(chars[heading]))) else { continue }
                edits.append(Edit(from: offsets[name.lowerBound], to: offsets[name.upperBound], insert: originName))
            case .markdown(let href, let hash, let angled):
                let written = String(chars[(hash + 1)..<href.upperBound])
                let fragment = written.removingPercentEncoding ?? written
                guard hash == href.lowerBound, !slugs.contains(fragment), !wanted.contains(folded(fragment)) else { continue }
                let segment = angled ? fileName : (fileName.addingPercentEncoding(withAllowedCharacters: LinkRewrite.destinationAllowed) ?? fileName)
                edits.append(Edit(from: offsets[hash], to: offsets[hash], insert: segment))
            }
        }
        return HeadingRewrite.applying(edits, to: body)
    }

    /// Each wikilink with a heading and each Markdown link with a fragment, outside code.
    private static func links(in chars: [Character]) -> [Link] {
        let code = LinkRewrite.codeMask(chars)
        var found: [Link] = []
        var i = 0
        while i < chars.count {
            if !code[i], chars[i] == "[", i + 1 < chars.count, chars[i + 1] == "[", let end = LinkRewrite.wikilinkEnd(chars, from: i + 2) {
                let start = i + 2
                if let hash = (start..<end).first(where: { chars[$0] == "#" }) {
                    let headingEnd = ((hash + 1)..<end).first { chars[$0] == "|" } ?? end
                    found.append(.wiki(name: start..<hash, heading: (hash + 1)..<headingEnd))
                }
                i = end + 2
                continue
            }
            if !code[i], chars[i] == "]", i + 1 < chars.count, chars[i + 1] == "(", let destination = LinkRewrite.destination(chars, from: i + 2) {
                let start = destination.angled ? i + 3 : i + 2
                let end = start + destination.href.count
                if let hash = (start..<end).first(where: { chars[$0] == "#" }) {
                    found.append(.markdown(href: start..<end, hash: hash, angled: destination.angled))
                }
                i = destination.end
                continue
            }
            i += 1
        }
        return found
    }

    /// Whether a wikilink's name, written in `note`, names `origin`. An empty name is the note itself.
    private static func names(_ origin: NoteID, _ name: String, from note: NoteID, among notes: [NoteMeta]) -> Bool {
        if name.trimmingCharacters(in: .whitespaces).isEmpty { return same(note, origin) }
        return LinkRoute.wikilink(name, among: notes).map { same($0, origin) } ?? false
    }

    private static func utf16Offsets(_ chars: [Character]) -> [Int] {
        var offsets = [Int](repeating: 0, count: chars.count + 1)
        for (at, char) in chars.enumerated() { offsets[at + 1] = offsets[at] + char.utf16.count }
        return offsets
    }

    /// A wikilink's text without its brackets.
    private static func bare(_ link: String) -> String {
        String(link.dropFirst(2).dropLast(2))
    }

    private static func folded(_ heading: String) -> String {
        FoldedText.fold(heading).trimmingCharacters(in: .whitespaces)
    }

    private static func same(_ a: NoteID, _ b: NoteID) -> Bool {
        a.relativePath.lowercased() == b.relativePath.lowercased()
    }
}
