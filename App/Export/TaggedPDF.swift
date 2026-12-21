import AppKit
import CoreText
import OSLog

/// Draws a tagged document into a PDF (M24.594). Each element of `TaggedLayout`'s pages is drawn
/// inside its tag with Core Graphics' tag API and closed on the page it opened on, since a tag left
/// open at a page's end is never closed (M24.591). Core Graphics writes the root Document itself,
/// so none is pushed here. The cover, the header, the footer and rules are drawn under no tag, for
/// M24.596's pass to mark as artifacts.
enum TaggedPDF {
    /// The drawn PDF, and on each of its pages the words of each link in the order their
    /// annotations were made, which `PDFFixUp` gives them as their /Contents.
    struct Drawing {
        var data: Data
        var links: [[String]]
    }

    /// Export… as Tagged PDF: the drawing with what Core Graphics leaves out added by `PDFFixUp`
    /// (M24.596). A drawing the pass cannot read is kept as drawn, which still has its structure tree.
    /// The file says it is PDF/UA-1 only when the note's content leaves no gap (M24.597).
    static func export(_ document: TaggedDocument, marks: PageMarks = .none, image: (String) -> CGImage? = { _ in nil }) -> Data? {
        guard let drawing = drawing(document, marks: marks, image: image) else { return nil }
        do {
            let gaps = document.uaGaps
            if !gaps.isEmpty { Logger(subsystem: "com.tayler.margin", category: "export").info("tagged PDF is not marked PDF/UA-1: \(gaps.joined(separator: ", "), privacy: .public)") }
            return try PDFFixUp.fixed(drawing.data, lang: document.lang, links: drawing.links, title: document.title, claimsUA: gaps.isEmpty)
        } catch {
            Logger(subsystem: "com.tayler.margin", category: "export").error("tagged PDF kept as drawn: \(String(describing: error), privacy: .public)")
            return drawing.data
        }
    }

    static func data(_ document: TaggedDocument, marks: PageMarks = .none, image: (String) -> CGImage? = { _ in nil }) -> Data? {
        drawing(document, marks: marks, image: image)?.data
    }

    static func drawing(_ document: TaggedDocument, marks: PageMarks = .none, image: (String) -> CGImage? = { _ in nil }) -> Drawing? {
        var images: [String: CGImage] = [:]
        for src in sources(document.blocks) where images[src] == nil { images[src] = image(src) }
        let sizes = images.mapValues { CGSize(width: $0.width, height: $0.height) }
        let pages = TaggedLayout.pages(document, margin: marks.margin, imageSize: { sizes[$0] })
        let output = NSMutableData()
        var box = CGRect(origin: .zero, size: PDFPages.page)
        let info: [CFString: Any] = document.title.isEmpty ? [:] : [kCGPDFContextTitle: document.title]
        guard let consumer = CGDataConsumer(data: output as CFMutableData), let context = CGContext(consumer: consumer, mediaBox: &box, info as CFDictionary) else { return nil }
        var links: [[String]] = []
        if let cover = marks.cover {
            context.beginPDFPage(nil)
            PageMarks.draw(cover, margin: marks.margin, in: context)
            context.endPDFPage()
            links.append([])
        }
        for (index, page) in pages.enumerated() {
            context.beginPDFPage(nil)
            var words: [String] = []
            for element in page { draw(element, lang: document.lang, images: images, links: &words, in: context) }
            links.append(words)
            PageMarks.draw(marks.words(marks.header, page: index + 1, pages: pages.count), baseline: PDFPages.page.height - (marks.margin - 14), margin: marks.margin, in: context)
            PageMarks.draw(marks.words(marks.footer, page: index + 1, pages: pages.count), baseline: marks.margin - 20, margin: marks.margin, in: context)
            context.endPDFPage()
        }
        context.closePDF()
        return Drawing(data: output as Data, links: links)
    }

