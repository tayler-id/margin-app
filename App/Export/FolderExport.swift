import AppKit
import Foundation

/// Export Notes Folder… (M24.28): every note Margin lists and every file inside the notes folder a
/// note names, copied byte for byte at its own path into a new folder.
enum FolderExport {
    struct Outcome: Equatable, Sendable {
        var notes: Int
        var files: Int
        var leftOut: Int
        /// Encrypted notes an HTML export left out, since a page would hold their words (M42.F4).
        var sealed = 0
    }

    enum Format: Sendable { case markdown, html }

    /// The path from one page to another, each part percent-encoded, climbing only as far as it must.
    static func relative(from page: String, to target: String) -> String {
        let from = page.split(separator: "/").dropLast().map(String.init)
        let to = target.split(separator: "/").map(String.init)
        let shared = zip(from, to.dropLast()).prefix { $0 == $1 }.count
        let parts = Array(repeating: "..", count: from.count - shared) + to.dropFirst(shared)
        return parts.map { $0.addingPercentEncoding(withAllowedCharacters: segment) ?? $0 }.joined(separator: "/")
    }

    private static let segment = CharacterSet.urlPathAllowed.subtracting(CharacterSet(charactersIn: "/"))

    /// A note's page in the export: its path with .html in place of its extension.
    static func page(of note: String) -> String { (note as NSString).deletingPathExtension + ".html" }

    /// A page's HTML with each wikilink pointing at its note's page, each relative link to a .md
    /// file at its .html, and each picture from the notes folder at its copied file. A wikilink to
    /// no note, or to a heading of its own page, keeps href="#".
    static func pageLinks(_ html: String, at page: String, notePath: (String) -> String?) -> String {
        var out = replacing(html, ##"(<a class="wikilink[^"]*" href=")#(" data-target="([^"]*)")"##) { groups in
            let target = unescaped(groups[3])
            let name = String(target.prefix { $0 != "#" })
            let fragment = target.firstIndex(of: "#").map { slug(String(target[target.index(after: $0)...])) }.flatMap { $0.isEmpty ? nil : "#" + ($0.addingPercentEncoding(withAllowedCharacters: .urlFragmentAllowed) ?? $0) } ?? ""
            if name.isEmpty { return fragment.isEmpty ? groups[0] : groups[1] + escaped(fragment) + groups[2] }
            guard let note = notePath(name) else { return groups[0] }
            return groups[1] + escaped(relative(from: page, to: self.page(of: note)) + fragment) + groups[2]
        }
        out = replacing(out, ##"(href=")([^"#?:]+)\.md((?:#[^"]*)?")"##) { groups in
            groups[2].hasPrefix("/") ? groups[0] : groups[1] + groups[2] + ".html" + groups[3]
        }
        out = replacing(out, ##"(src=")margin-file:///([^"]*)(")"##) { groups in
            groups[1] + escaped(relative(from: page, to: groups[2].removingPercentEncoding ?? groups[2])) + groups[3]
        }
        return out
    }

    /// The id a flavor's heading anchors give a heading, GitHub's slug as web/src/flavors/rules.ts
    /// makes it: lowercase, only letters, marks, numbers, connectors, spaces and hyphens, and each
    /// space a hyphen.
    static func slug(_ heading: String) -> String {
        let kept = heading.lowercased().unicodeScalars.filter { scalar in
            switch scalar.properties.generalCategory {
            case .uppercaseLetter, .lowercaseLetter, .titlecaseLetter, .modifierLetter, .otherLetter,
                 .nonspacingMark, .spacingMark, .enclosingMark, .decimalNumber, .letterNumber, .otherNumber, .connectorPunctuation: true
            default: scalar == " " || scalar == "-"
            }
        }
        return String(String.UnicodeScalarView(kept)).replacingOccurrences(of: " ", with: "-")
    }

    /// index.html: each note's page under its folder, the folder's own notes first, folders and
    /// notes in Finder's order.
    static func index(_ pages: [(path: String, title: String)], title: String) -> String {
        let byFolder = Dictionary(grouping: pages) { ($0.path as NSString).deletingLastPathComponent }
        let folders = byFolder.keys.sorted { $0.isEmpty || (!$1.isEmpty && $0.localizedStandardCompare($1) == .orderedAscending) }
        var body = "<h1>\(escaped(title))</h1>"
        for folder in folders {
            if !folder.isEmpty { body += "<h2>\(escaped(folder))</h2>" }
            let items = (byFolder[folder] ?? []).sorted { $0.title.localizedStandardCompare($1.title) == .orderedAscending }
            body += "<ul>" + items.map { "<li><a href=\"\(escaped(relative(from: "index.html", to: $0.path)))\">\(escaped($0.title))</a></li>" }.joined() + "</ul>"
        }
        return "<!doctype html><html lang=\"en\"><head><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width, initial-scale=1\"><title>\(escaped(title))</title></head><body>\(body)</body></html>"
    }

