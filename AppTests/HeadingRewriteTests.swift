import XCTest
@testable import Margin

final class HeadingRewriteTests: XCTestCase {
    private func meta(_ path: String) -> NoteMeta {
        let name = (path as NSString).lastPathComponent
        let folder = (path as NSString).deletingLastPathComponent
        return NoteMeta(id: NoteID(relativePath: path), title: (name as NSString).deletingPathExtension, folder: folder, modified: Date(timeIntervalSince1970: 0), size: 1)
    }

    private let notes = ["Plan.md", "Ideas.md", "Planning.md", "Projects/Spec.md"]

    /// `text`, written in `note`, after `target`'s heading `old` is renamed `new`, and how many links changed.
    private func renamed(_ text: String, in note: String = "Ideas.md", target: String = "Plan.md", from old: String = "Goals", to new: String = "Aims") -> (String, Int) {
        let edits = HeadingRewrite.edits(in: text, of: NoteID(relativePath: note), target: NoteID(relativePath: target), from: old, to: new, among: notes.map(meta))
        return (HeadingRewrite.applying(edits, to: text), edits.count)
    }

    func testWikilinksToTheHeadingKeepTheirFormAliasAndEmbedMark() {
        let (text, count) = renamed("See [[Plan#Goals]], [[plan#goals|the goals]], ![[Plan#Goals]] and [[Plan.md#Goals]].\n")
        XCTAssertEqual(text, "See [[Plan#Aims]], [[plan#Aims|the goals]], ![[Plan#Aims]] and [[Plan.md#Aims]].\n")
        XCTAssertEqual(count, 4)
    }

    func testLinksInsideCodeStayAsWritten() {
        let (text, count) = renamed("`[[Plan#Goals]]` and `[x](Plan.md#goals)`\n```\n[[Plan#Goals]]\n```\n[[Plan#Goals]]\n")
        XCTAssertEqual(text, "`[[Plan#Goals]]` and `[x](Plan.md#goals)`\n```\n[[Plan#Goals]]\n```\n[[Plan#Aims]]\n")
        XCTAssertEqual(count, 1)
    }

    func testOtherHeadingsAndOtherNotesStayAsTheyAre() {
        let source = "[[Plan#Goal]] [[Planning#Goals]] [[Plan]] [[Ideas#Goals]] [[Plan#Goals and more]] [[Plan#Goals#Sub]] [a](Planning.md#goals)"
        let (text, count) = renamed(source)
        XCTAssertEqual(text, source)
        XCTAssertEqual(count, 0)
    }

    func testTheHeadingMatchesFoldedAndTrimmed() {
        let (text, count) = renamed("[[Plan# GOALS ]] and [[Plan#Gōals]]")
        XCTAssertEqual(text, "[[Plan#Aims]] and [[Plan#Aims]]")
        XCTAssertEqual(count, 2)
    }

    func testALinkWithNoNoteNamesTheNoteItIsIn() {
        let source = "[[#Goals]] and [the goals](#goals) and [[#Goals|aims]]"
        XCTAssertEqual(renamed(source, in: "Plan.md").0, "[[#Aims]] and [the goals](#aims) and [[#Aims|aims]]")
        XCTAssertEqual(renamed(source, in: "Ideas.md").0, source)
    }

    func testAMarkdownFragmentKeepsItsShapeAsASlugOrAsText() {
        let source = "[a](Plan.md#launch-dates) [b](Plan.md#Launch%20dates) [c](<Plan.md#Launch dates>) [d](Projects/../Plan.md#launch-dates \"t\") [e](Plan.md#goals)"
        let (text, count) = renamed(source, from: "Launch dates", to: "Ship dates, final")
        XCTAssertEqual(text, "[a](Plan.md#ship-dates-final) [b](Plan.md#Ship%20dates,%20final) [c](<Plan.md#Ship dates, final>) [d](Projects/../Plan.md#ship-dates-final \"t\") [e](Plan.md#goals)")
        XCTAssertEqual(count, 4)
    }

    func testANoteNamedByPathFromAnotherFolder() {
        let (text, count) = renamed("[[Projects/Spec#Goals]] and [s](Projects/Spec.md#goals)", target: "Projects/Spec.md")
        XCTAssertEqual(text, "[[Projects/Spec#Aims]] and [s](Projects/Spec.md#aims)")
        XCTAssertEqual(count, 2)
    }

    func testEditsCountUTF16AsTheEditorDoes() {
        let edits = HeadingRewrite.edits(in: "😀 [[Plan#Goals]]", of: NoteID(relativePath: "Ideas.md"), target: NoteID(relativePath: "Plan.md"), from: "Goals", to: "Aims", among: notes.map(meta))
        XCTAssertEqual(edits, [HeadingRewrite.Edit(from: 10, to: 15, insert: "Aims")])
    }

    func testEditsFitWhenTheyAreInOrderApartAndInsideTheText() {
        let text = "a📝b"
        let edit = { (from: Int, to: Int) in HeadingRewrite.Edit(from: from, to: to, insert: "x") }
        XCTAssertTrue(HeadingRewrite.fit([], in: text))
        XCTAssertTrue(HeadingRewrite.fit([edit(0, 1), edit(1, 4)], in: text), "the emoji is two units, so the text ends at 4")
        XCTAssertFalse(HeadingRewrite.fit([edit(0, 5)], in: text), "past the end")
        XCTAssertFalse(HeadingRewrite.fit([edit(2, 3), edit(0, 1)], in: text), "out of order")
        XCTAssertFalse(HeadingRewrite.fit([edit(0, 2), edit(1, 3)], in: text), "overlapping")
        XCTAssertFalse(HeadingRewrite.fit([edit(3, 2)], in: text), "backwards")
        XCTAssertFalse(HeadingRewrite.fit([edit(-1, 2)], in: text), "before the start")
        XCTAssertFalse(HeadingRewrite.fit([edit(1, 2)], in: text), "ending inside the emoji's two units")
        XCTAssertFalse(HeadingRewrite.fit([edit(2, 3)], in: text), "starting inside them")
        XCTAssertTrue(HeadingRewrite.fit([edit(1, 3)], in: text), "the whole emoji")
    }
}
