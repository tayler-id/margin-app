import AppKit
import UniformTypeIdentifiers

/// Export Diagram…'s formats, in the menu's order (M24.14).
enum DiagramFormat: CaseIterable {
    case svg, png

    var title: String {
        switch self {
        case .svg: "SVG"
        case .png: "PNG"
        }
    }

    /// The file type the save panel holds the name to.
    var type: UTType {
        switch self {
        case .svg: .svg
        case .png: .png
        }
    }

    /// The name the save panel offers for a diagram named `name`.
    func fileName(for name: String) -> String {
        switch self {
        case .svg: "\(name).svg"
        case .png: "\(name).png"
        }
    }
}

/// Writes a diagram the page drew for a file (M24.14). An SVG is the page's drawing as it came. A
/// PNG is that drawing laid out by WebKit, which draws the preview too, in a web view that never
/// comes on screen, then drawn into a bitmap.
@MainActor enum DiagramExporter {
    /// Pixels for each point of the diagram, so a PNG is sharp on a Retina display.
    static let scale: Double = 2
    /// The most pixels on one side. A larger diagram is drawn at fewer pixels a point.
    static let mostPixels: Double = 8192

    enum Failure: LocalizedError {
        case notDrawn
        var errorDescription: String? { "Margin could not draw the diagram as a picture." }
    }

    /// How many pixels a PNG has for the diagram's size in points. A part of a pixel is a whole one.
    static func pixels(width: Double, height: Double) -> (wide: Int, high: Int) {
        let each = min(scale, mostPixels / max(width, height))
        return (Int((width * each).rounded(.up)), Int((height * each).rounded(.up)))
    }

    /// The page a PNG is drawn from: the drawing at the top left of a white page. Its policy loads
    /// nothing but what the drawing holds, so a picture a diagram names by address is never fetched.
    static func page(_ svg: String) -> String {
        #"<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:">"#
            + "<style>html, body { margin: 0; background: #fff; } svg { display: block; }</style></head><body>\(svg)</body></html>"
    }

    /// An SVG file's bytes: the drawing after the declaration that says it is XML in UTF-8.
    static func svgFile(_ diagram: RenderedDiagram) -> Data {
        Data("<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n\(diagram.svg)\n".utf8)
    }

    static func png(_ diagram: RenderedDiagram) async throws -> Data {
        let size = CGSize(width: diagram.width, height: diagram.height)
        let drawn = try await PageRenderer.page(page(diagram.svg), size: size)
        let (wide, high) = pixels(width: diagram.width, height: diagram.height)
        guard let provider = CGDataProvider(data: drawn as CFData), let source = CGPDFDocument(provider)?.page(at: 1),
              let space = CGColorSpace(name: CGColorSpace.sRGB),
              let context = CGContext(data: nil, width: wide, height: high, bitsPerComponent: 8, bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue)
        else { throw Failure.notDrawn }
        // The page is white from edge to edge, so the bitmap needs no fill of its own.
        let box = source.getBoxRect(.mediaBox)
        context.scaleBy(x: CGFloat(wide) / box.width, y: CGFloat(high) / box.height)
        context.drawPDFPage(source)
        guard let image = context.makeImage() else { throw Failure.notDrawn }
        let bitmap = NSBitmapImageRep(cgImage: image)
        // The size in points goes into the file, so it opens as large as the diagram and not twice that.
        bitmap.size = size
        guard let data = bitmap.representation(using: .png, properties: [:]) else { throw Failure.notDrawn }
        return data
    }

    static func write(_ diagram: RenderedDiagram, as format: DiagramFormat, to url: URL) async throws {
        switch format {
        case .svg: try svgFile(diagram).write(to: url, options: .atomic)
        case .png: try await png(diagram).write(to: url, options: .atomic)
        }
    }
}
