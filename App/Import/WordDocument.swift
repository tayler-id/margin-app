import Foundation

/// One element of a Word file's XML, named as the file writes it, such as w:p.
struct WordXML {
    var name: String
    var attributes: [String: String]
    var children: [WordXML] = []
    var text = ""

    func first(_ name: String) -> WordXML? { children.first { $0.name == name } }
    func all(_ name: String) -> [WordXML] { children.filter { $0.name == name } }

    /// The w:val of the child of that name, which is how Word writes a property's value.
    func value(_ name: String) -> String? { first(name)?.attributes["w:val"] }

    /// Whether an on-off property is on: there, and not set to 0, false or none.
    func on(_ name: String) -> Bool {
        guard let child = first(name) else { return false }
        return !["0", "false", "none"].contains(child.attributes["w:val"] ?? "")
    }

    /// Every element of that name under this one, at any depth, in the file's order.
    func every(_ name: String) -> [WordXML] {
        children.flatMap { ($0.name == name ? [$0] : []) + $0.every(name) }
    }

    /// The root element, or nil when the bytes are not XML.
    static func parse(_ data: Data) -> WordXML? {
        let builder = Builder()
        let parser = XMLParser(data: data)
        parser.delegate = builder
        return parser.parse() ? builder.root : nil
    }

    private final class Builder: NSObject, XMLParserDelegate {
        var root: WordXML?
        private var open: [WordXML] = []

        func parser(_ parser: XMLParser, didStartElement name: String, namespaceURI: String?, qualifiedName: String?, attributes: [String: String] = [:]) {
            open.append(WordXML(name: name, attributes: attributes))
        }

        func parser(_ parser: XMLParser, foundCharacters string: String) {
            if !open.isEmpty { open[open.count - 1].text += string }
        }

        func parser(_ parser: XMLParser, didEndElement name: String, namespaceURI: String?, qualifiedName: String?) {
            guard let done = open.popLast() else { return }
            if open.isEmpty { root = done } else { open[open.count - 1].children.append(done) }
        }
    }
}

/// A Word file read by Margin itself (M24.101), as the plain HTML `RichTextHTML` writes, so the
/// page's conversion and the callout are the ones every import has. macOS's reader gives no link
/// target and no heading style for such a file, and cannot see comments or tracked changes.
enum WordDocument {
    struct Unreadable: LocalizedError, Equatable {
        var errorDescription: String? { "This is not a Word file Margin can read." }
    }

    static func read(_ data: Data) throws -> RichTextHTML {
        let zip = try ZipArchive(data)
        guard let main = try zip.part("word/document.xml"), let body = WordXML.parse(main)?.first("w:body") else { throw Unreadable() }
        var reader = Reader(zip: zip)
        reader.load()
        reader.measure(body)
        reader.blocks(body.children)
        reader.finish()
        return RichTextHTML(html: reader.html, images: reader.images, losses: reader.counted(), headings: reader.workedOut)
    }

    /// How the reader marks a footnote where it is called, and its text at the end: words the page's converter passes through as they are.
    private static let noteMark = "margin-note:"
    private static let noteText = "margin-note-text:"

    /// Markdown with the reader's footnote marks turned into Markdown footnotes.
    static func footnoted(_ markdown: String) -> String {
        markdown
            .replacingOccurrences(of: "\(noteText)(\\d+): ", with: "[^$1]: ", options: .regularExpression)
            .replacingOccurrences(of: "\(noteMark)(\\d+):", with: "[^$1]", options: .regularExpression)
    }

    /// Fonts whose text is code. Word has no other mark for it.
    private static let fixedWidth: Set<String> = [
        "courier", "courier new", "consolas", "menlo", "monaco", "sf mono", "lucida console", "andale mono", "source code pro", "fira code", "jetbrains mono",
        "cascadia code", "cascadia mono", "dejavu sans mono", "liberation mono", "roboto mono", "ubuntu mono", "inconsolata",
    ]

