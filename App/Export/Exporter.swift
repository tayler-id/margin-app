import AppKit
import UniformTypeIdentifiers
import WebKit

/// The rendered note's HTML, made to stand alone.
enum HTMLDocument {
    /// Each margin-file image becomes a data URL read from `root`, through the same guard the
    /// preview's scheme handler uses, so a path that leaves the notes folder or a missing file stays as written.
    static func inlineImages(_ html: String, root: URL) -> String {
        guard let pattern = try? NSRegularExpression(pattern: #"src="(margin-file:///[^"]*)""#) else { return html }
        let result = NSMutableString(string: html)
        let source = html as NSString
        for match in pattern.matches(in: html, range: NSRange(location: 0, length: source.length)).reversed() {
            guard let url = URL(string: source.substring(with: match.range(at: 1))),
                  let file = NoteFileResource.resolve(url, in: root),
                  let data = try? Data(contentsOf: file) else { continue }
            result.replaceCharacters(in: match.range, with: "src=\"data:\(WebResource.mimeType(for: file));base64,\(data.base64EncodedString())\"")
        }
        return result as String
    }
}

/// Cuts one tall PDF page into Letter pages.
enum PDFPages {
    static let page = CGSize(width: 612, height: 792)
    static let margin: CGFloat = 36
    static var content: CGSize { CGSize(width: page.width - 2 * margin, height: page.height - 2 * margin) }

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

    /// The pages of `tall`, a one-page PDF as wide as the content area, each slice drawn inside the margins.
    static func paginate(_ tall: Data, breaks: [CGFloat]) -> Data? {
        guard let provider = CGDataProvider(data: tall as CFData), let source = CGPDFDocument(provider)?.page(at: 1) else { return nil }
        let box = source.getBoxRect(.mediaBox)
        let output = NSMutableData()
        var mediaBox = CGRect(origin: .zero, size: page)
        guard let consumer = CGDataConsumer(data: output as CFMutableData), let context = CGContext(consumer: consumer, mediaBox: &mediaBox, nil) else { return nil }
        let top = page.height - margin
        for slice in slices(height: box.height, breaks: breaks, pageHeight: content.height) {
            context.beginPDFPage(nil)
            context.saveGState()
            context.clip(to: CGRect(x: margin, y: top - slice.height, width: content.width, height: slice.height))
            // The slice's top edge, box.height - slice.top up from the source's foot, lands on the page's top margin.
            context.translateBy(x: margin - box.minX, y: top - (box.height - slice.top) - box.minY)
            context.drawPDFPage(source)
            context.restoreGState()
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

    private override init() {
        let configuration = WKWebViewConfiguration()
        configuration.defaultWebpagePreferences.allowsContentJavaScript = false
        webView = WKWebView(frame: CGRect(origin: .zero, size: PDFPages.content), configuration: configuration)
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

    static func pdf(_ html: String) async throws -> Data {
        let renderer = PageRenderer()
        try await withCheckedThrowingContinuation { (continuation: CheckedContinuation<Void, any Error>) in
            renderer.loading = continuation
            renderer.webView.loadHTMLString(html, baseURL: nil)
        }
        // Block bottoms, so pages break between paragraphs, lists and code rather than through a line.
        let bottoms = try await renderer.webView.callAsyncJavaScript(
            "return [...document.querySelectorAll('.preview > *')].map((node) => node.getBoundingClientRect().bottom + window.scrollY)",
            contentWorld: .defaultClient
        ) as? [Double] ?? []
        let tall = try await renderer.webView.pdf(configuration: WKPDFConfiguration())
        guard let pages = PDFPages.paginate(tall, breaks: bottoms.map { CGFloat($0) }) else { throw CocoaError(.fileWriteUnknown) }
        return pages
    }
}

@MainActor enum Exporter {
    static func writeHTML(_ html: String, to url: URL) throws {
        try Data(html.utf8).write(to: url, options: .atomic)
    }

    static func writePDF(_ html: String, to url: URL) async throws {
        try await PageRenderer.pdf(html).write(to: url, options: .atomic)
    }
}

@MainActor enum Clipboard {
    /// ⌥⌘C: the HTML for apps that take it, rich text for apps that take that instead, and the
    /// rendered text for plain-text fields.
    static func copyHTML(_ html: String, to board: NSPasteboard = .general) {
        board.clearContents()
        board.setString(html, forType: .html)
        let options: [NSAttributedString.DocumentReadingOptionKey: Any] = [.documentType: NSAttributedString.DocumentType.html, .characterEncoding: String.Encoding.utf8.rawValue]
        guard let attributed = try? NSAttributedString(data: Data(html.utf8), options: options, documentAttributes: nil) else { return }
        let whole = NSRange(location: 0, length: attributed.length)
        if let rtf = try? attributed.data(from: whole, documentAttributes: [.documentType: NSAttributedString.DocumentType.rtf]) {
            board.setData(rtf, forType: .rtf)
        }
        board.setString(attributed.string.trimmingCharacters(in: .whitespacesAndNewlines), forType: .string)
    }
}
