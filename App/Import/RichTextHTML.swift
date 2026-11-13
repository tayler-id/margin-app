import AppKit

/// One thing an import could not carry into Markdown, and in how many places (M24.10).
struct ImportLoss: Equatable, Sendable, Codable {
    enum Kind: String, Codable, CaseIterable, Sendable {
        case color, highlight, underline, raised, alignment, mergedCells, embedded, images
        /// What only Margin's own reading of a Word file can see (M24.101).
        case comments, trackedChanges, headersFooters
    }

    var kind: Kind
    var places: Int
}

/// An image a document held, to be written into the attachments folder.
struct ImportedImage: Equatable, Sendable {
    var data: Data
    var mime: String
}

/// The lists that are open while HTML is written, outermost first, as whether each is numbered.
struct HTMLLists {
    private var open: [Bool] = []

    /// What closes the lists deeper than `depth`.
    mutating func close(to depth: Int = 0) -> String {
        var html = ""
        while open.count > depth {
            html += "</li>\n\(open.removeLast() ? "</ol>" : "</ul>")\n"
        }
        return html
    }

    /// What opens an item `depth` lists deep, from 1. The item is left open, for a list that may come inside it.
    mutating func item(depth: Int, ordered: Bool) -> String {
        var html = close(to: depth)
        if open.count == depth, open.last != ordered { html += close(to: depth - 1) }
        if open.count == depth { html += "</li>\n" }
        while open.count < depth {
            if !open.isEmpty { html += "\n" }
            html += ordered ? "<ol>\n" : "<ul>\n"
            open.append(ordered)
        }
        return html + "<li>"
    }
}

/// Rich text as plain HTML the page's converter reads, with what was dropped on the way.
struct RichTextHTML: Equatable, Sendable {
    var html: String
    var images: [ImportedImage]
    var losses: [ImportLoss]
    /// How many headings were worked out from text size.
    var headings: Int

    /// The kinds of image the attachments folder takes, by file name extension.
    static let imageTypes = ["png": "image/png", "jpg": "image/jpeg", "jpeg": "image/jpeg", "gif": "image/gif", "tiff": "image/tiff", "tif": "image/tiff", "heic": "image/heic", "webp": "image/webp"]

    /// A heading is a line set this much larger than most of the text, since macOS's reader never marks one.
    static let headingRatio = 1.15

    /// A list mark typed into the text, as macOS writes one: a tab, a bullet or a number, a tab. The first group is the bullet.
    static let typedMark = try? NSRegularExpression(pattern: "^\\t(?:([\\u2022\\u25e6\\u25aa\\u2023\\u2043-])|\\d+[.)]?)\\t")

    static func convert(_ text: NSAttributedString) -> RichTextHTML {
        var writer = Writer(text: text)
        writer.write()
        return RichTextHTML(html: writer.html, images: writer.images, losses: writer.counted(), headings: writer.headings)
    }

    private struct Paragraph {
        /// The paragraph's text without its line end, and without a list mark macOS wrote as text.
        var range: NSRange
        var style: NSParagraphStyle?
        /// How deep in lists the paragraph is, from 1, and whether its list is numbered. Nil outside a list.
        var list: (depth: Int, ordered: Bool)?
        var cell: NSTextTableBlock?
        /// The one text size the paragraph is set in, when it has one.
        var size: CGFloat?
        var fixedWidth: Bool
    }

    private struct Writer {
        let text: NSAttributedString
        var html = ""
        var images: [ImportedImage] = []
        var headings = 0
        private var counts: [ImportLoss.Kind: Int] = [:]
        private var lists = HTMLLists()
        private var code: [String] = []

        init(text: NSAttributedString) { self.text = text }

        func counted() -> [ImportLoss] {
            ImportLoss.Kind.allCases.compactMap { kind in counts[kind].map { ImportLoss(kind: kind, places: $0) } }
        }

        private var string: NSString { text.string as NSString }

        private static let bullets: Set<NSTextList.MarkerFormat> = [.box, .check, .circle, .diamond, .disc, .hyphen, .square]