    /// One paragraph's inline HTML as it is written. A link or a field's result is written into its own buffer, then wrapped.
    private struct Line {
        var buffers = [""]
        /// Fields that are open: what each was told to do, and whether its result has started.
        var fields: [(instruction: String, shown: Bool)] = []
        var heading = false
        var linked = false
        /// The paragraph's text as it is, and whether every run with text is in a fixed-width font.
        var plain = ""
        var fixedWidth = true
        /// The losses the last run of text had, so a phrase Word split into runs is one place.
        var running: Set<ImportLoss.Kind> = []
        var holdsMore = false

        mutating func write(_ html: String) {
            buffers[buffers.count - 1] += html
        }

        mutating func push() { buffers.append("") }
        mutating func pop() -> String { buffers.count > 1 ? buffers.removeLast() : "" }
    }

    private struct Reader {
        let zip: ZipArchive
        var html = ""
        var images: [ImportedImage] = []
        private var counts: [ImportLoss.Kind: Int] = [:]
        private var lists = HTMLLists()
        private var code: [String] = []
        /// A paragraph style's heading level, by the style's id.
        private var headings: [String: Int] = [:]
        private var styled = false
        /// Text sizes in half-points, as Word counts them: each style's, the file's default, and the sizes large enough to be a heading's, largest first.
        private var sizes: [String: Int] = [:]
        private var defaultSize = 20
        private var larger: [Int] = []
        /// How many headings were worked out from text size, for want of a heading style.
        var workedOut = 0
        /// Whether each level of a numbering is numbered, by the numbering's id.
        private var numbered: [String: [Int: Bool]] = [:]
        /// Where each relationship of the part being read points.
        private var targets: [String: String] = [:]
        private var noteTargets: [String: [String: String]] = [:]
        /// Footnotes and endnotes by "f" or "e" and their id, and the ones called, in the order called.
        private var notes: [String: WordXML] = [:]
        private var called: [String] = []

        init(zip: ZipArchive) { self.zip = zip }

        func counted() -> [ImportLoss] {
            ImportLoss.Kind.allCases.compactMap { kind in counts[kind].map { ImportLoss(kind: kind, places: $0) } }
        }

        private func xml(_ name: String) -> WordXML? {
            guard let data = try? zip.part(name) else { return nil }
            return WordXML.parse(data)
        }

        private func relationships(of part: String) -> [String: String] {
            var found: [String: String] = [:]
            for relationship in xml("word/_rels/\(part).rels")?.all("Relationship") ?? [] {
                if let id = relationship.attributes["Id"], let target = relationship.attributes["Target"] { found[id] = target }
            }
            return found
        }

