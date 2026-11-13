import CryptoKit
import Foundation

/// One note of an Evernote export (M24.111).
struct EvernoteNote: Equatable, Sendable {
    struct Resource: Equatable, Sendable {
        /// The MD5 of the resource's bytes in small hex letters, which is how the note's content names it.
        var hash: String
        var mime: String
        var name: String
        /// Where the reader wrote the bytes.
        var file: URL
    }

    var title = ""
    /// The note's ENML, a document much like XHTML.
    var content = ""
    var tags: [String] = []
    var created: Date?
    var updated: Date?
    var resources: [Resource] = []
}

/// Reads an `.enex` file, by Evernote's own description of it at xml.evernote.com/pub/evernote-export4.dtd:
/// `note (title, content, created?, updated?, tag*, note-attributes?, task*, resource*)`, with a
/// resource's `data` as base64. The file carries no note ids, so a link from one note to another
/// cannot be followed.
enum EvernoteExport {
    struct Unreadable: LocalizedError, Equatable {
        var errorDescription: String? { "This is not an Evernote export Margin can read." }
    }

    /// A note's content as HTML for the page's converter, and what was found in it.
    struct Prepared: Equatable, Sendable {
        var html = ""
        /// The resources placed as images and as links to files, by their place in the note's list.
        var images: [Int] = []
        var files: [Int] = []
        var encrypted = 0
        var noteLinks = 0
    }

    /// The export's notes, in its order. The file is read as a stream, and each resource's bytes are
    /// written under `scratch` as they come, so neither the file nor its attachments are held whole.
    static func read(_ url: URL, scratch: URL) throws -> [EvernoteNote] {
        guard let stream = InputStream(url: url) else { throw Unreadable() }
        let reader = Reader(scratch: scratch)
        let parser = XMLParser(stream: stream)
        parser.delegate = reader
        guard parser.parse(), !reader.failed else { throw Unreadable() }
        return reader.notes
    }

    /// File name extensions for the kinds a resource with no name is most often.
    private static let kinds = NoteStore.imageExtensions.merging(["application/pdf": "pdf", "text/plain": "txt"]) { first, _ in first }

    /// One safe file name for a resource: the last part of the name it was given, cleaned as a note's name is, or one made from its kind.
    private static func fileName(_ given: String, mime: String) -> String {
        let last = (given as NSString).lastPathComponent
        let kind = (last as NSString).pathExtension
        let stem = (last as NSString).deletingPathExtension
        guard stem.contains(where: { $0 != "." && !$0.isWhitespace }) else { return "attachment." + (kinds[mime.lowercased()] ?? "bin") }
        return kind.isEmpty ? NoteName.clean(stem) : NoteName.clean(stem) + "." + kind
    }

    private final class Reader: NSObject, XMLParserDelegate {
        let scratch: URL
        var notes: [EvernoteNote] = []
        var failed = false
        private var open: [String] = []
        private var text = ""
        private var note: EvernoteNote?
        private var bytes: Data?
        private var mime = ""
        private var name = ""
        private let dates: DateFormatter = {
            let formatter = DateFormatter()
            formatter.locale = Locale(identifier: "en_US_POSIX")
            formatter.timeZone = TimeZone(identifier: "UTC")
            formatter.dateFormat = "yyyyMMdd'T'HHmmss'Z'"
            return formatter
        }()

        init(scratch: URL) { self.scratch = scratch }

        func parser(_ parser: XMLParser, didStartElement element: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String] = [:]) {
            // A file whose outermost element is another is no export, whatever is inside it.
            if open.isEmpty, element != "en-export" {
                failed = true
                parser.abortParsing()
                return
            }
            open.append(element)
            text = ""
            if element == "note" { note = EvernoteNote() }
            if element == "resource" { (bytes, mime, name) = (nil, "", "") }
        }

        func parser(_ parser: XMLParser, foundCharacters string: String) { text += string }

        func parser(_ parser: XMLParser, foundCDATA block: Data) { text += String(decoding: block, as: UTF8.self) }

