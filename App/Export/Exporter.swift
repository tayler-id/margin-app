import AppKit
import UniformTypeIdentifiers
import WebKit

/// The rendered note's HTML, made to stand alone.
enum HTMLDocument {
    /// Each margin-file image becomes a data URL read from `root`, through the same guard the
    /// preview's scheme handler uses, so a path that leaves the notes folder or a missing file stays as written.
    /// Images larger than this stay as links, so one photo cannot make a document of hundreds of megabytes.
    static let largestInlinedImage = 20_000_000

    static func inlineImages(_ html: String, root: URL) -> String {
        guard let pattern = try? NSRegularExpression(pattern: #"src=(["'])(margin-file:///[^"']*)\1"#) else { return html }
        let result = NSMutableString(string: html)
        let source = html as NSString
        for match in pattern.matches(in: html, range: NSRange(location: 0, length: source.length)).reversed() {
            guard let url = URL(string: source.substring(with: match.range(at: 2))),
                  let file = NoteFileResource.resolve(url, in: root),
                  let size = (try? FileManager.default.attributesOfItem(atPath: file.path))?[.size] as? Int, size <= largestInlinedImage,
                  let data = try? Data(contentsOf: file) else { continue }
            result.replaceCharacters(in: match.range, with: "src=\"data:\(WebResource.mimeType(for: file));base64,\(data.base64EncodedString())\"")
        }
        return result as String
    }

    /// The document with its first title replaced by `title`, escaped.
    static func retitled(_ html: String, _ title: String) -> String {
        guard let start = html.range(of: "<title>"), let end = html.range(of: "</title>", range: start.upperBound..<html.endIndex) else { return html }
        let escaped = title.replacingOccurrences(of: "&", with: "&amp;").replacingOccurrences(of: "<", with: "&lt;").replacingOccurrences(of: ">", with: "&gt;")
        return html.replacingCharacters(in: start.upperBound..<end.lowerBound, with: escaped)
    }

    /// The document with an export template's CSS after its own styles (M24.332), and a policy
    /// that takes styles only from the document and fonts only from data URLs, so a template's
    /// `@import` or web font never reaches the network. A `</style` inside the CSS is dropped, so
    /// the template cannot close its own element.
    static func templated(_ html: String, css: String) -> String {
        guard !css.isEmpty, let head = html.range(of: "</head>") else { return html }
        let held = css.replacingOccurrences(of: "</style", with: "", options: .caseInsensitive)
        return html.replacingCharacters(in: head, with: #"<meta http-equiv="Content-Security-Policy" content="style-src 'unsafe-inline'; font-src data:"><style data-template>"# + held + "</style></head>")
    }

    /// The document with a policy that loads only data images, for when remote images are off.
    static func blockingRemoteImages(_ html: String) -> String {
        guard let head = html.range(of: "<head>") else { return html }
        return html.replacingCharacters(in: head, with: #"<head><meta http-equiv="Content-Security-Policy" content="img-src data:">"#)
    }
}

/// Letter pages for a note's PDF.
enum PDFPages {
    static let page = CGSize(width: 612, height: 792)
    static let margin: CGFloat = 36
    static var content: CGSize { content(margin: margin) }

    /// The page's text area inside `margin` on every side (M24.332).
    static func content(margin: CGFloat) -> CGSize { CGSize(width: page.width - 2 * margin, height: page.height - 2 * margin) }

    /// Where each page starts and how tall its slice is, in points from the top. A page ends at
    /// the last block boundary in `breaks` that fits, unless that leaves it under a quarter full,
    /// so a block taller than a page is cut at the page's foot.
    static func slices(height: CGFloat, breaks: [CGFloat], pageHeight: CGFloat) -> [(top: CGFloat, height: CGFloat)] {
        guard height > 0, pageHeight > 0 else { return [] }
        var slices: [(top: CGFloat, height: CGFloat)] = []
        var top: CGFloat = 0
        while top < height {
            let limit = top + pageHeight
            if limit >= height {
                slices.append((top, height - top))
                break
            }
            let cut = breaks.filter { $0 > top + pageHeight / 4 && $0 <= limit }.max() ?? limit
            slices.append((top, cut - top))
            top = cut
        }
        return slices
    }

    /// One Letter page per PDF in `slices`, each a single page as wide as the content area and
    /// drawn from the top margin down, with the header and footer of `marks` in its margins (M24.33).
    /// A cover goes first, outside the count (M24.331). The margin is the template's (M24.332).
    static func compose(_ slices: [Data], marks: PageMarks = .none) -> Data? {
        let output = NSMutableData()
        var mediaBox = CGRect(origin: .zero, size: page)
        guard let consumer = CGDataConsumer(data: output as CFMutableData), let context = CGContext(consumer: consumer, mediaBox: &mediaBox, nil) else { return nil }
        let inset = marks.margin
        if let cover = marks.cover {
            context.beginPDFPage(nil)
            PageMarks.draw(cover, margin: inset, in: context)
            context.endPDFPage()
        }
        for (index, slice) in slices.enumerated() {
            guard let provider = CGDataProvider(data: slice as CFData), let source = CGPDFDocument(provider)?.page(at: 1) else { return nil }
            let box = source.getBoxRect(.mediaBox)
            context.beginPDFPage(nil)
            context.saveGState()
            // WebKit's slice also holds what sits above its top, which would draw over the header.
            context.clip(to: CGRect(x: inset, y: page.height - inset - box.height, width: box.width, height: box.height))
            context.translateBy(x: inset - box.minX, y: page.height - inset - box.height - box.minY)
            context.drawPDFPage(source)
            context.restoreGState()
            PageMarks.draw(marks.words(marks.header, page: index + 1, pages: slices.count), baseline: page.height - (inset - 14), margin: inset, in: context)
            PageMarks.draw(marks.words(marks.footer, page: index + 1, pages: slices.count), baseline: inset - 20, margin: inset, in: context)
            context.endPDFPage()
        }
        context.closePDF()
        return output as Data
    }
}

/// Lays an HTML document out in a web view that never comes on screen, as wide as a Letter page's
/// content, and renders it to a paginated PDF.
@MainActor final class PageRenderer: NSObject, WKNavigationDelegate {
    private let webView: WKWebView
    private var loading: CheckedContinuation<Void, any Error>?

    private init(size: CGSize = PDFPages.content) {
        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false
        webView = WKWebView(frame: CGRect(origin: .zero, size: size), configuration: configuration)
        super.init()
        webView.navigationDelegate = self
    }

    func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
        loading?.resume()
        loading = nil
    }

    func webView(_ webView: WKWebView, didFail navigation: WKNavigation!, withError error: any Error) {
        loading?.resume(throwing: error)
        loading = nil
    }

    private func load(_ html: String) async throws {
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, any Error>) in
            loading = continuation
            webView.loadHTMLString(html, baseURL: nil)
        }
    }