        mutating func load() {
            targets = relationships(of: "document.xml")
            if let styles = xml("word/styles.xml") {
                styled = true
                var named: [String: Int] = [:]
                var based: [String: String] = [:]
                var sized: [String: Int] = [:]
                if let size = styles.first("w:docDefaults")?.first("w:rPrDefault")?.first("w:rPr")?.value("w:sz").flatMap({ Int($0) }) { defaultSize = size }
                for style in styles.all("w:style") {
                    guard let id = style.attributes["w:styleId"] else { continue }
                    if let size = style.first("w:rPr")?.value("w:sz").flatMap({ Int($0) }) { sized[id] = size }
                    let name = (style.value("w:name") ?? "").lowercased()
                    if name == "title" {
                        named[id] = 1
                    } else if name.hasPrefix("heading "), let level = Int(name.dropFirst(8)), (1...9).contains(level) {
                        named[id] = level
                    } else if let outline = style.first("w:pPr")?.value("w:outlineLvl").flatMap({ Int($0) }), (0...8).contains(outline) {
                        named[id] = outline + 1
                    }
                    if let parent = style.value("w:basedOn") { based[id] = parent }
                }
                // A style takes the level, and the size, of the first style it rests on that has one.
                func resolved(_ own: [String: Int]) -> [String: Int] {
                    var found: [String: Int] = [:]
                    for id in Set(own.keys).union(based.keys) {
                        var at: String? = id
                        for _ in 0..<10 {
                            guard let here = at else { break }
                            if let value = own[here] {
                                found[id] = value
                                break
                            }
                            at = based[here]
                        }
                    }
                    return found
                }
                headings = resolved(named)
                sizes = resolved(sized)
            }
            if let numbering = xml("word/numbering.xml") {
                var formats: [String: [Int: Bool]] = [:]
                for abstract in numbering.all("w:abstractNum") {
                    guard let id = abstract.attributes["w:abstractNumId"] else { continue }
                    for level in abstract.all("w:lvl") {
                        if let depth = level.attributes["w:ilvl"].flatMap({ Int($0) }) { formats[id, default: [:]][depth] = level.value("w:numFmt") != "bullet" }
                    }
                }
                for list in numbering.all("w:num") {
                    if let id = list.attributes["w:numId"], let abstract = list.value("w:abstractNumId") { numbered[id] = formats[abstract] ?? [:] }
                }
            }
            for (letter, part, element) in [("f", "footnotes.xml", "w:footnote"), ("e", "endnotes.xml", "w:endnote")] {
                noteTargets[letter] = relationships(of: part)
                for note in xml("word/\(part)")?.all(element) ?? [] {
                    if let id = note.attributes["w:id"] { notes[letter + id] = note }
                }
            }
            let comments = xml("word/comments.xml")?.all("w:comment").count ?? 0
            if comments > 0 { counts[.comments] = comments }
            let margins = zip.names.filter { $0.range(of: "^word/(header|footer)[0-9]*\\.xml$", options: .regularExpression) != nil }
                .filter { name in xml(name)?.every("w:t").contains { $0.text.contains { !$0.isWhitespace } } == true }
            if !margins.isEmpty { counts[.headersFooters] = margins.count }
        }

        /// The heading level of a paragraph: its own outline level, or its style's. Word's own style names are read when the file has no styles part.
        private func level(of properties: WordXML?) -> Int? {
            if let outline = properties?.value("w:outlineLvl").flatMap({ Int($0) }), (0...8).contains(outline) { return min(outline + 1, 6) }
            guard let style = properties?.value("w:pStyle") else { return nil }
            if styled { return headings[style].map { min($0, 6) } }
            if style == "Title" { return 1 }
            guard style.hasPrefix("Heading"), let level = Int(style.dropFirst(7)), (1...9).contains(level) else { return nil }
            return min(level, 6)
        }

        /// The sizes a paragraph's text is set in: each run's own, or its paragraph's style's, or the file's default.
        private func sizes(in paragraph: WordXML) -> Set<Int> {
            let base = paragraph.first("w:pPr")?.value("w:pStyle").flatMap { sizes[$0] } ?? defaultSize
            var found = Set<Int>()
            for run in paragraph.every("w:r") where run.all("w:t").contains(where: { $0.text.contains { !$0.isWhitespace } }) {
                found.insert(run.first("w:rPr")?.value("w:sz").flatMap { Int($0) } ?? base)
            }
            return found
        }

        private func listed(_ properties: WordXML?) -> Bool {
            properties?.first("w:numPr")?.value("w:numId").map { $0 != "0" } ?? false
        }