    /// Each image the blocks show, in quotes and list items too.
    static func sources(_ blocks: [TaggedBlock]) -> [String] {
        blocks.flatMap { block -> [String] in
            switch block {
            case .figure(let src, _, _, _): [src]
            case .quote(let inner, _): sources(inner)
            case .list(_, let items, _): items.flatMap { sources($0.blocks) }
            default: []
            }
        }
    }

    static func tag(_ role: String) -> CGPDFTagType? {
        switch role {
        case "H1": .header1
        case "H2": .header2
        case "H3": .header3
        case "H4": .header4
        case "H5": .header5
        case "H6": .header6
        case "P": .paragraph
        case "Code": .code
        case "Formula": .formula
        case "BlockQuote": .blockQuote
        case "L": .list
        case "LI": .listItem
        case "Lbl": .label
        case "LBody": .listBody
        case "Table": .table
        case "TR": .tableRow
        case "TH": .tableHeaderCell
        case "TD": .tableDataCell
        case "Caption": .caption
        case "Figure": .figure
        default: nil
        }
    }

    /// A frame from the page's top left as Core Graphics' rect from its bottom left.
    private static func flipped(_ frame: CGRect) -> CGRect {
        CGRect(x: frame.minX, y: PDFPages.page.height - frame.maxY, width: frame.width, height: frame.height)
    }

    private static func begin(_ type: CGPDFTagType, alt: String? = nil, lang: String? = nil, in context: CGContext) {
        var properties: [CFString: String] = [:]
        if let alt { properties[CGPDFTagProperty.alternativeText.rawValue] = alt }
        if let lang { properties[CGPDFTagProperty.languageText.rawValue] = lang }
        CGPDFContextBeginTag(context, type, properties as CFDictionary)
    }

    private static func draw(_ element: PlacedElement, lang: String, images: [String: CGImage], links: inout [String], in context: CGContext) {
        guard let type = tag(element.role) else {
            // An Image is the content of the Figure around it, and a rule is drawn under no tag.
            if element.role == "Image" { picture(element, images: images, in: context) }
            if element.role == "Artifact" {
                context.setFillColor(CGColor(gray: 0.8, alpha: 1))
                context.fill(flipped(element.frame))
            }
            return
        }
        let own = element.lang.flatMap { $0 == lang ? nil : $0 }
        // Core Graphics lists only a tag's child tags in its /K, so content drawn beside them is in no
        // element. A caption goes after its Figure as its sibling, where a reader that speaks the
        // Figure's Alt in place of what it holds still reaches it.
        let figure = element.role == "Figure"
        let inside = figure ? element.children.filter { $0.role == "Image" } : element.children
        begin(type, alt: element.alt, lang: own, in: context)
        if element.src != nil { picture(element, images: images, in: context) }
        if let text = element.attributed { write(text, in: element.frame, lang: element.lang ?? lang, links: &links, context: context) }
        for child in inside { draw(child, lang: element.lang ?? lang, images: images, links: &links, in: context) }
        CGPDFContextEndTag(context)
        if figure {
            for child in element.children where child.role != "Image" { draw(child, lang: element.lang ?? lang, images: images, links: &links, in: context) }
        }
    }

    /// The image. One that did not load draws nothing, and its Figure keeps its Alt, since Core Graphics
    /// marks a tag's sequence when the tag begins.
    private static func picture(_ element: PlacedElement, images: [String: CGImage], in context: CGContext) {
        guard let src = element.src, let image = images[src] else { return }
        context.draw(image, in: flipped(element.frame))
    }

