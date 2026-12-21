import XCTest
@testable import Margin

/// M24.18: links to a section that moved to its own note, and links in the moved text, as literal text.
final class SectionMoveTests: XCTestCase {
    private func meta(_ path: String) -> NoteMeta {
        let name = (path as NSString).lastPathComponent
        let folder = (path as NSString).deletingLastPathComponent
        return NoteMeta(id: NoteID(relativePath: path), title: (name as NSString).deletingPathExtension, folder: folder, modified: Date(timeIntervalSince1970: 0), size: 1)
    }

    private let origin = NoteID(relativePath: "Notes/Harbour.md")
    private let new = NoteID(relativePath: "Notes/Sizes.md")
    private let moved = ["Sizes", "Posts"]

    /// `text`, written in `note`, after the links into the moved section point at the new note.
    private func retargeted(_ text: String, in note: String, notes: [String] = ["Notes/Harbour.md", "Notes/Sizes.md", "Plan.md", "Work/Draft.md"], to target: NoteID? = nil) -> String {
        let edits = SectionMove.retarget(in: text, of: NoteID(relativePath: note), origin: origin, moved: moved, to: target ?? new, among: notes.map(meta))
        XCTAssertTrue(HeadingRewrite.fit(edits, in: text), "the edits are in order and inside the text")
        return HeadingRewrite.applying(edits, to: text)
    }

    func testWikilinksToTheSectionPointAtTheNewNoteAndToAHeadingUnderItAtThatHeadingThere() {
        XCTAssertEqual(
            retargeted("See [[Harbour#Sizes]], [[Harbour#Posts|the posts]], ![[Harbour#Sizes]], [[Harbour#Light]], [[Harbour]], [[Harbour|#Sizes]] and `[[Harbour#Sizes]]`.\n", in: "Plan.md"),
            "See [[Sizes]], [[Sizes#Posts|the posts]], ![[Sizes]], [[Harbour#Light]], [[Harbour]], [[Harbour|#Sizes]] and `[[Harbour#Sizes]]`.\n")
    }

    func testAHeadingMatchesFoldedAndAPathNamesTheNoteToo() {
        XCTAssertEqual(retargeted("[[harbour#sizes]] [[Notes/Harbour#POSTS]] [[Notes/Harbour.md#Sizes|S]]\n", in: "Plan.md"), "[[Sizes]] [[Sizes#POSTS]] [[Sizes|S]]\n")
    }

    func testMarkdownLinksKeepTheirFolderAndTheirFragmentsShape() {
        XCTAssertEqual(
            retargeted("[a](../Notes/Harbour.md#sizes) [b](../Notes/Harbour.md#posts) [c](<../Notes/Harbour.md#Sizes>) [d](../Notes/Harbour.md#light) [e](../Notes/Harbour.md) [own](#sizes) [f](../Plan.md#sizes) [g](../notes/harbour.md#sizes)\n", in: "Work/Draft.md"),
            "[a](../Notes/Sizes.md) [b](../Notes/Sizes.md#posts) [c](<../Notes/Sizes.md>) [d](../Notes/Harbour.md#light) [e](../Notes/Harbour.md) [own](#sizes) [f](../Plan.md#sizes) [g](../notes/Sizes.md)\n")
    }

    func testTheOriginsOwnLinksIntoTheSectionPointAtTheNewNote() {
        XCTAssertEqual(
            retargeted("[[#Sizes]] [[#Posts]] [[#Light]] [x](#sizes) [y](#posts) [z](#light)\n", in: "Notes/Harbour.md"),
            "[[Sizes]] [[Sizes#Posts]] [[#Light]] [x](Sizes.md) [y](Sizes.md#posts) [z](#light)\n")
    }

    func testANewNoteWhoseTitleAnotherSharesIsNamedByItsPathAndASpaceIsEncoded() {
        let spaced = NoteID(relativePath: "Notes/Sizes of things.md")
        XCTAssertEqual(
            retargeted("[[Harbour#Sizes]] [m](Notes/Harbour.md#sizes) [n](<Notes/Harbour.md#sizes>)\n", in: "Plan.md", notes: ["Notes/Harbour.md", "Notes/Sizes of things.md", "Sizes of things.md", "Plan.md"], to: spaced),
            "[[Notes/Sizes of things]] [m](Notes/Sizes%20of%20things.md) [n](<Notes/Sizes of things.md>)\n")
    }

    func testAFragmentMatchesTheHeadingsSlugAsThePreviewMakesIt() {
        let edits = SectionMove.retarget(in: "[p](Notes/Harbour.md#posts-and-rails) [q](Notes/Harbour.md#Posts%20and%20rails)\n", of: NoteID(relativePath: "Plan.md"), origin: origin, moved: ["Sizes", "Posts and rails"], to: new, among: ["Notes/Harbour.md", "Notes/Sizes.md", "Plan.md"].map(meta))
        XCTAssertEqual(HeadingRewrite.applying(edits, to: "[p](Notes/Harbour.md#posts-and-rails) [q](Notes/Harbour.md#Posts%20and%20rails)\n"), "[p](Notes/Sizes.md#posts-and-rails) [q](Notes/Sizes.md#Posts%20and%20rails)\n")
    }

    func testANoteWithNoLinkIntoTheSectionGetsNoEdit() {
        XCTAssertEqual(SectionMove.retarget(in: "[[Harbour]] and [[Plan#Sizes]] and [[#Sizes]]\n", of: NoteID(relativePath: "Work/Draft.md"), origin: origin, moved: moved, to: new, among: ["Notes/Harbour.md", "Plan.md", "Work/Draft.md"].map(meta)), [])
    }

    func testTheMovedTextsLinksToHeadingsThatStayedNameTheOrigin() {
        XCTAssertEqual(
            SectionMove.outward("# Sizes\n\nSee [[#Posts]], [[#Light|light]], [[Plan#Light]], [l](#light), [p](#posts), [o](Plan.md#light) and `[[#Light]]`.\n", origin: origin, moved: moved, among: ["Notes/Harbour.md", "Notes/Sizes.md"].map(meta)),
            "# Sizes\n\nSee [[#Posts]], [[Harbour#Light|light]], [[Plan#Light]], [l](Harbour.md#light), [p](#posts), [o](Plan.md#light) and `[[#Light]]`.\n")
    }

    func testAnOriginWithASpaceIsEncodedOutsideAngleBracketsAndAMovedHeadingMatchesByItsSlug() {
        XCTAssertEqual(
            SectionMove.outward("[[#Light]] [l](#light) [m](<#light>) [p](#posts-and-rails) [q](#Posts%20and%20rails)\n", origin: NoteID(relativePath: "Notes/Old harbour.md"), moved: ["Sizes", "Posts and rails"], among: ["Notes/Old harbour.md", "Notes/Sizes.md"].map(meta)),
            "[[Old harbour#Light]] [l](Old%20harbour.md#light) [m](<Old harbour.md#light>) [p](#posts-and-rails) [q](#Posts%20and%20rails)\n")
    }
}