        private func paragraphs() -> [Paragraph] {
            var found: [Paragraph] = []
            var at = 0
            while at < string.length {
                let whole = string.paragraphRange(for: NSRange(location: at, length: 0))
                at = NSMaxRange(whole)
                var range = whole
                while range.length > 0, let last = Unicode.Scalar(string.character(at: NSMaxRange(range) - 1)), CharacterSet.newlines.contains(last), last != "\u{2028}" { range.length -= 1 }
                let style = text.attribute(.paragraphStyle, at: whole.location, effectiveRange: nil) as? NSParagraphStyle
                var list: (depth: Int, ordered: Bool)?
                if let last = style?.textLists.last { list = (style?.textLists.count ?? 1, !Self.bullets.contains(last.markerFormat)) }
                if let match = RichTextHTML.typedMark?.firstMatch(in: text.string, range: range) {
                    if list == nil { list = (1, match.range(at: 1).location == NSNotFound) }
                    range = NSRange(location: NSMaxRange(match.range), length: NSMaxRange(range) - NSMaxRange(match.range))
                }
                guard string.substring(with: range).contains(where: { !$0.isWhitespace }) else { continue }
                var sizes = Set<CGFloat>()
                var fixedWidth = true
                text.enumerateAttribute(.font, in: range) { value, run, _ in
                    guard string.substring(with: run).contains(where: { !$0.isWhitespace }) else { return }
                    let font = value as? NSFont
                    sizes.insert(font?.pointSize ?? 0)
                    if font?.fontDescriptor.symbolicTraits.contains(.monoSpace) != true { fixedWidth = false }
                }
                let cell = style?.textBlocks.compactMap { $0 as? NSTextTableBlock }.first
                found.append(Paragraph(range: range, style: style, list: list, cell: cell, size: sizes.count == 1 ? sizes.first : nil, fixedWidth: fixedWidth))
            }
            return found
        }

        /// The text size most of the characters are set in.
        private func bodySize() -> CGFloat {
            var lengths: [CGFloat: Int] = [:]
            text.enumerateAttribute(.font, in: NSRange(location: 0, length: text.length)) { value, run, _ in
                lengths[(value as? NSFont)?.pointSize ?? 0, default: 0] += run.length
            }
            return lengths.max { ($0.value, $0.key) < ($1.value, $1.key) }?.key ?? 0
        }

        mutating func write() {
            let all = paragraphs()
            let body = bodySize()
            let plain = { (paragraph: Paragraph) in paragraph.list == nil && paragraph.cell == nil && !paragraph.fixedWidth }
            let larger = Set(all.filter(plain).compactMap(\.size).filter { $0 >= body * RichTextHTML.headingRatio }).sorted(by: >)
            var index = 0
            while index < all.count {
                let paragraph = all[index]
                if let cell = paragraph.cell {
                    closeLists()
                    closeCode()
                    var cells: [Paragraph] = []
                    while index < all.count, let next = all[index].cell, next.table === cell.table {
                        cells.append(all[index])
                        index += 1
                    }
                    table(cells, of: cell.table)
                    continue
                }
                index += 1
                if let list = paragraph.list {
                    closeCode()
                    item(paragraph, depth: list.depth, ordered: list.ordered)
                    continue
                }
                closeLists()
                if paragraph.fixedWidth {
                    code.append(escaped(string.substring(with: paragraph.range)))
                    continue
                }
                closeCode()
                if let size = paragraph.size, let rank = larger.firstIndex(of: size) {
                    let level = min(rank + 1, 6)
                    headings += 1
                    html += "<h\(level)>\(inline(paragraph.range, heading: true))</h\(level)>\n"
                } else {
                    aligned(paragraph)
                    html += "<p>\(inline(paragraph.range))</p>\n"
                }
            }
            closeLists()
            closeCode()
            for (key, kind) in [(NSAttributedString.Key.backgroundColor, ImportLoss.Kind.highlight), (.superscript, .raised)] {
                text.enumerateAttribute(key, in: NSRange(location: 0, length: text.length)) { value, _, _ in
                    if let color = value as? NSColor, Self.shows(color) { counts[kind, default: 0] += 1 }
                    if let offset = value as? Int, offset != 0 { counts[kind, default: 0] += 1 }
                }
            }
            text.enumerateAttribute(.foregroundColor, in: NSRange(location: 0, length: text.length)) { value, run, _ in
                guard let color = (value as? NSColor)?.usingColorSpace(.sRGB), text.attribute(.link, at: run.location, effectiveRange: nil) == nil else { return }
                let parts = [color.redComponent, color.greenComponent, color.blueComponent]
                if (parts.max() ?? 0) - (parts.min() ?? 0) > 0.15 { counts[.color, default: 0] += 1 }
            }
            text.enumerateAttribute(.underlineStyle, in: NSRange(location: 0, length: text.length)) { value, run, _ in
                if (value as? Int ?? 0) != 0, text.attribute(.link, at: run.location, effectiveRange: nil) == nil { counts[.underline, default: 0] += 1 }
            }
        }

