import Foundation

/// What goes before a section's text when it is indexed and embedded (M50.5): the note's title,
/// the headings down to the section, the note's tags and its date. A section that answers in the
/// context it sits in, and not in its own words, can then still be found.
enum SectionHeader {
    /// One section's header, in parts, as the index weighs them.
    struct Parts: Equatable, Sendable {
        /// The headings down to the section, without a first heading that repeats the title.
        let path: [String]
        /// The tags, each with its hash, then the date.
        let labels: String
    }

    /// The file's name without its extension, which is the note's title in the list.
    static func title(of note: NoteID) -> String {
        let name = note.relativePath.split(separator: "/").last.map(String.init) ?? note.relativePath
        guard let dot = name.lastIndex(of: "."), dot != name.startIndex else { return name }
        return String(name[..<dot])
    }

    /// The tags as written, each with a hash, then the front matter's date.
    static func labels(_ properties: NoteProperties) -> String {
        var parts: [String] = []
        if !properties.tags.isEmpty { parts.append(properties.tags.map { "#" + $0 }.joined(separator: " ")) }
        switch properties.properties["date"] {
        case .date(let date), .text(let date): parts.append(date)
        default: break
        }
        return parts.joined(separator: " · ")
    }

    /// One `Parts` a section, in the order `sections` gives them.
    static func parts(of sections: [(heading: String?, text: String)], title: String, properties: NoteProperties) -> [Parts] {
        let labels = labels(properties)
        var path: [(level: Int, text: String)] = []
        return sections.map { section in
            if let heading = section.heading {
                let level = section.text.prefix { $0 == "#" }.count
                path.removeAll { $0.level >= level }
                path.append((level, heading))
            }
            var names = path.map(\.text)
            if names.first?.caseInsensitiveCompare(title) == .orderedSame { names.removeFirst() }
            return Parts(path: names, labels: labels)
        }
    }

    static func text(title: String, _ parts: Parts) -> String {
        ([title] + parts.path).joined(separator: " > ") + (parts.labels.isEmpty ? "" : " · " + parts.labels)
    }

    static func headers(of sections: [(heading: String?, text: String)], title: String, properties: NoteProperties) -> [String] {
        parts(of: sections, title: title, properties: properties).map { text(title: title, $0) }
    }
}
