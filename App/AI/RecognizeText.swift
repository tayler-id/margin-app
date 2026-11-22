import CoreGraphics
import Foundation
import ImageIO
import PDFKit
import Vision

/// A piece of a page Vision read (M41.6), with where it sits on the page, from the bottom left as Vision measures it.
enum RecognizedBlock: Equatable, Sendable {
    case title(String, CGRect)
    case paragraph(String, CGRect)
    case list(ordered: Bool, items: [String], CGRect)
    case table(rows: [[String]], CGRect)
}

/// Recognize Text (M41.6, D35): an image, or each page of a PDF, as Markdown.
enum RecognizeText {
    /// The blocks as Markdown, top of the page first. Vision reads the title, each list item and each
    /// table cell again as a paragraph, so a paragraph inside a list or a table, or that is the title,
    /// is left out. The title is bold, since a heading would join the note's outline.
    static func markdown(_ blocks: [RecognizedBlock]) -> String {
        let wholes = blocks.compactMap { block -> CGRect? in
            switch block {
            case .list(_, _, let rect), .table(_, let rect): rect
            default: nil
            }
        }
        let titles = blocks.compactMap { block -> (String, CGRect)? in
            if case .title(let text, let rect) = block { (text, rect) } else { nil }
        }
        let kept = blocks.filter { block in
            guard case .paragraph(let text, let rect) = block else { return true }
            let centre = CGPoint(x: rect.midX, y: rect.midY)
            if wholes.contains(where: { $0.contains(centre) }) { return false }
            return !titles.contains { $0.0 == text && $0.1.intersects(rect) }
        }
        let ordered = kept.sorted { a, b in
            let (first, second) = (place(a), place(b))
            return first.maxY != second.maxY ? first.maxY > second.maxY : first.minX < second.minX
        }
        return ordered.compactMap(written).joined(separator: "\n\n")
    }

    private static func place(_ block: RecognizedBlock) -> CGRect {
        switch block {
        case .title(_, let rect), .paragraph(_, let rect), .list(_, _, let rect), .table(_, let rect): rect
        }
    }

