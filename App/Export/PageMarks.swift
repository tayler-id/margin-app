import AppKit
import CoreText

/// The header and footer on each PDF page (M24.33), free text with Typora's `${…}` placeholders.
struct PageMarks: Equatable, Sendable {
    var header: String
    var footer: String
    /// What each `${key}` reads, but the page's own number and count.
    var values: [String: String]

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

    /// The marks for a PDF of the note `text`. Its `header` and `footer` properties take the
    /// settings' place, and its other properties fill in by name. A section's title is its heading.
    static func of(note text: String, title: String, header: String, footer: String, today: String, section: Bool = false) -> PageMarks {
        var properties = NoteProperties.read(text).properties
        let ownHeader = properties.removeValue(forKey: "header").map(words)
        let ownFooter = properties.removeValue(forKey: "footer").map(words)
        if section { properties["title"] = nil }
        var values = properties.mapValues(words)
        values["title"] = values["title"] ?? title
        values["author"] = values["author"] ?? ""
        values["today"] = today
        return PageMarks(header: ownHeader ?? header, footer: ownFooter ?? footer, values: values)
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
    static func line(_ words: String) -> CTLine {
        let attributes: [NSAttributedString.Key: Any] = [.font: NSFont.systemFont(ofSize: 9), NSAttributedString.Key(kCTForegroundColorAttributeName as String): ink]
        let whole = CTLineCreateWithAttributedString(NSAttributedString(string: words, attributes: attributes))
        let ellipsis = CTLineCreateWithAttributedString(NSAttributedString(string: "…", attributes: attributes))
        return CTLineCreateTruncatedLine(whole, PDFPages.content.width, .end, ellipsis) ?? whole
    }

    /// Draws `words` centered on the page at `baseline`.
    static func draw(_ words: String, baseline: CGFloat, in context: CGContext) {
        guard !words.isEmpty else { return }
        let line = line(words)
        let width = CTLineGetTypographicBounds(line, nil, nil, nil)
        context.saveGState()
        context.textMatrix = .identity
        context.textPosition = CGPoint(x: (PDFPages.page.width - width) / 2, y: baseline)
        CTLineDraw(line, context)
        context.restoreGState()
    }
}