    /// One PDF page of exactly `size`, holding the top left of `html`, however far past the web view's own edge that runs. A diagram's PNG is drawn from it (M24.14).
    static func page(_ html: String, size: CGSize) async throws -> Data {
        let renderer = PageRenderer()
        try await renderer.load(html)
        let configuration = WKPDFConfiguration()
        configuration.rect = CGRect(origin: .zero, size: size)
        return try await renderer.webView.pdf(configuration: configuration)
    }

    static func pdf(_ html: String, marks: PageMarks = .none) async throws -> Data {
        let content = PDFPages.content(margin: marks.margin)
        let renderer = PageRenderer(size: content)
        try await renderer.load(html)
        // Block bottoms, so pages break between paragraphs, lists and code rather than through a line.
        let layout = try await renderer.webView.callAsyncJavaScript(
            "return { height: document.documentElement.scrollHeight, bottoms: [...document.querySelectorAll('.preview > *')].map((node) => node.getBoundingClientRect().bottom + window.scrollY) }",
            contentWorld: .defaultClient
        ) as? [String: Any]
        let height = CGFloat(layout?["height"] as? Double ?? 0)
        let bottoms = (layout?["bottoms"] as? [Double] ?? []).map { CGFloat($0) }
        // One render per page: WebKit cuts a single page of a very long note short.
        var slices: [Data] = []
        for slice in PDFPages.slices(height: height, breaks: bottoms, pageHeight: content.height) {
            let configuration = WKPDFConfiguration()
            configuration.rect = CGRect(x: 0, y: slice.top, width: content.width, height: slice.height)
            slices.append(try await renderer.webView.pdf(configuration: configuration))
        }
        guard let pages = PDFPages.compose(slices, marks: marks) else { throw CocoaError(.fileWriteUnknown) }
        return pages
    }
}

