/// How the move and merge sheets count links by note (M24.18, M24.181).
enum LinkCountWords {
    /// How many notes a sheet names before it counts the rest.
    static let named = 5

    /// "1 link in 1 note points" or "4 links in 2 notes point".
    static func counted(_ notes: [AppModel.LinkCount]) -> String {
        let total = notes.reduce(0) { $0 + $1.count }
        let links = total == 1 ? "1 link" : "\(total) links"
        let noted = notes.count == 1 ? "1 note" : "\(notes.count) notes"
        return "\(links) in \(noted) \(total == 1 ? "points" : "point")"
    }

    /// "Draft 3, Plan 1", with five notes named and then "and 2 more notes".
    static func listed(_ notes: [AppModel.LinkCount]) -> String {
        let rest = notes.count - named
        let more = rest > 0 ? [rest == 1 ? "and 1 more note" : "and \(rest) more notes"] : []
        return (notes.prefix(named).map { "\($0.title) \($0.count)" } + more).joined(separator: ", ")
    }
}