        /// Finds the size most of the text is in, and the sizes that mark a heading where no style does, as `RichTextHTML` does for macOS's reading.
        mutating func measure(_ body: WordXML) {
            var lengths: [Int: Int] = [:]
            var single = Set<Int>()
            for paragraph in body.every("w:p") {
                let base = paragraph.first("w:pPr")?.value("w:pStyle").flatMap { sizes[$0] } ?? defaultSize
                for run in paragraph.every("w:r") {
                    let length = run.all("w:t").reduce(0) { $0 + $1.text.filter { !$0.isWhitespace }.count }
                    if length > 0 { lengths[run.first("w:rPr")?.value("w:sz").flatMap { Int($0) } ?? base, default: 0] += length }
                }
            }
            for paragraph in body.all("w:p") where level(of: paragraph.first("w:pPr")) == nil && !listed(paragraph.first("w:pPr")) {
                let found = sizes(in: paragraph)
                if found.count == 1, let size = found.first { single.insert(size) }
            }
            let most = lengths.max { ($0.value, $0.key) < ($1.value, $1.key) }?.key ?? defaultSize
            larger = single.filter { Double($0) >= Double(most) * RichTextHTML.headingRatio }.sorted(by: >)
        }

        mutating func blocks(_ nodes: [WordXML]) {
            for node in nodes {
                switch node.name {
                case "w:p": paragraph(node)
                case "w:tbl": table(node)
                case "w:sdt": blocks(node.first("w:sdtContent")?.children ?? [])
                case "mc:AlternateContent": blocks(node.first("mc:Choice")?.children ?? [])
                default: break
                }
            }
        }

