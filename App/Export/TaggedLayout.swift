import AppKit
import CoreText

/// An element of a laid-out page (M24.593): its structure role, where it sits from the page's top
/// left in points, and what it holds. Text keeps its attributed string for drawing.
struct PlacedElement: Equatable {
    var role: String
    var frame: CGRect
    var text: String = ""
    var attributed: NSAttributedString? = nil
    var alt: String? = nil
    var lang: String? = nil
    var src: String? = nil
    var children: [PlacedElement] = []

    static func == (a: PlacedElement, b: PlacedElement) -> Bool {
        a.role == b.role && a.frame == b.frame && a.text == b.text && a.alt == b.alt && a.lang == b.lang && a.src == b.src && a.children == b.children
    }
}

/// Lays a tagged document out on Letter pages at a margin (M24.593). Core Text's framesetter gives
/// the part of a paragraph that fits the rest of a page, so a block that runs over a break goes on
/// as an element of its own on the next page, since a tag cannot stay open across a break (M24.591).
enum TaggedLayout {
    /// A CSS pixel in points.
    static let pixel: CGFloat = 0.75

    static func pages(_ document: TaggedDocument, margin: CGFloat = PDFPages.margin, imageSize: @escaping (String) -> CGSize? = { _ in nil }) -> [[PlacedElement]] {
        let pager = Pager(margin: margin, imageSize: imageSize)
        let width = PDFPages.page.width - 2 * margin
        for (index, block) in document.blocks.enumerated() {
            pager.block(block, x: margin, width: width, ancestors: [], next: document.blocks.indices.contains(index + 1) ? document.blocks[index + 1] : nil)
        }
        return pager.built()
    }

    static func font(_ style: BlockStyle, bold: Bool = false, italic: Bool = false, code: Bool = false) -> NSFont {
        let size = CGFloat(style.size) * pixel
        if code { return NSFont.monospacedSystemFont(ofSize: size, weight: style.weight >= 600 || bold ? .semibold : .regular) }
        var font = NSFont(name: style.font, size: size) ?? NSFont.systemFont(ofSize: size)
        if style.weight >= 600 || bold { font = NSFontManager.shared.convert(font, toHaveTrait: .boldFontMask) }
        if style.italic || italic { font = NSFontManager.shared.convert(font, toHaveTrait: .italicFontMask) }
        return font
    }

    static func color(_ hex: String) -> NSColor {
        let digits = hex.hasPrefix("#") ? String(hex.dropFirst()) : hex
        guard digits.count == 6, let value = Int(digits, radix: 16) else { return .black }
        return NSColor(srgbRed: CGFloat((value >> 16) & 255) / 255, green: CGFloat((value >> 8) & 255) / 255, blue: CGFloat(value & 255) / 255, alpha: 1)
    }

    /// Runs as an attributed string in the block's style, with its line height fixed so heights add up exactly.
    static func attributed(_ runs: [TaggedRun], _ style: BlockStyle, monospaced: Bool = false) -> NSAttributedString {
        let paragraph = NSMutableParagraphStyle()
        let line = CGFloat(style.lineHeight) * pixel
        paragraph.minimumLineHeight = line
        paragraph.maximumLineHeight = line
        paragraph.alignment = switch style.align {
        case "center": .center
        case "right": .right
        case "justify": .justified
        default: .left
        }
        let text = NSMutableAttributedString()
        for run in runs {
            var attributes: [NSAttributedString.Key: Any] = [
                .font: font(style, bold: run.bold == true, italic: run.italic == true, code: monospaced || run.code == true),
                .foregroundColor: color(style.color),
                .paragraphStyle: paragraph,
            ]
            if run.strike == true { attributes[.strikethroughStyle] = NSUnderlineStyle.single.rawValue }
            // A link is underlined, since the block list carries no link color and color alone would not mark it.
            if let link = run.link {
                attributes[.link] = link
                attributes[.underlineStyle] = NSUnderlineStyle.single.rawValue
            }
            if let lang = run.lang { attributes[.languageIdentifier] = lang }
            text.append(NSAttributedString(string: run.text, attributes: attributes))
        }
        return text
    }