        /// Whether a background color is one a reader would see: not clear and not white.
        private static func shows(_ color: NSColor) -> Bool {
            guard let color = color.usingColorSpace(.sRGB), color.alphaComponent > 0 else { return false }
            return min(color.redComponent, color.greenComponent, color.blueComponent) < 0.95
        }

        private mutating func aligned(_ paragraph: Paragraph) {
            if let alignment = paragraph.style?.alignment, alignment == .center || alignment == .right || alignment == .justified { counts[.alignment, default: 0] += 1 }
        }

        private mutating func closeCode() {
            guard !code.isEmpty else { return }
            html += "<pre>\(code.joined(separator: "\n"))</pre>\n"
            code = []
        }

        private mutating func closeLists() {
            html += lists.close()
        }

        private mutating func item(_ paragraph: Paragraph, depth: Int, ordered: Bool) {
            html += lists.item(depth: depth, ordered: ordered)
            aligned(paragraph)
            html += inline(paragraph.range)
        }

        private mutating func table(_ cells: [Paragraph], of table: NSTextTable) {
            var held: [Int: [Int: [String]]] = [:]
            var merged = Set<[Int]>()
            for paragraph in cells {
                guard let cell = paragraph.cell else { continue }
                held[cell.startingRow, default: [:]][cell.startingColumn, default: []].append(inline(paragraph.range))
                if cell.rowSpan > 1 || cell.columnSpan > 1 { merged.insert([cell.startingRow, cell.startingColumn]) }
            }
            if !merged.isEmpty { counts[.mergedCells, default: 0] += merged.count }
            html += "<table>\n"
            for row in 0...(held.keys.max() ?? 0) {
                let columns = (0..<max(table.numberOfColumns, 1)).map { "<td>\((held[row]?[$0] ?? []).joined(separator: "<br>"))</td>" }
                html += "<tr>\(columns.joined())</tr>\n"
            }
            html += "</table>\n"
        }

        private func escaped(_ string: String, attribute: Bool = false) -> String {
            var out = string.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
            if attribute { out = out.replacingOccurrences(of: "\"", with: "&quot;") }
            return out
        }

        private mutating func inline(_ range: NSRange, heading: Bool = false) -> String {
            var out = ""
            var kept: [ImportedImage] = []
            var dropped = 0
            let first = images.count
            text.enumerateAttributes(in: range) { attributes, run, _ in
                if let attachment = attributes[.attachment] as? NSTextAttachment {
                    let wrapper = attachment.fileWrapper
                    let type = RichTextHTML.imageTypes[((wrapper?.preferredFilename ?? wrapper?.filename ?? "") as NSString).pathExtension.lowercased()]
                    if let type, let data = wrapper?.regularFileContents {
                        out += "<img src=\"margin-import:\(first + kept.count)\" alt=\"\">"
                        kept.append(ImportedImage(data: data, mime: type))
                    } else {
                        dropped += 1
                    }
                    return
                }
                var piece = escaped(string.substring(with: run)).replacingOccurrences(of: "\u{2028}", with: "<br>")
                let traits = (attributes[.font] as? NSFont)?.fontDescriptor.symbolicTraits ?? []
                if traits.contains(.monoSpace) { piece = "<code>\(piece)</code>" }
                if (attributes[.strikethroughStyle] as? Int ?? 0) != 0 { piece = "<s>\(piece)</s>" }
                if traits.contains(.italic) { piece = "<i>\(piece)</i>" }
                if traits.contains(.bold), !heading { piece = "<b>\(piece)</b>" }
                if let link = attributes[.link] {
                    let target = (link as? URL)?.absoluteString ?? "\(link)"
                    piece = "<a href=\"\(escaped(target, attribute: true))\">\(piece)</a>"
                }
                out += piece
            }
            images += kept
            if dropped > 0 { counts[.embedded, default: 0] += dropped }
            return out
        }
    }
}