        mutating func finish() {
            html += lists.close()
            closeCode()
            for (index, key) in called.enumerated() {
                // A note's links are in its own part's relationships.
                targets = noteTargets[String(key.prefix(1))] ?? [:]
                let parts = (notes[key]?.all("w:p") ?? []).map { written($0).html.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
                html += "<p>\(WordDocument.noteText)\(index + 1): \(parts.joined(separator: " "))</p>\n"
            }
        }

        private mutating func closeCode() {
            guard !code.isEmpty else { return }
            html += "<pre>\(code.joined(separator: "\n"))</pre>\n"
            code = []
        }

        /// A paragraph's inline HTML, with what it needs to be placed.
        private mutating func written(_ node: WordXML, heading: Bool = false) -> (html: String, plain: String, fixedWidth: Bool, empty: Bool) {
            var line = Line()
            line.heading = heading
            inline(node.children, into: &line)
            let html = line.buffers.joined()
            let empty = !line.holdsMore && !line.plain.contains { !$0.isWhitespace }
            return (html, line.plain, line.fixedWidth, empty)
        }

        private mutating func paragraph(_ node: WordXML) {
            let properties = node.first("w:pPr")
            var level = level(of: properties)
            var guessed = false
            if level == nil, !listed(properties) {
                let found = sizes(in: node)
                if found.count == 1, let rank = found.first.flatMap({ larger.firstIndex(of: $0) }) {
                    level = min(rank + 1, 6)
                    guessed = true
                }
            }
            let line = written(node, heading: level != nil)
            guard !line.empty else { return }
            let numbering = properties?.first("w:numPr")
            if let list = numbering?.value("w:numId"), list != "0" {
                closeCode()
                let depth = numbering?.value("w:ilvl").flatMap { Int($0) } ?? 0
                html += lists.item(depth: depth + 1, ordered: numbered[list]?[depth] ?? false) + line.html
                return
            }
            // A mark typed into the text, as macOS writes a list, when it is the first thing in the paragraph's HTML as well.
            if level == nil, let match = RichTextHTML.typedMark?.firstMatch(in: line.plain, range: NSRange(location: 0, length: (line.plain as NSString).length)) {
                let mark = (line.plain as NSString).substring(with: match.range)
                if line.html.hasPrefix(mark) {
                    closeCode()
                    html += lists.item(depth: 1, ordered: match.range(at: 1).location == NSNotFound) + line.html.dropFirst(mark.count)
                    return
                }
            }
            html += lists.close()
            if line.fixedWidth, !line.plain.isEmpty {
                code.append(escaped(line.plain))
                return
            }
            closeCode()
            if let level {
                if guessed { workedOut += 1 }
                html += "<h\(level)>\(line.html)</h\(level)>\n"
            } else {
                if ["center", "right", "both", "distribute"].contains(properties?.value("w:jc") ?? "") { counts[.alignment, default: 0] += 1 }
                html += "<p>\(line.html)</p>\n"
            }
        }

        private mutating func table(_ node: WordXML) {
            html += lists.close()
            closeCode()
            html += "<table>\n"
            for row in node.all("w:tr") {
                var cells = ""
                for cell in row.all("w:tc") {
                    let properties = cell.first("w:tcPr")
                    if (properties?.value("w:gridSpan").flatMap { Int($0) } ?? 1) > 1 || properties?.value("w:vMerge") == "restart" { counts[.mergedCells, default: 0] += 1 }
                    // A table inside the cell gives its paragraphs too, so its text is kept.
                    let parts = cell.every("w:p").map { written($0).html }.filter { !$0.isEmpty }
                    cells += "<td>\(parts.joined(separator: "<br>"))</td>"
                }
                html += "<tr>\(cells)</tr>\n"
            }
            html += "</table>\n"
        }

        private func escaped(_ string: String, attribute: Bool = false) -> String {
            var out = string.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
            if attribute { out = out.replacingOccurrences(of: "\"", with: "&quot;") }
            return out
        }

        /// The address a field's instruction links to, as in ` HYPERLINK "https://example.com" `.
        private func link(in instruction: String) -> String? {
            guard let match = instruction.range(of: "^\\s*HYPERLINK\\s+\"[^\"]+\"", options: .regularExpression) else { return nil }
            let quoted = instruction[match]
            guard let open = quoted.firstIndex(of: "\"") else { return nil }
            return String(quoted[quoted.index(after: open)...].dropLast())
        }

        private func anchored(_ inner: String, to target: String?) -> String {
            guard let target, !inner.isEmpty else { return inner }
            return "<a href=\"\(escaped(target, attribute: true))\">\(inner)</a>"
        }

        private mutating func inline(_ nodes: [WordXML], into line: inout Line) {
            for node in nodes {
                switch node.name {
                case "w:r":
                    run(node, into: &line)
                case "w:hyperlink", "w:fldSimple":
                    // A link inside the file, to a bookmark, has no address and stays as its text.
                    let target = node.name == "w:hyperlink" ? node.attributes["r:id"].flatMap { targets[$0] } : link(in: node.attributes["w:instr"] ?? "")
                    let outer = line.linked
                    line.linked = target != nil || node.name == "w:hyperlink"
                    line.push()
                    inline(node.children, into: &line)
                    let inner = line.pop()
                    line.linked = outer
                    line.write(anchored(inner, to: target))
                case "w:ins", "w:moveTo":
                    counts[.trackedChanges, default: 0] += 1
                    inline(node.children, into: &line)
                case "w:del", "w:moveFrom":
                    counts[.trackedChanges, default: 0] += 1
                case "w:smartTag", "w:customXml":
                    inline(node.children, into: &line)
                case "w:sdt":
                    inline(node.first("w:sdtContent")?.children ?? [], into: &line)
                case "mc:AlternateContent":
                    inline(node.first("mc:Choice")?.children ?? [], into: &line)
                case "m:oMath", "m:oMathPara":
                    counts[.embedded, default: 0] += 1
                default:
                    break
                }
            }
        }

        private mutating func run(_ node: WordXML, into line: inout Line) {
            let properties = node.first("w:rPr")
            var text = ""
            var plain = ""
            var after = ""
            for child in node.children {
                switch child.name {
                case "w:t":
                    text += escaped(child.text)
                    plain += child.text
                case "w:tab":
                    text += "\t"
                    plain += "\t"
                case "w:br" where child.attributes["w:type"] == nil, "w:cr":
                    text += "<br>"
                case "w:noBreakHyphen":
                    text += "-"
                    plain += "-"
                case "w:drawing", "w:pict", "w:object":
                    after += image(child)
                case "mc:AlternateContent":
                    for inner in child.first("mc:Choice")?.children ?? [] where ["w:drawing", "w:pict", "w:object"].contains(inner.name) { after += image(inner) }
                case "w:footnoteReference", "w:endnoteReference":
                    let key = (child.name == "w:footnoteReference" ? "f" : "e") + (child.attributes["w:id"] ?? "")
                    guard notes[key] != nil else { break }
                    if !called.contains(key) { called.append(key) }
                    after += "\(WordDocument.noteMark)\((called.firstIndex(of: key) ?? 0) + 1):"
                case "w:fldChar":
                    switch child.attributes["w:fldCharType"] {
                    case "begin":
                        line.fields.append(("", false))
                        line.push()
                    case "separate":
                        if !line.fields.isEmpty { line.fields[line.fields.count - 1].shown = true }
                    case "end":
                        guard let field = line.fields.popLast() else { break }
                        let inner = line.pop()
                        line.linked = false
                        line.write(anchored(inner, to: link(in: field.instruction)))
                    default:
                        break
                    }
                case "w:instrText":
                    if let field = line.fields.last, !field.shown {
                        line.fields[line.fields.count - 1].instruction += child.text
                        // What a link's field shows is a link's text, whose underline and color are the link's own.
                        if link(in: line.fields[line.fields.count - 1].instruction) != nil { line.linked = true }
                    }
                default:
                    break
                }
            }
            if !after.isEmpty { line.holdsMore = true }
            guard !text.isEmpty else {
                line.write(after)
                return
            }
            let fonts = properties?.first("w:rFonts")?.attributes.values.map { $0.lowercased() } ?? []
            let fixed = fonts.contains { WordDocument.fixedWidth.contains($0) }
            if plain.contains(where: { !$0.isWhitespace }) {
                if !fixed { line.fixedWidth = false }
                var has: Set<ImportLoss.Kind> = []
                if !line.linked {
                    if properties?.on("w:u") == true { has.insert(.underline) }
                    if let color = properties?.value("w:color")?.lowercased(), color != "auto", color != "000000" { has.insert(.color) }
                }
                let fill = properties?.first("w:shd")?.attributes["w:fill"]?.lowercased()
                if properties?.on("w:highlight") == true || (fill != nil && fill != "auto" && fill != "ffffff") { has.insert(.highlight) }
                if ["superscript", "subscript"].contains(properties?.value("w:vertAlign") ?? "") { has.insert(.raised) }
                for kind in has.subtracting(line.running) { counts[kind, default: 0] += 1 }
                line.running = has
            }
            line.plain += plain
            if fixed { text = "<code>\(text)</code>" }
            if properties?.on("w:strike") == true || properties?.on("w:dstrike") == true { text = "<s>\(text)</s>" }
            if properties?.on("w:i") == true { text = "<i>\(text)</i>" }
            if properties?.on("w:b") == true, !line.heading { text = "<b>\(text)</b>" }
            line.write(text + after)
        }

        /// An image's place in the HTML when the file holds its bytes in a kind Margin keeps. Anything else drawn is counted and left out.
        private mutating func image(_ node: WordXML) -> String {
            let id = node.every("a:blip").first?.attributes["r:embed"] ?? node.every("v:imagedata").first?.attributes["r:id"]
            if let target = id.flatMap({ targets[$0] }) {
                let path = target.hasPrefix("/") ? String(target.dropFirst()) : "word/" + target
                if let type = RichTextHTML.imageTypes[(path as NSString).pathExtension.lowercased()], let data = try? zip.part(path) {
                    images.append(ImportedImage(data: data, mime: type))
                    let described = node.every("wp:docPr").first?.attributes["descr"] ?? ""
                    return "<img src=\"margin-import:\(images.count - 1)\" alt=\"\(escaped(described, attribute: true))\">"
                }
            }
            counts[.embedded, default: 0] += 1
            return ""
        }
    }
}