    /// The height `text` takes at `width`.
    static func height(_ text: NSAttributedString, width: CGFloat) -> CGFloat {
        guard text.length > 0 else { return 0 }
        let setter = CTFramesetterCreateWithAttributedString(text)
        return ceil(CTFramesetterSuggestFrameSizeWithConstraints(setter, CFRange(location: 0, length: 0), nil, CGSize(width: width, height: .greatestFiniteMagnitude), nil).height)
    }

    /// How much of `text` fits a frame `height` tall at `width`, as a count of UTF-16 units.
    static func fitting(_ text: NSAttributedString, width: CGFloat, height: CGFloat) -> Int {
        let setter = CTFramesetterCreateWithAttributedString(text)
        let frame = CTFramesetterCreateFrame(setter, CFRange(location: 0, length: 0), CGPath(rect: CGRect(x: 0, y: 0, width: width, height: max(0, height)), transform: nil), nil)
        return CTFrameGetVisibleStringRange(frame).length
    }
}

/// A container a leaf sits in, kept by id so each page rebuilds the part of it that page holds.
private struct Container: Equatable {
    let id: Int
    let role: String
    var alt: String? = nil
}

private struct Leaf {
    var page: Int
    var ancestors: [Container]
    var element: PlacedElement
}

private final class Pager {
    let margin: CGFloat
    let imageSize: (String) -> CGSize?
    var leaves: [Leaf] = []
    var page = 0
    var y: CGFloat
    /// The space the last block asked for after it, which collapses with the next block's before, as CSS margins do.
    var pending: CGFloat = 0
    var nextID = 0
    var bottom: CGFloat { PDFPages.page.height - margin }

    init(margin: CGFloat, imageSize: @escaping (String) -> CGSize?) {
        self.margin = margin
        self.imageSize = imageSize
        y = margin
    }

    func newPage() {
        page += 1
        y = margin
        pending = 0
    }

    /// The gap before a block, none at a page's top.
    func gap(_ before: CGFloat) -> CGFloat { y > margin ? max(pending, before) : 0 }

    func container(_ role: String, alt: String? = nil) -> Container {
        nextID += 1
        return Container(id: nextID, role: role, alt: alt)
    }

    func place(_ element: PlacedElement, _ ancestors: [Container]) {
        leaves.append(Leaf(page: page, ancestors: ancestors, element: element))
    }

    /// The height of a block's first line, which a heading must leave room for under it.
    func firstLine(_ block: TaggedBlock?) -> CGFloat {
        switch block {
        case .text(_, _, let style, _), .code(_, _, let style), .formula(_, let style), .table(_, _, let style), .list(_, _, let style), .quote(_, let style): CGFloat(style.lineHeight) * TaggedLayout.pixel
        default: 0
        }
    }

