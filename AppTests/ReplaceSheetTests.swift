import AppKit
import XCTest
@testable import Margin

/// The words and the preview of the Replace in Notes sheet (M24.20).
@MainActor
final class ReplaceSheetTests: XCTestCase {
    private let plan = ReplacePreview.Note(id: NoteID(relativePath: "Plan.md"), title: "Plan", count: 2, lines: [[.kept("Buy "), .removed("oat"), .added("rice"), .kept(" milk")]])
    private let cafe = ReplacePreview.Note(id: NoteID(relativePath: "Café.md"), title: "Café", count: 1, lines: [[.removed("oat"), .added("rice")]])

    func testTheSheetNamesItsFieldsAndItsButton() {
        XCTAssertEqual(ReplaceSheet.text, ReplaceSheet.Text(title: "Replace in Notes", find: "Find", replace: "Replace with", pattern: "Regular expression", action: "Replace"))
    }

    func testTheCountLineSaysHowManyMatchesInHowManyNotes() {
        XCTAssertEqual(ReplaceSheet.countLine(ReplacePreview(notes: []), find: ""), "Type the text to find.")
        XCTAssertEqual(ReplaceSheet.countLine(ReplacePreview(notes: []), find: "oat"), "No note holds “oat”.")
        XCTAssertEqual(ReplaceSheet.countLine(ReplacePreview(notes: [cafe]), find: "oat"), "1 match in 1 note.")
        XCTAssertEqual(ReplaceSheet.countLine(ReplacePreview(notes: [plan, cafe]), find: "oat"), "3 matches in 2 notes.")
    }

    /// M24.201: a pattern's problem takes the count line's place.
    func testTheCountLineSaysWhatAPatternGotWrong() {
        XCTAssertEqual(ReplaceSheet.countLine(ReplacePreview(notes: [], problem: .invalidPattern), find: "("), "Invalid pattern")
        XCTAssertEqual(ReplaceSheet.countLine(ReplacePreview(notes: [], problem: .patternTooSlow), find: "(a+)+b"), "Pattern took too long")
    }

    /// The text found is struck through and the replacement follows it in semibold. Weight and a
    /// line carry the change, and no color does.
    func testThePreviewStrikesWhatWasFoundAndSetsTheReplacementInSemibold() throws {
        let text = ReplaceSheet.previewText(ReplacePreview(notes: [plan, cafe]))
        XCTAssertEqual(text.string, "Plan 2\nBuy oatrice milk\nCafé 1\noatrice\n")
        let string = text.string as NSString
        func attributes(of piece: String, after start: Int = 0) -> [NSAttributedString.Key: Any] {
            let range = string.range(of: piece, range: NSRange(location: start, length: string.length - start))
            return text.attributes(at: range.location, effectiveRange: nil)
        }
        let semibold = NSFont.systemFont(ofSize: 12, weight: .semibold)
        let regular = NSFont.systemFont(ofSize: 12)
        XCTAssertEqual(attributes(of: "Plan")[.font] as? NSFont, semibold)
        XCTAssertEqual(attributes(of: "Plan")[.foregroundColor] as? NSColor, .labelColor)
        XCTAssertEqual(attributes(of: "2")[.foregroundColor] as? NSColor, .secondaryLabelColor)
        XCTAssertEqual(attributes(of: "Buy ")[.font] as? NSFont, regular)
        XCTAssertEqual(attributes(of: "Buy ")[.foregroundColor] as? NSColor, .secondaryLabelColor)
        XCTAssertEqual(attributes(of: "oat")[.strikethroughStyle] as? Int, NSUnderlineStyle.single.rawValue)
        XCTAssertEqual(attributes(of: "oat")[.foregroundColor] as? NSColor, .secondaryLabelColor)
        XCTAssertEqual(attributes(of: "rice")[.font] as? NSFont, semibold)
        XCTAssertEqual(attributes(of: "rice")[.foregroundColor] as? NSColor, .labelColor)
        XCTAssertNil(attributes(of: "rice")[.strikethroughStyle])
        var colors: Set<NSColor> = []
        text.enumerateAttribute(.foregroundColor, in: NSRange(location: 0, length: text.length)) { value, _, _ in
            if let color = value as? NSColor { colors.insert(color) }
        }
        XCTAssertEqual(colors, [.labelColor, .secondaryLabelColor])
    }

    func testThePreviewStopsAtAHundredLinesAndSaysHowManyMore() {
        let many = ReplacePreview.Note(id: NoteID(relativePath: "Many.md"), title: "Many", count: 150, lines: Array(repeating: [.removed("a"), .added("b")], count: 150))
        let text = ReplaceSheet.previewText(ReplacePreview(notes: [many]))
        let lines = text.string.split(separator: "\n")
        XCTAssertEqual(lines.count, 102)
        XCTAssertEqual(lines.last, "and 50 more lines")
        XCTAssertEqual(ReplaceSheet.shownLines, 100)
    }

    func testTheResultSaysWhatWasReplacedAndWhatWasLeft() {
        let change = AppModel.BulkChange.replaceText(find: "oat", with: "rice")
        let two = [NoteID(relativePath: "Plan.md"), NoteID(relativePath: "Café.md")]
        XCTAssertEqual(BulkEditSheet.doneLine(change, AcrossResult(applied: two, held: [])), "Replaced “oat” in 2 notes.")
        let held = AcrossHeld(id: NoteID(relativePath: "Bad.md"), reason: "Bad.md is not UTF-8.")
        XCTAssertEqual(BulkEditSheet.doneLine(change, AcrossResult(applied: [two[0]], held: [held])), "Replaced “oat” in 1 note. Bad.md is not UTF-8.")
        XCTAssertEqual(BulkEditSheet.doneLine(change, AcrossResult(applied: [], held: [])), "No note changed.")
    }
}
