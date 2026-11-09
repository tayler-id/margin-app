import Foundation

/// Renames a tag in one note, for a rename across many (M28.9): the front matter's tags and each #tag
/// in the text outside code, which is where the index reads tags. A tag under it keeps its own part,
/// so #work/launch becomes #job/launch. Case and accents fold, as search's `tag:` does.
enum TagRewrite {
    /// Nil when the note holds no such tag.
    static func rename(_ text: String, from: String, to: String) -> String? {
        let wanted = FoldedText.fold(from)
        func matches(_ name: String) -> Bool {
            let folded = FoldedText.fold(name)
            return folded == wanted || folded.hasPrefix(wanted + "/")
        }
        // The part under the tag starts at the slash where the name folds to the tag, which can be a
        // different length than the tag, as ß folds to ss.
        func renamed(_ name: String) -> String {
            guard FoldedText.fold(name) != wanted else { return to }
            let cut = name.indices.first { name[$0] == "/" && FoldedText.fold(String(name[..<$0])) == wanted }
            return cut.map { to + name[$0...] } ?? to
        }
        var out = text
        let hits = NoteProperties.textTagOccurrences(FrontMatter.split(text).body).filter { matches($0.name) }
        // From the end back, so each range still points where it did in the text it came from.
        for hit in hits.reversed() { out.replaceSubrange(hit.range, with: renamed(hit.name)) }
        var changed = !hits.isEmpty
        if let tags = NoteProperties.frontTags(out), tags.contains(where: matches) {
            var seen = Set<String>()
            let next = tags.map { matches($0) ? renamed($0) : $0 }.filter { seen.insert(FoldedText.fold($0)).inserted }
            if let written = FrontMatterWriter.set(out, key: "tags", value: .list(next.map { .text($0) })) {
                out = written
                changed = true
            }
        }
        return changed ? out : nil
    }
}