    func block(_ block: TaggedBlock, x: CGFloat, width: CGFloat, ancestors: [Container], next: TaggedBlock? = nil) {
        let px = TaggedLayout.pixel
        switch block {
        case .text(let role, let runs, let style, let lang):
            let text = TaggedLayout.attributed(runs, style)
            if role.hasPrefix("H") {
                // A heading never ends a page: with no room for it and the next block's first line, it starts the next page.
                let needed = gap(CGFloat(style.before) * px) + TaggedLayout.height(text, width: width) + CGFloat(style.after) * px + firstLine(next)
                if y + needed > bottom, y > margin { newPage() }
            }
            flow(text, role: role, x: x, width: width, before: CGFloat(style.before) * px, after: CGFloat(style.after) * px, ancestors: ancestors, lang: lang)
        case .code(let text, _, let style):
            flow(TaggedLayout.attributed([TaggedRun(text: text)], style, monospaced: true), role: "Code", x: x, width: width, before: CGFloat(style.before) * px, after: CGFloat(style.after) * px, ancestors: ancestors, lang: nil)
        case .formula(let alt, let style):
            flow(TaggedLayout.attributed([TaggedRun(text: alt)], style, monospaced: true), role: "Formula", x: x, width: width, before: CGFloat(style.before) * px, after: CGFloat(style.after) * px, ancestors: ancestors, lang: nil, alt: alt)
        case .quote(let blocks, let style):
            y += gap(CGFloat(style.before) * px)
            pending = 0
            let quote = container("BlockQuote")
            let indent = CGFloat(style.size) * px
            for (index, inner) in blocks.enumerated() { self.block(inner, x: x + indent, width: width - indent, ancestors: ancestors + [quote], next: blocks.indices.contains(index + 1) ? blocks[index + 1] : next) }
            pending = max(pending, CGFloat(style.after) * px)
        case .list(_, let items, let style):
            y += gap(CGFloat(style.before) * px)
            pending = 0
            let list = container("L")
            let labelWidth = CGFloat(style.size) * px * 1.5
            for item in items {
                let entry = container("LI")
                let body = container("LBody")
                let start = leaves.count
                for (index, inner) in item.blocks.enumerated() { self.block(inner, x: x + labelWidth, width: width - labelWidth, ancestors: ancestors + [list, entry, body], next: item.blocks.indices.contains(index + 1) ? item.blocks[index + 1] : nil) }
                if start < leaves.count {
                    let first = leaves[start]
                    let label = TaggedLayout.attributed([TaggedRun(text: item.label)], style)
                    let frame = CGRect(x: x, y: first.element.frame.minY, width: labelWidth, height: min(first.element.frame.height, TaggedLayout.height(label, width: labelWidth)))
                    leaves.insert(Leaf(page: first.page, ancestors: ancestors + [list, entry], element: PlacedElement(role: "Lbl", frame: frame, text: item.label, attributed: label)), at: start)
                }
            }
            pending = max(pending, CGFloat(style.after) * px)
        case .table(let caption, let rows, let style):
            let table = container("Table")
            if let caption {
                flow(TaggedLayout.attributed(caption, style), role: "Caption", x: x, width: width, before: CGFloat(style.before) * px, after: 0, ancestors: ancestors + [table], lang: nil)
            } else {
                y += gap(CGFloat(style.before) * px)
            }
            pending = 0
            let columns = max(1, rows.map(\.count).max() ?? 1)
            let column = width / CGFloat(columns)
            let pad: CGFloat = 3
            for row in rows {
                let texts = row.map { TaggedLayout.attributed($0.runs, style) }
                let height = (texts.map { TaggedLayout.height($0, width: column - 2 * pad) }.max() ?? 0) + 2 * pad
                // A row never splits, so one that does not fit starts the next page.
                if y + height > bottom, y > margin { newPage() }
                let line = container("TR")
                for (index, cell) in row.enumerated() {
                    let frame = CGRect(x: x + CGFloat(index) * column + pad, y: y + pad, width: column - 2 * pad, height: height - 2 * pad)
                    place(PlacedElement(role: cell.header ? "TH" : "TD", frame: frame, text: texts[index].string, attributed: texts[index]), ancestors + [table, line])
                }
                y += height
            }
            pending = CGFloat(style.after) * px
        case .figure(let src, let alt, let caption, let style):
            // An image that did not load takes no room, and its Figure keeps its Alt (M24.595).
            let natural = imageSize(src).map { CGSize(width: $0.width * px, height: $0.height * px) } ?? .zero
            let scale = min(1, width / max(natural.width, 1), (bottom - margin) / max(natural.height, 1))
            let size = CGSize(width: (natural.width * scale).rounded(), height: (natural.height * scale).rounded())
            let captionText = caption.map { TaggedLayout.attributed($0, style) }
            let captionHeight = captionText.map { TaggedLayout.height($0, width: width) } ?? 0
            if y + gap(CGFloat(style.before) * px) + size.height + captionHeight > bottom, y > margin { newPage() }
            y += gap(CGFloat(style.before) * px)
            pending = 0
            let image = CGRect(x: x, y: y, width: size.width, height: size.height)
            if let captionText {
                let figure = container("Figure", alt: alt)
                place(PlacedElement(role: "Image", frame: image, src: src), ancestors + [figure])
                place(PlacedElement(role: "Caption", frame: CGRect(x: x, y: y + size.height, width: width, height: captionHeight), text: captionText.string, attributed: captionText), ancestors + [figure])
                y += size.height + captionHeight
            } else {
                place(PlacedElement(role: "Figure", frame: image, alt: alt, src: src), ancestors)
                y += size.height
            }
            pending = CGFloat(style.after) * px
        case .rule:
            y += gap(9)
            pending = 0
            if y + 1 > bottom { newPage() }
            place(PlacedElement(role: "Artifact", frame: CGRect(x: x, y: y, width: width, height: 1)), ancestors)
            y += 1
            pending = 9
        }
    }