    /// A line of recognized text, its line breaks as spaces, since Markdown joins a paragraph's lines anyway.
    private static func line(_ text: String) -> String {
        text.split(whereSeparator: \.isNewline).map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }.joined(separator: " ")
    }

    private static func written(_ block: RecognizedBlock) -> String? {
        switch block {
        case .title(let text, _):
            let words = line(text)
            return words.isEmpty ? nil : "**\(words)**"
        case .paragraph(let text, _):
            let words = line(text)
            return words.isEmpty ? nil : words
        case .list(let ordered, let items, _):
            let lines = items.map(line).filter { !$0.isEmpty }.enumerated().map { ordered ? "\($0.offset + 1). \($0.element)" : "- \($0.element)" }
            return lines.isEmpty ? nil : lines.joined(separator: "\n")
        case .table(let rows, _):
            let cells = rows.map { $0.map { line($0).replacingOccurrences(of: "|", with: "\\|") } }.filter { $0.contains { !$0.isEmpty } }
            guard let header = cells.first else { return nil }
            let width = cells.map(\.count).max() ?? 0
            let row = { (cells: [String]) in "| " + (cells + Array(repeating: "", count: width - cells.count)).joined(separator: " | ") + " |" }
            return ([row(header), "| " + Array(repeating: "---", count: width).joined(separator: " | ") + " |"] + cells.dropFirst().map(row)).joined(separator: "\n")
        }
    }

    /// A PDF's pages past this many are not read, so a long scan cannot hold the Mac for minutes.
    static let mostPages = 50

    struct Unreadable: LocalizedError {
        let errorDescription: String?
    }

    /// The image's text, or each page of a PDF's, as Markdown. A PDF page whose own text PDFKit
    /// returns is read from it, and any other page is drawn at twice its size and read with Vision.
    /// With more than one page, each starts with its number in bold.
    /// Each page of a PDF as text, from PDFKit, or from Vision for a scanned page, up to `mostPages`.
    /// A page with neither is an empty string, so each keeps its number (M50.11).
    /// With `scan` false a scanned page is an empty string, so a first pass never waits for Vision (M50.F3).
    static func pages(_ file: URL, scan: Bool = true) async throws -> [String] {
        guard let document = PDFDocument(url: file) else { throw Unreadable(errorDescription: "Margin could not open \(file.lastPathComponent) as a PDF.") }
        var pages: [String] = []
        for index in 0..<min(document.pageCount, mostPages) {
            guard let page = document.page(at: index) else {
                pages.append("")
                continue
            }
            let own = (page.string ?? "").replacingOccurrences(of: "\r\n", with: "\n").replacingOccurrences(of: "\r", with: "\n")
            let lines = own.split(separator: "\n", omittingEmptySubsequences: false).map { $0.trimmingCharacters(in: .whitespaces) }
            let text = lines.joined(separator: "\n").replacingOccurrences(of: "\n{3,}", with: "\n\n", options: .regularExpression).trimmingCharacters(in: .whitespacesAndNewlines)
            if !text.isEmpty {
                pages.append(text)
            } else if scan, let image = drawn(page) {
                pages.append(markdown(try await blocks(in: image)))
            } else {
                pages.append("")
            }
        }
        return pages
    }

    static func read(_ file: URL) async throws -> String {
        if file.pathExtension.lowercased() == "pdf" {
            let pages = try await pages(file).filter { !$0.isEmpty }
            if pages.count == 1, let only = pages.first { return only }
            return pages.enumerated().map { "**Page \($0.offset + 1)**\n\n\($0.element)" }.joined(separator: "\n\n")
        }
        guard let source = CGImageSourceCreateWithURL(file as CFURL, nil), let image = CGImageSourceCreateImageAtIndex(source, 0, nil) else {
            throw Unreadable(errorDescription: "Margin could not open \(file.lastPathComponent) as an image.")
        }
        return markdown(try await blocks(in: image))
    }

    /// A PDF page drawn on white at twice its size, which Vision reads more surely than at its own.
    private static func drawn(_ page: PDFPage) -> CGImage? {
        let bounds = page.bounds(for: .mediaBox)
        let scale: CGFloat = 2
        guard bounds.width > 0, bounds.height > 0,
              let context = CGContext(data: nil, width: Int(bounds.width * scale), height: Int(bounds.height * scale), bitsPerComponent: 8, bytesPerRow: 0, space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { return nil }
        context.setFillColor(CGColor(gray: 1, alpha: 1))
        context.fill(CGRect(x: 0, y: 0, width: bounds.width * scale, height: bounds.height * scale))
        context.scaleBy(x: scale, y: scale)
        page.draw(with: .mediaBox, to: context)
        return context.makeImage()
    }

    /// What Vision's document reader finds on the image: its title, paragraphs, lists and tables, each where it sits.
    static func blocks(in image: CGImage) async throws -> [RecognizedBlock] {
        let observations = try await RecognizeDocumentsRequest().perform(on: image, orientation: nil)
        return observations.flatMap { observation -> [RecognizedBlock] in
            let document = observation.document
            var blocks: [RecognizedBlock] = []
            if let title = document.title { blocks.append(.title(title.transcript, title.boundingRegion.boundingBox.cgRect)) }
            blocks += document.paragraphs.map { .paragraph($0.transcript, $0.boundingRegion.boundingBox.cgRect) }
            blocks += document.lists.map { list in
                let ordered = list.items.first?.markerType.map { $0 != .bullet && $0 != .hyphen } ?? false
                return .list(ordered: ordered, items: list.items.map(\.itemString), list.boundingRegion.boundingBox.cgRect)
            }
            blocks += document.tables.map { table in .table(rows: table.rows.map { $0.map { $0.content.text.transcript } }, table.boundingRegion.boundingBox.cgRect) }
            return blocks
        }
    }
}
