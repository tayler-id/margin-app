import AppKit
import XCTest
@testable import Margin

/// Polls `condition` on the main actor until it holds, failing after `timeout`.
@MainActor func waitUntil(timeout: Duration = .seconds(2), file: StaticString = #filePath, line: UInt = #line, _ condition: () -> Bool) async {
    let deadline = ContinuousClock.now + timeout
    while !condition() {
        guard ContinuousClock.now < deadline else { return XCTFail("condition never held", file: file, line: line) }
        try? await Task.sleep(for: .milliseconds(10))
    }
}

/// Renders the list in a window that is never ordered onto the screen.
@MainActor
final class NoteListTests: XCTestCase {
    private var list: NoteListController!
    private var window: NSWindow!
    private let noon = Calendar.current.date(bySettingHour: 12, minute: 0, second: 0, of: Date()) ?? Date()
    private var cafe: NoteMeta { NoteMeta(id: NoteID(relativePath: "Journal/Café.md"), title: "Café", folder: "Journal", modified: noon - 5 * 60, size: 40) }
    private var groceries: NoteMeta { NoteMeta(id: NoteID(relativePath: "Groceries.md"), title: "Groceries", folder: "", modified: noon - 3 * 3600, size: 40) }

    override func setUp() async throws {
        list = NoteListController()
        let noon = self.noon
        list.now = { noon }
        list.snippet = { meta, _ in
            meta.title == "Café" ? Snippet(text: "Order a Café au lait.", highlights: [NSRange(location: 8, length: 4)]) : nil
        }
        window = NSWindow(contentRect: NSRect(x: 0, y: 0, width: 280, height: 240), styleMask: [.borderless], backing: .buffered, defer: false)
        window.appearance = NSAppearance(named: .aqua)
        window.contentView = list.scrollView
        list.show([cafe, groceries], query: "cafe")
        list.scrollView.layoutSubtreeIfNeeded()
    }

    private func cell(_ row: Int) -> NoteCellView? {
        list.tableView.view(atColumn: 0, row: row, makeIfNecessary: true) as? NoteCellView
    }

    /// The color at a point in the list, in points from its top left, in sRGB.
    private func color(atX x: CGFloat, y: CGFloat) throws -> NSColor {
        let view = try XCTUnwrap(window.contentView)
        view.layoutSubtreeIfNeeded()
        let rep = try XCTUnwrap(view.bitmapImageRepForCachingDisplay(in: view.bounds))
        view.cacheDisplay(in: view.bounds, to: rep)
        let scale = CGFloat(rep.pixelsWide) / view.bounds.width
        return try XCTUnwrap(rep.colorAt(x: Int(x * scale), y: Int(y * scale))?.usingColorSpace(.sRGB))
    }

    func testRowsShowTitleTimeFolderAndSnippet() async throws {
        XCTAssertEqual(list.rows, [cafe.id, groceries.id])
        let first = try XCTUnwrap(cell(0))
        await waitUntil { first.detail.stringValue != "Journal" }
        XCTAssertEqual([first.title.stringValue, first.time.stringValue, first.detail.stringValue], ["Café", "5 min", "Journal · Order a Café au lait."])
        let second = try XCTUnwrap(cell(1))
        XCTAssertEqual([second.title.stringValue, second.time.stringValue, second.detail.stringValue], ["Groceries", "3 h", ""])
        let font = { (at: Int) in first.detail.attributedStringValue.attribute(.font, at: at, effectiveRange: nil) as? NSFont }
        XCTAssertEqual(font(18), NSFont.systemFont(ofSize: 12, weight: .semibold), "the matched word is heavier")
        XCTAssertEqual(font(12), NSFont.systemFont(ofSize: 12, weight: .regular))
    }

    func testSelectionIsABrighterNeutralSurfaceWithHeavierTitleAndNoOutline() throws {
        list.tableView.selectRowIndexes([0], byExtendingSelection: false)
        let row = NoteListController.rowHeight
        let selected = try color(atX: 140, y: row - 6)
        let unselected = try color(atX: 140, y: row * 2 - 6)
        XCTAssertNotEqual(selected, unselected, "the selected row has its own surface")
        XCTAssertLessThan(selected.saturationComponent, 0.08, "the selection surface is neutral, not the accent color")
        XCTAssertLessThan(try color(atX: 1, y: row / 2).saturationComponent, 0.08, "no colored edge on the selected row")
        XCTAssertEqual(cell(0)?.title.font, NSFont.systemFont(ofSize: 13, weight: .semibold))
        XCTAssertEqual(cell(1)?.title.font, NSFont.systemFont(ofSize: 13, weight: .medium), "an unselected title is 13-point medium (U4)")
    }

    /// SPEC "Panel anatomy", list rows (U4): 70-point rows with two 12-point lines on a 15-point pitch.
    func testRowsAre70PointsWithTwoLinesOfPreview() throws {
        XCTAssertEqual(NoteListController.rowHeight, 70)
        XCTAssertEqual(list.tableView.rowHeight, 70)
        let detail = try XCTUnwrap(cell(0)?.detail)
        XCTAssertEqual(detail.maximumNumberOfLines, 2)
        XCTAssertEqual(detail.cell?.truncatesLastVisibleLine, true)
        let text = detail.attributedStringValue
        XCTAssertGreaterThan(text.length, 0)
        let style = try XCTUnwrap(text.attribute(.paragraphStyle, at: text.length - 1, effectiveRange: nil) as? NSParagraphStyle)
        XCTAssertEqual([style.minimumLineHeight, style.maximumLineHeight], [15, 15])
        XCTAssertEqual(text.attribute(.font, at: text.length - 1, effectiveRange: nil) as? NSFont, NSFont.systemFont(ofSize: 12, weight: .regular))
    }

