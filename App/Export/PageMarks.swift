import AppKit
import CoreText

/// A PDF's cover page (M24.331).
struct Cover: Equatable, Sendable {
    var title: String
    var author: String
    var date: String
}

/// The header and footer on each PDF page (M24.33), free text with Typora's `${…}` placeholders.
struct PageMarks: Equatable, Sendable {
    var header: String
    var footer: String
    /// What each `${key}` reads, but the page's own number and count.
    var values: [String: String]
    var cover: Cover? = nil
    /// The page's margin on every side, which a template's `@page` sets (M24.332).
    var margin: CGFloat = PDFPages.margin
    /// The note's own `template` property, and the CSS of the template the export uses.
    var template: String? = nil
    var css = ""

    static let none = PageMarks(header: "", footer: "", values: [:])

    /// `template` with each `${key}` filled in, and a key with no value as nothing.
    func words(_ template: String, page: Int, pages: Int) -> String {
        template.replacing(/\$\{([A-Za-z0-9_.-]+)\}/) { match in
            switch match.output.1 {
            case "pageNo": "\(page)"
            case "pageCount", "totalPages": "\(pages)"
            default: values[String(match.output.1)] ?? ""
            }
        }
    }

    /// The marks for a PDF of the note `text`. Its `header`, `footer` and `cover` properties take the
    /// settings' place, and its other properties fill in by name. A section's title is its heading.
    static func of(note text: String, title: String, header: String, footer: String, today: String, cover: Bool = false, section: Bool = false) -> PageMarks {
        var properties = NoteProperties.read(text).properties
        let ownHeader = properties.removeValue(forKey: "header").map(words)
        let ownFooter = properties.removeValue(forKey: "footer").map(words)
        let ownCover = properties.removeValue(forKey: "cover")
        let ownTemplate = properties.removeValue(forKey: "template").map(words)
        if section { properties["title"] = nil }
        var values = properties.mapValues(words)
        values["title"] = values["title"] ?? title
        values["author"] = values["author"] ?? ""
        values["today"] = today
        var marks = PageMarks(header: ownHeader ?? header, footer: ownFooter ?? footer, values: values, template: ownTemplate)
        let covered = if case .bool(let on) = ownCover { on } else { cover }
        if covered { marks.cover = Cover(title: values["title"] ?? title, author: values["author"] ?? "", date: values["date"] ?? today) }
        return marks
    }

    /// Draws the cover (M24.331): the title in 28-point semibold a third of the way down, then the
    /// author and the date, each centered and wrapped within the page's text.
    static func draw(_ cover: Cover, margin: CGFloat = PDFPages.margin, in context: CGContext) {
        var top = PDFPages.page.height * 2 / 3
        top = block(cover.title, font: .systemFont(ofSize: 28, weight: .semibold), color: CGColor(gray: 0, alpha: 1), top: top, margin: margin, in: context) - 14
        if !cover.author.isEmpty {
            top = block(cover.author, font: .systemFont(ofSize: 14), color: CGColor(gray: 0, alpha: 1), top: top, margin: margin, in: context) - 6
        }
        _ = block(cover.date, font: .systemFont(ofSize: 11), color: ink, top: top, margin: margin, in: context)
    }

    /// Draws `text` centered and wrapped within the page's text with its top at `top`, and gives its bottom.
    private static func block(_ text: String, font: NSFont, color: CGColor, top: CGFloat, margin: CGFloat, in context: CGContext) -> CGFloat {
        let centered = NSMutableParagraphStyle()
        centered.alignment = .center
        let attributes: [NSAttributedString.Key: Any] = [.font: font, NSAttributedString.Key(kCTForegroundColorAttributeName as String): color, .paragraphStyle: centered]
        let setter = CTFramesetterCreateWithAttributedString(NSAttributedString(string: text, attributes: attributes))
        let width = PDFPages.content(margin: margin).width
        let size = CTFramesetterSuggestFrameSizeWithConstraints(setter, CFRange(), nil, CGSize(width: width, height: .greatestFiniteMagnitude), nil)
        let box = CGRect(x: margin, y: top - size.height.rounded(.up), width: width, height: size.height.rounded(.up))
        context.saveGState()
        context.textMatrix = .identity
        CTFrameDraw(CTFramesetterCreateFrame(setter, CFRange(), CGPath(rect: box, transform: nil), nil), context)
        context.restoreGState()
        return box.minY
    }

    /// A property as the words a header shows: a whole number without its point, a list joined by commas.
    private static func words(_ value: PropertyValue) -> String {
        switch value {
        case .text(let text), .date(let text): text
        case .bool(let on): on ? "true" : "false"
        case .number(let number): number.rounded() == number && abs(number) < 1e15 ? String(Int64(number)) : String(number)
        case .list(let items): items.map(words).joined(separator: ", ")
        }
    }

    /// Grey on the export's white page, 5.3 to 1, so it reads as a margin note and still passes AA.
    static let ink = CGColor(gray: 0.42, alpha: 1)

    /// `words` as one line in 9-point grey, cut with an ellipsis when wider than the page's text.
    static func line(_ words: String, margin: CGFloat = PDFPages.margin) -> CTLine {
        let attributes: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 9), NSAttributedString.Key(kCTForegroundColorAttributeName as String): ink]
        let whole = CTLineCreateWithAttributedString(NSAttributedString(string: words, attributes: attributes))
        let ellipsis = CTLineCreateWithAttributedString(NSAttributedString(string: "…", attributes: attributes))
        return CTLineCreateTruncatedLine(whole, PDFPages.content(margin: margin).width, .end, ellipsis) ?? whole
    }

    /// Draws `words` centered on the page at `baseline`.
    static func draw(_ words: String, baseline: CGFloat, margin: CGFloat = PDFPages.margin, in context: CGContext) {
        guard !words.isEmpty else { return }
        let line = line(words, margin: margin)
        let width = CTLineGetTypographicBounds(line, nil, nil, nil)
        context.saveGState()
        context.textMatrix = .identity
        context.textPosition = CGPoint(x: (PDFPages.page.width - width) / 2, y: baseline)
        CTLineDraw(line, context)
        context.restoreGState()
    }
}
