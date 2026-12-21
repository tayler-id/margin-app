import AppKit
import UniformTypeIdentifiers
import XCTest
@testable import Margin

/// M24.14: a diagram the page drew for a file becomes an SVG file, or a PNG drawn by WebKit in a
/// web view that never comes on screen.
@MainActor
final class DiagramExportTests: XCTestCase {
    /// 100 by 50 points: black on the left half, nothing on the right.
    private let halves = RenderedDiagram(
        name: "Launch diagram",
        svg: ##"<svg xmlns="http://www.w3.org/2000/svg" width="100" height="50" viewBox="0 0 100 50"><rect width="50" height="50" fill="#000"/></svg>"##,
        width: 100, height: 50)

    private var folder: URL!

    override func setUp() async throws {
        folder = FileManager.default.temporaryDirectory.appendingPathComponent("DiagramExportTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        if let folder { try? FileManager.default.removeItem(at: folder) }
    }

    /// A pixel's red, green, blue and alpha from 0 to 255, counted from the top left.
    private func pixel(_ image: NSBitmapImageRep, _ x: Int, _ y: Int) -> [Int] {
        guard let color = image.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { return [] }
        return [color.redComponent, color.greenComponent, color.blueComponent, color.alphaComponent].map { Int(($0 * 255).rounded()) }
    }

    func testTheFormatsNameTheirFiles() {
        XCTAssertEqual(DiagramFormat.allCases.map(\.title), ["SVG", "PNG"])
        XCTAssertEqual(DiagramFormat.allCases.map { $0.fileName(for: "Launch diagram") }, ["Launch diagram.svg", "Launch diagram.png"])
        XCTAssertEqual(DiagramFormat.allCases.map(\.type), [.svg, .png])
    }

    func testAPNGHasTwoPixelsAPointUpToALimitOnEachSide() {
        func pair(_ width: Double, _ height: Double) -> [Int] {
            let size = DiagramExporter.pixels(width: width, height: height)
            return [size.wide, size.high]
        }
        XCTAssertEqual(pair(100, 50), [200, 100])
        XCTAssertEqual(pair(120.5, 80.2), [241, 161], "a part of a pixel is a whole one")
        // A diagram too large for two pixels a point is drawn at fewer, with its shape kept.
        XCTAssertEqual(pair(10_000, 100), [8192, 82])
        XCTAssertEqual(pair(100, 8192), [100, 8192])
        XCTAssertEqual(pair(4096, 4096), [8192, 8192], "the limit itself is allowed")
        XCTAssertEqual(pair(0.2, 0.2), [1, 1])
    }

    func testAnSVGFileIsTheDrawingAfterAnXMLDeclaration() async throws {
        let url = folder.appendingPathComponent("Launch diagram.svg")
        try await DiagramExporter.write(halves, as: .svg, to: url)
        XCTAssertEqual(
            String(decoding: try Data(contentsOf: url), as: UTF8.self),
            "<?xml version=\"1.0\" encoding=\"UTF-8\"?>\n<svg xmlns=\"http://www.w3.org/2000/svg\" width=\"100\" height=\"50\" viewBox=\"0 0 100 50\"><rect width=\"50\" height=\"50\" fill=\"#000\"/></svg>\n")
    }

    func testThePageAPNGIsDrawnFromLoadsNothingFromOutside() {
        XCTAssertEqual(
            DiagramExporter.page("<svg/>"),
            ##"<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>html, body { margin: 0; background: #fff; } svg { display: block; }</style></head><body><svg/></body></html>"##)
    }

    func testAPNGHoldsTheDrawingOnWhiteAtTwoPixelsAPoint() async throws {
        let data = try await DiagramExporter.png(halves)
        let image = try XCTUnwrap(NSBitmapImageRep(data: data))
        XCTAssertEqual([image.pixelsWide, image.pixelsHigh], [200, 100])
        XCTAssertEqual([image.size.width, image.size.height], [100, 50], "the file says its size in points, so it opens at the diagram's size")
        XCTAssertEqual(pixel(image, 20, 50), [0, 0, 0, 255])
        XCTAssertEqual(pixel(image, 180, 50), [255, 255, 255, 255], "where the drawing has nothing, the PNG is white and not clear")
        // The drawing's own edge is at the middle, top to bottom.
        XCTAssertEqual([pixel(image, 95, 2), pixel(image, 105, 2), pixel(image, 95, 97), pixel(image, 105, 97)], [[0, 0, 0, 255], [255, 255, 255, 255], [0, 0, 0, 255], [255, 255, 255, 255]])
    }

    func testAPNGOfALargeDiagramKeepsToTheLimit() async throws {
        let wide = RenderedDiagram(name: "Wide", svg: ##"<svg xmlns="http://www.w3.org/2000/svg" width="5000" height="20" viewBox="0 0 5000 20"><rect x="4990" width="10" height="20" fill="#000"/></svg>"##, width: 5000, height: 20)
        let data = try await DiagramExporter.png(wide)
        let image = try XCTUnwrap(NSBitmapImageRep(data: data))
        XCTAssertEqual([image.pixelsWide, image.pixelsHigh], [8192, 33])
        XCTAssertEqual(pixel(image, 8188, 16), [0, 0, 0, 255], "the far end of the drawing is in the picture")
        XCTAssertEqual(pixel(image, 4000, 16), [255, 255, 255, 255])
    }

    func testWritingAPNGPutsAPNGFileAtTheURL() async throws {
        let url = folder.appendingPathComponent("Launch diagram.png")
        try await DiagramExporter.write(halves, as: .png, to: url)
        XCTAssertEqual([UInt8](try Data(contentsOf: url).prefix(8)), [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A])
    }
}