    /// Places a text block, splitting it at each page's end into one element per page.
    func flow(_ text: NSAttributedString, role: String, x: CGFloat, width: CGFloat, before: CGFloat, after: CGFloat, ancestors: [Container], lang: String?, alt: String? = nil) {
        y += gap(before)
        pending = 0
        var rest = text
        while rest.length > 0 {
            let height = TaggedLayout.height(rest, width: width)
            if y + height <= bottom {
                place(PlacedElement(role: role, frame: CGRect(x: x, y: y, width: width, height: height), text: rest.string, attributed: rest, alt: alt, lang: lang), ancestors)
                y += height
                break
            }
            let fits = TaggedLayout.fitting(rest, width: width, height: bottom - y)
            if fits == 0 {
                if y == margin { break }
                newPage()
                continue
            }
            let part = rest.attributedSubstring(from: NSRange(location: 0, length: fits))
            let partHeight = TaggedLayout.height(part, width: width)
            place(PlacedElement(role: role, frame: CGRect(x: x, y: y, width: width, height: partHeight), text: part.string.trimmingCharacters(in: .whitespacesAndNewlines), attributed: part, alt: alt, lang: lang), ancestors)
            newPage()
            let remaining = rest.attributedSubstring(from: NSRange(location: fits, length: rest.length - fits))
            let lead = remaining.string.prefix { $0 == " " || $0 == "\n" }.utf16.count
            rest = remaining.attributedSubstring(from: NSRange(location: lead, length: remaining.length - lead))
        }
        pending = after
    }

    /// Each page's elements, with the containers its leaves sit in rebuilt on that page.
    func built() -> [[PlacedElement]] {
        let count = (leaves.map(\.page).max() ?? -1) + 1
        return (0..<count).map { page in
            var root: [PlacedElement] = []
            var stack: [(container: Container, element: PlacedElement)] = []
            func close(to depth: Int) {
                while stack.count > depth {
                    var done = stack.removeLast()
                    done.element.frame = done.element.children.map(\.frame).reduce(done.element.children.first?.frame ?? .zero) { $0.union($1) }
                    if stack.isEmpty { root.append(done.element) } else { stack[stack.count - 1].element.children.append(done.element) }
                }
            }
            for leaf in leaves where leaf.page == page {
                var shared = 0
                while shared < stack.count, shared < leaf.ancestors.count, stack[shared].container == leaf.ancestors[shared] { shared += 1 }
                close(to: shared)
                for container in leaf.ancestors[shared...] { stack.append((container, PlacedElement(role: container.role, frame: .zero, alt: container.alt))) }
                if stack.isEmpty { root.append(leaf.element) } else { stack[stack.count - 1].element.children.append(leaf.element) }
            }
            close(to: 0)
            return root
        }
    }
}
