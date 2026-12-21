import Foundation

/// A folder of notes from another app, planned into a new folder of the notes folder (M24.11).
/// The plan is made from the list of paths alone, whether they are a folder's files or a zip's
/// parts, and a path is never trusted to stay inside the folder.
struct Migration: Equatable, Sendable {
    struct Move: Equatable, Sendable {
        /// The file's path in what was chosen, and its path under the new folder, each with "/" between names.
        var from: String
        var to: String
        var isNote: Bool
    }

    var moves: [Move] = []
    /// Files that do not come: hidden ones, an app's own settings, a bundle's info.json, and any path that would leave the folder.
    var left: [String] = []
    /// How many files' own names lost an id an export had added.
    var renamed = 0

    private static let noteKinds: Set<String> = ["md", "markdown"]
    /// Names that are an app's or a tool's own, and never notes.
    static let settings: Set<String> = ["__MACOSX", "node_modules"]
    /// 32 letters and digits at a name's end, after a space or a hyphen or nothing, which is how the
    /// Obsidian importer's source says Notion ends the names of the files it exports.
    private static let exportID = try? NSRegularExpression(pattern: "^(.+?)[ -]?[a-z0-9]{32}$")

    /// A name without an export's id, or the name itself when it has none.
    private static func plain(_ name: String, isFile: Bool) -> String {
        let kind = isFile ? (name as NSString).pathExtension : ""
        let stem = kind.isEmpty ? name : String(name.dropLast(kind.count + 1))
        guard let match = exportID?.firstMatch(in: stem, range: NSRange(location: 0, length: (stem as NSString).length)) else { return name }
        let kept = (stem as NSString).substring(with: match.range(at: 1))
        return kind.isEmpty ? kept : "\(kept).\(kind)"
    }

    /// Where a file inside a TextBundle goes: its text beside a folder of its assets, both named for the bundle. Nil for its info.json.
    private static func unbundled(_ names: [String]) -> (names: [String], isNote: Bool)? {
        guard let at = names.firstIndex(where: { $0.lowercased().hasSuffix(".textbundle") }), at < names.count - 1 else { return (names, false) }
        let bundle = String(names[at].dropLast(11))
        let inside = Array(names[(at + 1)...])
        let before = Array(names[..<at])
        if inside.count == 1, inside[0].lowercased().hasPrefix("text.") { return (before + [bundle + ".md"], true) }
        if inside == ["info.json"] { return nil }
        return (before + [bundle] + (inside[0].lowercased() == "assets" ? Array(inside.dropFirst()) : inside), false)
    }

    static func plan(_ paths: [String]) -> Migration {
        var plan = Migration()
        var placed: [(from: String, names: [String], isNote: Bool)] = []
        for path in paths.sorted() {
            let names = path.components(separatedBy: "/")
            // An empty name is a doubled or a leading slash. A name that starts with a dot is hidden, and . and .. are such names,
            // so no path that comes can climb out of the folder.
            guard !names.contains(where: { $0.isEmpty || $0.hasPrefix(".") || settings.contains($0) }), let file = unbundled(names) else {
                plan.left.append(path)
                continue
            }
            placed.append((path, file.names, file.isNote || noteKinds.contains((path as NSString).pathExtension.lowercased())))
        }
        // A name that needs no change is placed first, so one that would take its place keeps its id.
        var taken = Set<String>()
        var settled: [(from: String, names: [String], isNote: Bool)] = []
        let stripped = placed.map { file in file.names.enumerated().map { plain($1, isFile: $0 == file.names.count - 1) } }
        for pass in [true, false] {
            for (file, wanted) in zip(placed, stripped) where (wanted == file.names) == pass {
                var names = wanted
                if !taken.insert(names.joined(separator: "/").lowercased()).inserted {
                    names[names.count - 1] = file.names[file.names.count - 1]
                    taken.insert(names.joined(separator: "/").lowercased())
                } else if names.last != file.names.last {
                    plan.renamed += 1
                }
                settled.append((file.from, names, file.isNote))
            }
        }
        // One folder that wraps everything is what a zip or an export adds, and the new folder stands in for it.
        let wrapped = settled.count > 0 && settled.allSatisfy { $0.names.count > 1 && $0.names[0] == settled[0].names[0] }
        plan.moves = settled.map { Move(from: $0.from, to: $0.names.dropFirst(wrapped ? 1 : 0).joined(separator: "/"), isNote: $0.isNote) }.sorted { $0.to < $1.to }
        return plan
    }

