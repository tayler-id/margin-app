import AppKit
import WebKit
import XCTest
@testable import Margin

/// M24.14 from a note to a file, with the real page drawing the diagram: the built editor page in
/// a web view that is never put in a window, the real model, and the real exporter. Each file is
/// also kept in `build/diagram-export/`, to be opened and looked at.
@MainActor
final class DiagramExportPageTests: XCTestCase {
    private var root: URL!
    private var host: EditorHost!
    private var model: AppModel!

    private let flowchart = "# Launch\n\nThe plan.\n\n```mermaid\nflowchart TD\n    A[Start] --> B{Ready?}\n    B -->|Yes| C[Ship it]\n    B -->|No| D[Fix it]\n    D --> B\n```\n"
    private let schema = "# Shop\n\n```sql\nCREATE TABLE customers (id int PRIMARY KEY, name text);\nCREATE TABLE orders (id int PRIMARY KEY, customer_id int REFERENCES customers(id));\n```\n"

    private func open(_ name: String, _ text: String) async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("DiagramExportPageTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data(text.utf8).write(to: root.appendingPathComponent(name))
        let web = try XCTUnwrap(Bundle.main.resourceURL?.appendingPathComponent("Web"))
        host = EditorHost(webRoot: web)
        let defaults = try XCTUnwrap(UserDefaults(suiteName: "DiagramExportPageTests-\(UUID().uuidString)"))
        model = AppModel(editor: host, settings: AppSettings(defaults: defaults))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        host.onSave = { [model] save in await model?.save(save) ?? SaveResult(outcome: .failed) }
        try await model.choose(root, remember: false)
        await model.stopWatching()
    }

    override func tearDown() async throws {
        for url in [root, root?.appendingPathExtension("snapshots")] {
            if let url { try? FileManager.default.removeItem(at: url) }
        }
    }

    /// `build/diagram-export/` in this repository, found from this file's own place.
    private func kept(_ name: String) throws -> URL {
        let folder = URL(fileURLWithPath: #filePath).deletingLastPathComponent().deletingLastPathComponent().appendingPathComponent("build/diagram-export")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        return folder.appendingPathComponent(name)
    }

    /// A pixel's red, green and blue from 0 to 255, counted from the top left.
    private func pixel(_ image: NSBitmapImageRep, _ x: Int, _ y: Int) -> [Int] {
        guard let color = image.colorAt(x: x, y: y)?.usingColorSpace(.sRGB) else { return [] }
        return [color.redComponent, color.greenComponent, color.blueComponent].map { Int(($0 * 255).rounded()) }
    }

    /// The words of each label in a drawing, read as the XML a file is. Mermaid writes a label's words in pieces.
    private func labels(_ svg: String) throws -> [String] {
        let nodes = try XMLDocument(xmlString: svg).nodes(forXPath: "//*[local-name()='text']")
        return nodes.compactMap { $0.stringValue?.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
    }

    /// How many of the picture's pixels, sampled every fourth one each way, are darker than mid grey.
    private func ink(_ image: NSBitmapImageRep) -> Int {
        var count = 0
        for y in stride(from: 0, to: image.pixelsHigh, by: 4) {
            for x in stride(from: 0, to: image.pixelsWide, by: 4) where (pixel(image, x, y).first ?? 255) < 128 { count += 1 }
        }
        return count
    }

    func testANotesFlowchartBecomesAnSVGOfTextLabelsAndAPNGTwiceItsSize() async throws {
        try await open("Launch.md", flowchart)
        let asked = try await model.renderedDiagram()
        let diagram = try XCTUnwrap(asked)
        XCTAssertEqual(diagram.name, "Launch diagram")
        XCTAssertFalse(diagram.svg.contains("foreignObject"), "labels are SVG text, with no HTML inside the SVG")
        XCTAssertEqual(try labels(diagram.svg).sorted(), ["Fix it", "No", "Ready?", "Ship it", "Start", "Yes"])

        // The SVG file is XML that says its own size.
        let svg = try kept("Launch diagram.svg")
        try await DiagramExporter.write(diagram, as: .svg, to: svg)
        let xml = try XMLDocument(contentsOf: svg)
        let top = try XCTUnwrap(xml.rootElement())
        XCTAssertEqual(top.name, "svg")
        XCTAssertEqual([top.attribute(forName: "width")?.stringValue, top.attribute(forName: "height")?.stringValue].map { Double($0 ?? "") }, [diagram.width, diagram.height])
        XCTAssertGreaterThan(diagram.width, 100)
        XCTAssertGreaterThan(diagram.height, 200, "a flowchart of three rows is taller than it is wide")

        // The PNG is that drawing at two pixels a point, dark lines and words on white.
        let png = try kept("Launch diagram.png")
        try await DiagramExporter.write(diagram, as: .png, to: png)
        let image = try XCTUnwrap(NSBitmapImageRep(data: try Data(contentsOf: png)))
        XCTAssertEqual([image.pixelsWide, image.pixelsHigh], [Int((diagram.width * 2).rounded(.up)), Int((diagram.height * 2).rounded(.up))])
        XCTAssertEqual([pixel(image, 1, 1), pixel(image, image.pixelsWide - 2, image.pixelsHigh - 2)], [[255, 255, 255], [255, 255, 255]], "the corners are the white around the diagram")
        let dark = ink(image)
        let sampled = (image.pixelsWide / 4) * (image.pixelsHigh / 4)
        XCTAssertGreaterThan(dark, 300, "lines, arrowheads and six labels are drawn")
        XCTAssertLessThan(dark, sampled / 4, "and most of the picture is not ink")
    }

    func testASchemasTablesBecomeTheirEntityDiagram() async throws {
        try await open("Shop.md", schema)
        let asked = try await model.renderedDiagram()
        let diagram = try XCTUnwrap(asked)
        XCTAssertEqual(diagram.name, "Shop diagram")
        XCTAssertFalse(diagram.svg.contains("foreignObject"))
        XCTAssertEqual(try labels(diagram.svg).sorted(), ["FK", "PK", "PK", "customer_id", "customer_id", "customers", "id", "id", "int", "int", "int", "name", "orders", "text"])
        let png = try kept("Shop diagram.png")
        try await DiagramExporter.write(diagram, as: .png, to: png)
        let image = try XCTUnwrap(NSBitmapImageRep(data: try Data(contentsOf: png)))
        XCTAssertEqual([image.pixelsWide, image.pixelsHigh], [Int((diagram.width * 2).rounded(.up)), Int((diagram.height * 2).rounded(.up))])
        XCTAssertGreaterThan(ink(image), 300)
    }

    func testANoteWithNoDiagramGivesNothingToSave() async throws {
        try await open("Words.md", "# Words\n\nNo diagram here.\n")
        // The page answers null, which is nothing to save and not a fault.
        var outcome = "threw"
        do { outcome = try await model.renderedDiagram() == nil ? "nothing" : "a diagram" } catch { outcome = "threw \(error.localizedDescription)" }
        XCTAssertEqual(outcome, "nothing")
    }
}