        func parser(_ parser: XMLParser, didEndElement element: String, namespaceURI: String?, qualifiedName: String?) {
            open.removeLast()
            let value = text.trimmingCharacters(in: .whitespacesAndNewlines)
            switch (element, open.last) {
            case ("title", "note"): note?.title = value
            case ("content", "note"): note?.content = value
            case ("created", "note"): note?.created = dates.date(from: value)
            case ("updated", "note"): note?.updated = dates.date(from: value)
            case ("tag", "note"): note?.tags.append(value)
            case ("data", "resource"): bytes = Data(base64Encoded: text, options: .ignoreUnknownCharacters)
            case ("mime", "resource"): mime = value
            case ("file-name", "resource-attributes"): name = value
            case ("resource", "note"):
                guard let bytes, let held = note else { break }
                // Each resource has a folder of its own, so two of one name do not meet.
                let file = scratch.appendingPathComponent("\(notes.count)-\(held.resources.count)").appendingPathComponent(EvernoteExport.fileName(name, mime: mime))
                do {
                    try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
                    try bytes.write(to: file)
                    let hash = Insecure.MD5.hash(data: bytes).map { String(format: "%02x", $0) }.joined()
                    note?.resources.append(EvernoteNote.Resource(hash: hash, mime: mime, name: file.lastPathComponent, file: file))
                } catch {
                    failed = true
                    parser.abortParsing()
                }
            case ("note", _):
                if let note { notes.append(note) }
                note = nil
            default: break
            }
            text = ""
        }
    }

    private static func regex(_ pattern: String) -> NSRegularExpression? { try? NSRegularExpression(pattern: pattern, options: [.caseInsensitive]) }

    /// `text` with each match of `pattern` replaced by what `replacement` gives for its first group.
    private static func replacing(_ pattern: String, in text: String, with replacement: (String) -> String) -> String {
        guard let regex = regex(pattern) else { return text }
        let whole = text as NSString
        var out = ""
        var at = 0
        for match in regex.matches(in: text, range: NSRange(location: 0, length: whole.length)) {
            out += whole.substring(with: NSRange(location: at, length: match.range.location - at))
            out += replacement(match.numberOfRanges > 1 && match.range(at: 1).location != NSNotFound ? whole.substring(with: match.range(at: 1)) : "")
            at = NSMaxRange(match.range)
        }
        return out + whole.substring(from: at)
    }

    private static func escaped(_ string: String) -> String {
        string.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
    }

    /// How a to-do is marked for the page to pass through, and found again in the Markdown.
    private static let todo = "margin-todo:"

    /// A note's content ready for the page. An `en-media` becomes an image or a link to its file, by the
    /// MD5 that names its resource. A to-do becomes a mark the Markdown is finished from. An encrypted
    /// passage is left out and counted. A resource the content never places is added at the end.
    static func html(of note: EvernoteNote) -> Prepared {
        var prepared = Prepared()
        func placed(_ index: Int) -> String {
            let resource = note.resources[index]
            if NoteStore.imageExtensions[resource.mime.lowercased()] != nil {
                if !prepared.images.contains(index) { prepared.images.append(index) }
                return "<img src=\"margin-import:\(index)\" alt=\"\">"
            }
            if !prepared.files.contains(index) { prepared.files.append(index) }
            return "<a href=\"margin-file:\(index)\">\(escaped(resource.name))</a>"
        }
        var html = note.content.replacingOccurrences(of: "^\\s*(<\\?xml[^>]*\\?>\\s*)?(<!DOCTYPE[^>]*>\\s*)?", with: "", options: .regularExpression)
        prepared.encrypted = regex("<en-crypt\\b[^>]*>[\\s\\S]*?</en-crypt>")?.numberOfMatches(in: html, range: NSRange(location: 0, length: (html as NSString).length)) ?? 0
        html = replacing("<en-crypt\\b[^>]*>[\\s\\S]*?</en-crypt>", in: html) { _ in "" }
        html = replacing("<en-media\\b([^>]*)>(?:\\s*</en-media>)?", in: html) { attributes in
            guard let hash = attributes.range(of: "hash=\"[0-9a-fA-F]{32}\"", options: .regularExpression).map({ attributes[$0].dropFirst(6).dropLast().lowercased() }),
                  let index = note.resources.firstIndex(where: { $0.hash == hash }) else { return "" }
            return placed(index)
        }
        html = replacing("<en-todo\\b([^>]*)>(?:\\s*</en-todo>)?", in: html) { attributes in
            "\(todo)\(attributes.range(of: "checked=\"true\"", options: .caseInsensitive) == nil ? "o" : "x"):"
        }
        prepared.noteLinks = regex("href=\"(?:evernote:///|https://[^\"/]+/shard/[^\"]*/nl/)")?.numberOfMatches(in: html, range: NSRange(location: 0, length: (html as NSString).length)) ?? 0
        for index in note.resources.indices where !prepared.images.contains(index) && !prepared.files.contains(index) {
            html += "<p>\(placed(index))</p>"
        }
        prepared.html = html
        return prepared
    }

    /// The note that says what came from an export. It goes into the new folder.
    static func report(name: String, notes: Int, images: Int, files: Int, losses: [ImportLoss], encrypted: Int, noteLinks: Int, unread: [String]) -> String {
        func count(_ number: Int, _ one: String, _ many: String) -> String { "\(number) \(number == 1 ? one : many)" }
        var lines = ["# Imported from \(name)", "", "- \(count(notes, "note", "notes")) came in, with \(count(images, "image", "images")) and \(count(files, "file", "files")) in the attachments folder.", "- \(ImportReport.notKept(losses))"]
        if encrypted > 0 { lines.append("- \(count(encrypted, "encrypted passage was", "encrypted passages were")) left out.") }
        if noteLinks == 1 { lines.append("- 1 link to another Evernote note stays as it was written. The export names no note it could go to.") }
        if noteLinks > 1 { lines.append("- \(noteLinks) links to other Evernote notes stay as they were written. The export names no note they could go to.") }
        if !unread.isEmpty { lines.append("- \(count(unread.count, "note", "notes")) could not be converted: \(unread.prefix(10).map { "`\($0)`" }.joined(separator: ", "))\(unread.count > 10 ? " and \(unread.count - 10) more" : "")") }
        return lines.joined(separator: "\n") + "\n"
    }

    /// The Markdown the page gave, with each to-do mark as a task and the note's tags in front matter.
    static func finished(_ markdown: String, tags: [String]) -> String {
        var text = markdown
        for (mark, box) in [("x", "[x]"), ("o", "[ ]")] {
            // At a line's start, in a list or not, a to-do is a task item. Anywhere else it is the box alone.
            text = text.replacingOccurrences(of: "(?m)^(\\s*)(?:[-*+] )?\(todo)\(mark): ?", with: "$1- \(box) ", options: .regularExpression)
            text = text.replacingOccurrences(of: "\(todo)\(mark): ?", with: "\(box) ", options: .regularExpression)
        }
        guard !tags.isEmpty else { return text }
        let quoted = tags.map { "\"" + $0.replacingOccurrences(of: "\\", with: "\\\\").replacingOccurrences(of: "\"", with: "\\\"").components(separatedBy: .newlines).joined(separator: " ") + "\"" }
        return "---\ntags: [\(quoted.joined(separator: ", "))]\n---\n\n" + text
    }
}