    private static func escaped(_ text: String) -> String {
        text.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;").replacingOccurrences(of: "\"", with: "&quot;")
    }

    private static func unescaped(_ text: String) -> String {
        text.replacingOccurrences(of: "&quot;", with: "\"").replacingOccurrences(of: "&#39;", with: "'").replacingOccurrences(of: "&lt;", with: "<").replacingOccurrences(of: "&gt;", with: ">").replacingOccurrences(of: "&amp;", with: "&")
    }

    /// `text` with each match of `pattern` replaced by what `with` makes of its groups, the whole match first.
    private static func replacing(_ text: String, _ pattern: String, with: ([String]) -> String) -> String {
        guard let regex = try? NSRegularExpression(pattern: pattern) else { return text }
        let source = text as NSString
        let result = NSMutableString(string: text)
        for match in regex.matches(in: text, range: NSRange(location: 0, length: source.length)).reversed() {
            let groups = (0..<match.numberOfRanges).map { match.range(at: $0).location == NSNotFound ? "" : source.substring(with: match.range(at: $0)) }
            result.replaceCharacters(in: match.range, with: with(groups))
        }
        return result as String
    }

    /// Writes each page at its path, then copies `assets` as the Markdown export does, then
    /// index.html. `leftOut` counts the notes iCloud kept that were never drawn.
    static func writeSite(pages: [(path: String, title: String, html: String)], assets: [String], leftOut: Int, title: String, from root: URL, to folder: URL, isOnThisMac: (URL) -> Bool = BackupStore.downloaded, trash: (URL) throws -> URL) throws -> Outcome {
        var outcome = try write(notes: [], assets: assets, from: root, to: folder, isOnThisMac: isOnThisMac, trash: trash)
        for page in pages {
            let url = folder.appendingPathComponent(page.path)
            try FileManager.default.createDirectory(at: url.deletingLastPathComponent(), withIntermediateDirectories: true)
            try Data(page.html.utf8).write(to: url, options: .atomic)
        }
        try Data(index(pages.map { ($0.path, $0.title) }, title: title).utf8).write(to: folder.appendingPathComponent("index.html"), options: .atomic)
        outcome.notes = pages.count
        outcome.leftOut += leftOut
        return outcome
    }

    /// "Exported 412 notes and 37 files.", with the singulars, and how many iCloud left out.
    static func words(_ outcome: Outcome) -> String {
        let notes = outcome.notes == 1 ? "1 note" : "\(outcome.notes) notes"
        let files = outcome.files == 1 ? "1 file" : "\(outcome.files) files"
        let left = outcome.leftOut == 0 ? "" : " Left out \(outcome.leftOut) that iCloud has not put on this Mac."
        let sealed = outcome.sealed == 0 ? "" : outcome.sealed == 1 ? " Left out 1 encrypted note." : " Left out \(outcome.sealed) encrypted notes."
        return "Exported \(notes) and \(files).\(left)\(sealed)"
    }

    /// Copies `notes` and then `assets`, paths in `root`, into `folder`. A path with a hidden part,
    /// one that leaves `root`, and one that is missing are passed over, and one iCloud has not put
    /// on this Mac is counted as left out. The folder may not be the notes folder, sit inside it or
    /// hold it, and one already there, which the save panel's Replace confirmed, goes to the Trash.
    static func write(notes: [String], assets: [String], from root: URL, to folder: URL, isOnThisMac: (URL) -> Bool = BackupStore.downloaded, trash: (URL) throws -> URL) throws -> Outcome {
        let files = FileManager.default
        let notesPath = root.standardizedFileURL.resolvingSymlinksInPath().path
        let target = folder.standardizedFileURL.resolvingSymlinksInPath().path
        guard target != notesPath, !target.hasPrefix(notesPath + "/"), !notesPath.hasPrefix(target + "/") else { throw Exporter.MarkdownExportError.overlapsNotes }
        if files.fileExists(atPath: folder.path) { _ = try trash(folder) }
        try files.createDirectory(at: folder, withIntermediateDirectories: true)
        /// True when it copied the path, false when iCloud has not put it on this Mac, nil when it passed over it.
        func copy(_ path: String) throws -> Bool? {
            guard !path.split(separator: "/").contains(where: { $0.hasPrefix(".") }) else { return nil }
            let source = root.appendingPathComponent(path).standardizedFileURL
            guard source.resolvingSymlinksInPath().path.hasPrefix(notesPath + "/") else { return nil }
            guard files.fileExists(atPath: source.path) else {
                let placeholder = source.deletingLastPathComponent().appendingPathComponent(".\(source.lastPathComponent).icloud")
                return files.fileExists(atPath: placeholder.path) ? false : nil
            }
            guard isOnThisMac(source) else { return false }
            let destination = folder.appendingPathComponent(path)
            try files.createDirectory(at: destination.deletingLastPathComponent(), withIntermediateDirectories: true)
            try files.copyItem(at: source, to: destination)
            return true
        }
        var outcome = Outcome(notes: 0, files: 0, leftOut: 0)
        for path in notes {
            switch try copy(path) {
            case true?: outcome.notes += 1
            case false?: outcome.leftOut += 1
            case nil: break
            }
        }
        for path in Set(assets).subtracting(notes).sorted() {
            switch try copy(path) {
            case true?: outcome.files += 1
            case false?: outcome.leftOut += 1
            case nil: break
            }
        }
        return outcome
    }
}

/// The save panel for Export Notes Folder…, for a folder named for the notes folder, with a
/// format menu: Markdown copies the notes, and HTML writes each as a page (M24.281).
@MainActor enum FolderExportPanel {
    static func ask(name: String, over window: NSWindow) async -> (url: URL, format: FolderExport.Format)? {
        let save = NSSavePanel()
        save.canCreateDirectories = true
        save.nameFieldStringValue = name
        save.message = "Margin writes each note and the files the notes name into a new folder."
        let format = NSPopUpButton(frame: .zero, pullsDown: false)
        format.addItems(withTitles: ["Markdown", "HTML"])
        let row = NSStackView(views: [NSTextField(labelWithString: "Format:"), format])
        row.edgeInsets = NSEdgeInsets(top: 8, left: 12, bottom: 8, right: 12)
        save.accessoryView = row
        guard await save.beginSheetModal(for: window) == .OK, let url = save.url else { return nil }
        return (url, format.indexOfSelectedItem == 1 ? .html : .markdown)
    }
}