    /// The folder a path is in, as its names.
    private static func folder(of path: String) -> [String] { Array(path.components(separatedBy: "/").dropLast()) }

    /// A note's text with each link to a file that moved pointed at where it went, how many such links there were, and
    /// the links that point at a file that is not among what came. Links in code, web links and links inside the note are left.
    func settled(_ text: String, of move: Move) -> (text: String, links: Int, missing: [String]) {
        let places = Dictionary(moves.map { ($0.from.lowercased(), $0.to) }) { first, _ in first }
        let chars = Array(text)
        let code = LinkRewrite.codeMask(chars)
        var output = ""
        var links = 0
        var missing: [String] = []
        var i = 0
        while i < chars.count {
            if !code[i], chars[i] == "]", i + 1 < chars.count, chars[i + 1] == "(", let destination = LinkRewrite.destination(chars, from: i + 2) {
                let href = destination.href
                let path = String(href.prefix { $0 != "#" && $0 != "?" })
                if !path.isEmpty, !path.hasPrefix("/"), URL(string: href)?.scheme == nil, let decoded = destination.angled ? path : path.removingPercentEncoding {
                    var names = Self.folder(of: move.from)
                    var inside = true
                    for name in decoded.components(separatedBy: "/") where !name.isEmpty && name != "." {
                        if name != ".." { names.append(name) } else if names.popLast() == nil { inside = false }
                    }
                    if inside, let place = places[names.joined(separator: "/").lowercased()] {
                        let link = ImportReport.link(fromFolder: Self.folder(of: move.to).joined(separator: "/"), to: place)
                        let written = (destination.angled ? link.removingPercentEncoding ?? link : link) + href.dropFirst(path.count)
                        if written != href {
                            output += "](" + (destination.angled ? "<\(written)>" : written)
                            links += 1
                            i = destination.end
                            continue
                        }
                    } else {
                        missing.append(href)
                    }
                }
            }
            output.append(chars[i])
            i += 1
        }
        return (links == 0 ? text : output, links, missing)
    }

    /// The note that says what came. It goes into the new folder.
    static func report(name: String, notes: Int, others: Int, renamed: Int, links: Int, missing: [(note: String, link: String)], left: [String]) -> String {
        var lines = ["# Imported from \(name)", "", "- \(notes) \(notes == 1 ? "note" : "notes") and \(others) other \(others == 1 ? "file" : "files") came in."]
        if renamed > 0 { lines.append("- \(renamed) \(renamed == 1 ? "name" : "names") lost the id an export had added.") }
        if links > 0 { lines.append(links == 1 ? "- 1 link was pointed at where the file went." : "- \(links) links were pointed at where the files went.") }
        if !missing.isEmpty {
            lines.append("- \(missing.count) \(missing.count == 1 ? "link points" : "links point") at a file that did not come:")
            lines += missing.prefix(20).map { "  - `\($0.note)`: `\($0.link)`" }
            if missing.count > 20 { lines.append("  - and \(missing.count - 20) more") }
        }
        if !left.isEmpty {
            let named = left.prefix(10).map { "`\($0)`" }.joined(separator: ", ")
            lines.append("- \(left.count) \(left.count == 1 ? "file was" : "files were") left behind: \(named)\(left.count > 10 ? " and \(left.count - 10) more" : "")")
        }
        return lines.joined(separator: "\n") + "\n"
    }
}