    func testRowsAreSeparatedByNeutralHairlines() throws {
        let row = NoteListController.rowHeight
        let line = try color(atX: 140, y: row - 0.5)
        let surface = try color(atX: 140, y: row - 6)
        XCTAssertNotEqual(line, surface, "a hairline ends each row")
        XCTAssertLessThan(line.saturationComponent, 0.08)
    }

    /// Renders the panel's content, never on screen, in both appearances. With
    /// TEST_RUNNER_MARGIN_SHOT_DIR set, xcodebuild hands the test MARGIN_SHOT_DIR and the PNGs
    /// land there for the loop to look at.
    func testThePanelRendersTheListInLightAndDark() async throws {
        let metas = [
            groceries,
            NoteMeta(id: NoteID(relativePath: "Journal/2026-10-26.md"), title: "2026-10-26", folder: "Journal", modified: noon - 95 * 60, size: 90),
            NoteMeta(id: NoteID(relativePath: "Projects/Margin/Launch plan.md"), title: "Launch plan", folder: "Projects/Margin", modified: noon - 5 * 3600, size: 140),
            NoteMeta(id: NoteID(relativePath: "Ideas.md"), title: "Ideas", folder: "", modified: noon - 26 * 3600, size: 70),
            cafe,
        ]
        let lines = [
            "Groceries": Snippet(text: "coffee beans, the light roast", highlights: [NSRange(location: 0, length: 6)]),
            "2026-10-26": Snippet(text: "The panel opened faster than the coffee machine.", highlights: [NSRange(location: 33, length: 6)]),
            "Launch plan": Snippet(text: "Ship the note list, then search highlighting.", highlights: []),
            "Café": Snippet(text: "Warm the milk, pour it over strong coffee.", highlights: [NSRange(location: 35, length: 6)]),
        ]
        list.snippet = { meta, _ in lines[meta.title] }
        list.show(metas, query: "coffee")
        list.select(groceries.id)
        let editor = NSView()
        let panel = PanelController(editor: editor, list: list.scrollView)
        panel.searchField.stringValue = "coffee"
        let content = try XCTUnwrap(panel.panel.contentView)
        panel.panel.setContentSize(PanelController.defaultSize)
        content.layoutSubtreeIfNeeded()
        await waitUntil { [self] in cell(0)?.detail.stringValue.contains("coffee") == true && cell(4)?.detail.stringValue.contains("coffee") == true }
        var renders: [Data] = []
        for (name, appearance) in [("light", NSAppearance.Name.aqua), ("dark", .darkAqua)] {
            panel.panel.appearance = NSAppearance(named: appearance)
            func redraw(_ view: NSView) {
                view.needsDisplay = true
                view.subviews.forEach(redraw)
            }
            redraw(content)
            content.layoutSubtreeIfNeeded()
            XCTAssertEqual(content.bounds.size, PanelController.defaultSize)
            let rep = try XCTUnwrap(content.bitmapImageRepForCachingDisplay(in: content.bounds))
            content.cacheDisplay(in: content.bounds, to: rep)
            // The panel draws on the window background, which cacheDisplay leaves out.
            var background = NSColor.windowBackgroundColor
            NSAppearance(named: appearance)?.performAsCurrentDrawingAppearance {
                background = NSColor.windowBackgroundColor.usingColorSpace(.sRGB) ?? background
            }
            let out = try XCTUnwrap(NSBitmapImageRep(
                bitmapDataPlanes: nil, pixelsWide: rep.pixelsWide, pixelsHigh: rep.pixelsHigh, bitsPerSample: 8, samplesPerPixel: 4,
                hasAlpha: true, isPlanar: false, colorSpaceName: .deviceRGB, bytesPerRow: 0, bitsPerPixel: 0
            ))
            let canvas = NSRect(x: 0, y: 0, width: rep.pixelsWide, height: rep.pixelsHigh)
            NSGraphicsContext.saveGraphicsState()
            NSGraphicsContext.current = NSGraphicsContext(bitmapImageRep: out)
            background.setFill()
            canvas.fill()
            rep.draw(in: canvas, from: .zero, operation: .sourceOver, fraction: 1, respectFlipped: false, hints: nil)
            NSGraphicsContext.restoreGraphicsState()
            let png = try XCTUnwrap(out.representation(using: .png, properties: [:]))
            renders.append(png)
            if let folder = ProcessInfo.processInfo.environment["MARGIN_SHOT_DIR"] {
                try png.write(to: URL(fileURLWithPath: folder).appendingPathComponent("list-render-\(name).png"))
            }
        }
        XCTAssertNotEqual(renders[0], renders[1], "dark differs from light")
    }

    func testTheListFollowsTheOpenNoteWithoutReportingASelection() {
        var picked: [NoteID] = []
        list.onSelect = { picked.append($0) }
        list.select(groceries.id)
        XCTAssertEqual(list.tableView.selectedRow, 1)
        list.tableView.selectRowIndexes([0], byExtendingSelection: false)
        XCTAssertEqual(picked, [cafe.id])
    }
}