@MainActor enum Exporter {
    static func writeHTML(_ html: String, to url: URL) throws {
        try Data(html.utf8).write(to: url, options: .atomic)
    }

    /// Export as Plain Text: the note with each calc scope's answers in `expression | answer` lines (M14.16).
    /// Why Export as Markdown refused the folder the user chose.
    enum MarkdownExportError: LocalizedError {
        case overlapsNotes
        var errorDescription: String? { "Choose a folder outside the notes folder." }
    }

    /// Export as Markdown (M15.3): `<folder>/<title>.md`, with each image the note shows copied into
    /// `<folder>/attachments/` under the name the page gave it. The folder may not be the notes
    /// folder, sit inside it or hold it, so the export never writes over a note or an image it
    /// reads (M15.F1). A folder that already exists, which the save panel's Replace confirmed, goes
    /// to the Trash first. Only a file inside the notes folder is read, a name that is not one file
    /// name is skipped, and a missing image is left out.
    static func writeMarkdownBundle(_ bundle: MarkdownBundle, from root: URL, to folder: URL, trash: (URL) throws -> URL = NoteStore.systemTrash) throws {
        let files = FileManager.default
        let notes = root.standardizedFileURL.resolvingSymlinksInPath().path
        let target = folder.standardizedFileURL.resolvingSymlinksInPath().path
        guard target != notes, !target.hasPrefix(notes + "/"), !notes.hasPrefix(target + "/") else { throw MarkdownExportError.overlapsNotes }
        if files.fileExists(atPath: folder.path) { _ = try trash(folder) }
        let attachments = folder.appendingPathComponent("attachments")
        try files.createDirectory(at: attachments, withIntermediateDirectories: true)
        for image in bundle.images {
            let source = root.appendingPathComponent(image.path).standardizedFileURL.resolvingSymlinksInPath()
            guard source.path.hasPrefix(notes + "/"), !image.name.isEmpty, !image.name.contains("/"), image.name != ".", image.name != "..", files.fileExists(atPath: source.path) else { continue }
            try files.copyItem(at: source, to: attachments.appendingPathComponent(image.name))
        }
        if (try? files.contentsOfDirectory(atPath: attachments.path))?.isEmpty == true { try files.removeItem(at: attachments) }
        try Data(bundle.text.utf8).write(to: folder.appendingPathComponent("\(bundle.title).md"), options: .atomic)
    }

    static func writeText(_ text: String, to url: URL) throws {
        try Data(text.utf8).write(to: url, options: .atomic)
    }

    static func writePDF(_ html: String, to url: URL, marks: PageMarks = .none) async throws {
        try await PageRenderer.pdf(html, marks: marks).write(to: url, options: .atomic)
    }
}

@MainActor enum Clipboard {
    /// ⌥⌘C: the HTML for apps that take it, rich text for apps that take that instead, and the
    /// rendered text for plain-text fields.
    /// Copy as Markdown (M15.4): the note's source as text, and as Markdown for apps that take it.
    static func copyMarkdown(_ text: String, to board: NSPasteboard = .general) {
        board.clearContents()
        board.setString(text, forType: .string)
        board.setString(text, forType: NSPasteboard.PasteboardType("net.daringfireball.markdown"))
    }

    /// Copy as Plain Text (M15.4): the plain text alone, so a rich editor pastes no formatting.
    static func copyPlainText(_ text: String, to board: NSPasteboard = .general) {
        board.clearContents()
        board.setString(text, forType: .string)
    }

    static func copyHTML(_ html: String, to board: NSPasteboard = .general) {
        board.clearContents()
        board.setString(html, forType: .html)
        guard let attributed = Sharing.attributed(html: html) else { return }
        let whole = NSRange(location: 0, length: attributed.length)
        if let rtf = try? attributed.data(from: whole, documentAttributes: [.documentType: NSAttributedString.DocumentType.rtf]) {
            board.setData(rtf, forType: .rtf)
        }
        board.setString(attributed.string.trimmingCharacters(in: .whitespacesAndNewlines), forType: .string)
    }
}