    /// Draws text line by line and run by run, so a link is a Link element with its annotation over
    /// its words, and words in another language are a Span with their Lang. When a block holds either,
    /// each of its other runs is a Span too, since words drawn beside a child tag are in no element.
    private static func write(_ text: NSAttributedString, in frame: CGRect, lang: String, links: inout [String], context: CGContext) {
        // A little room below the frame, so rounding never drops its last line. Core Text sets lines from the top.
        let slack: CGFloat = 4
        let box = CGRect(x: frame.minX, y: PDFPages.page.height - frame.maxY - slack, width: frame.width, height: frame.height + slack)
        let setter = CTFramesetterCreateWithAttributedString(text)
        let laid = CTFramesetterCreateFrame(setter, CFRange(location: 0, length: 0), CGPath(rect: box, transform: nil), nil)
        let lines = CTFrameGetLines(laid) as? [CTLine] ?? []
        var origins = [CGPoint](repeating: .zero, count: lines.count)
        CTFrameGetLineOrigins(laid, CFRange(location: 0, length: 0), &origins)
        func link(_ run: CTRun) -> URL? { ((CTRunGetAttributes(run) as NSDictionary)[NSAttributedString.Key.link] as? String).flatMap(URL.init(string:)) }
        func other(_ run: CTRun) -> String? { ((CTRunGetAttributes(run) as NSDictionary)[NSAttributedString.Key.languageIdentifier] as? String).flatMap { $0 == lang ? nil : $0 } }
        let mixed = lines.flatMap { CTLineGetGlyphRuns($0) as? [CTRun] ?? [] }.contains { link($0) != nil || other($0) != nil }
        context.saveGState()
        context.textMatrix = .identity
        for (line, origin) in zip(lines, origins) {
            let base = CGPoint(x: box.minX + origin.x, y: box.minY + origin.y)
            for run in CTLineGetGlyphRuns(line) as? [CTRun] ?? [] {
                let link = link(run)
                if mixed { begin(link != nil ? .link : .span, lang: other(run), in: context) }
                context.textPosition = base
                CTRunDraw(run, context, CFRange(location: 0, length: 0))
                var ascent: CGFloat = 0
                var descent: CGFloat = 0
                let width = CGFloat(CTRunGetTypographicBounds(run, CFRange(location: 0, length: 0), &ascent, &descent, nil))
                let start = base.x + CTLineGetOffsetForStringIndex(line, CTRunGetStringRange(run).location, nil)
                decorate(run, x: start, width: width, baseline: base.y, in: context)
                if let link {
                    context.setURL(link as CFURL, for: CGRect(x: start, y: base.y - descent, width: width, height: ascent + descent))
                    let range = CTRunGetStringRange(run)
                    links.append((text.string as NSString).substring(with: NSRange(location: range.location, length: range.length)).trimmingCharacters(in: .whitespaces))
                }
                if mixed { CGPDFContextEndTag(context) }
            }
        }
        context.restoreGState()
    }

    /// Core Text's run drawing leaves out underlines and strikethroughs, so each is drawn here in the
    /// run's color, an underline at the font's own position and a strikethrough at half its x-height,
    /// both as thick as the font's underline.
    private static func decorate(_ run: CTRun, x: CGFloat, width: CGFloat, baseline: CGFloat, in context: CGContext) {
        let attributes = CTRunGetAttributes(run) as NSDictionary
        guard let font = attributes[NSAttributedString.Key.font] as? NSFont else { return }
        let underline = (attributes[NSAttributedString.Key.underlineStyle] as? Int ?? 0) != 0
        let strike = (attributes[NSAttributedString.Key.strikethroughStyle] as? Int ?? 0) != 0
        guard underline || strike else { return }
        let thickness = max(CTFontGetUnderlineThickness(font), 0.5)
        context.setFillColor((attributes[NSAttributedString.Key.foregroundColor] as? NSColor)?.cgColor ?? CGColor(gray: 0, alpha: 1))
        if underline { context.fill(CGRect(x: x, y: baseline + CTFontGetUnderlinePosition(font) - thickness / 2, width: width, height: thickness)) }
        if strike { context.fill(CGRect(x: x, y: baseline + CTFontGetXHeight(font) / 2 - thickness / 2, width: width, height: thickness)) }
    }
}
