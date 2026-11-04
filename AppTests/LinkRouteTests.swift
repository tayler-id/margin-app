import Foundation
import XCTest
@testable import Margin

final class LinkRouteTests: XCTestCase {
    private let tasks = NoteID(relativePath: "Folder/Tasks.md")

    func testWebAndMailLinksGoToTheirDefaultApps() throws {
        for href in ["https://example.com/a?b=1", "http://x.test", "mailto:me@example.com", "HTTPS://EXAMPLE.COM"] {
            XCTAssertEqual(LinkRoute.decide(href, from: tasks), .external(try XCTUnwrap(URL(string: href))), href)
        }
    }

    func testARelativeMarkdownLinkOpensThatNoteFromTheOpenNotesFolder() {
        XCTAssertEqual(LinkRoute.decide("Other.md", from: tasks), .note(NoteID(relativePath: "Folder/Other.md")))
        XCTAssertEqual(LinkRoute.decide("../Other/Note.md#part", from: tasks), .note(NoteID(relativePath: "Other/Note.md")))
        XCTAssertEqual(LinkRoute.decide("./Sub/My%20Note.md?x=1", from: tasks), .note(NoteID(relativePath: "Folder/Sub/My Note.md")))
        XCTAssertEqual(LinkRoute.decide("Cafe\u{0301}.MD", from: tasks), .note(NoteID(relativePath: "Folder/Caf\u{E9}.MD")))
        XCTAssertEqual(LinkRoute.decide("Other.md", from: nil), .note(NoteID(relativePath: "Other.md")))
    }

    func testLinksThatLeaveTheFolderOrAreNotNotesGoNowhere() {
        for href in ["../../Outside.md", "/etc/notes.md", "//host/x.md", "file:///etc/hosts.md", "javascript:alert(1)", "margin-file:///x.md", "Doc.pdf", "Folder/", "#part", ""] {
            XCTAssertEqual(LinkRoute.decide(href, from: tasks), LinkRoute.none, href)
        }
    }

    /// Copy Wikilink (U8) writes the shortest link that finds the note again: the title alone,
    /// or the path when another note shares the title.
    func testACopiedWikilinkIsTheShortestOneThatFindsItsNoteAgain() {
        let notes = ["Plan.md", "Projects/Plan.md", "Journal/Café.md", "Deep/Nested/Plan.md", "Work/Idea.md", "Home/Idea.md"].map { path in
            NoteMeta(id: NoteID(relativePath: path), title: String(path.split(separator: "/").last!.dropLast(3)), folder: path.contains("/") ? String(path[..<path.lastIndex(of: "/")!]) : "", modified: Date(timeIntervalSince1970: 0), size: 0)
        }
        let links = notes.map { LinkRoute.wikilinkText(for: $0.id, among: notes) }
        XCTAssertEqual(links, ["[[Plan]]", "[[Projects/Plan]]", "[[Café]]", "[[Deep/Nested/Plan]]", "[[Work/Idea]]", "[[Home/Idea]]"], "two Ideas both get their folder, though [[Idea]] alone would find Home/Idea today")
        for (note, link) in zip(notes, links) {
            XCTAssertEqual(LinkRoute.wikilink(String(link.dropFirst(2).dropLast(2)), among: notes), note.id, "\(link) opens \(note.id.relativePath)")
        }
    }

    func testAWikilinkFindsItsNoteByPathThenByPathEndingThenByTitleIgnoringCaseAndPrefersTheShallowest() {
        let notes = ["Deep/Nested/Idea.md", "Idea.md", "Sub/Plan.md", "Other Note.md"].map { path in
            NoteMeta(id: NoteID(relativePath: path), title: String(path.split(separator: "/").last!.dropLast(3)), folder: path.contains("/") ? String(path[..<path.lastIndex(of: "/")!]) : "", modified: Date(timeIntervalSince1970: 0), size: 0)
        }
        XCTAssertEqual(LinkRoute.wikilink("other note#Part", among: notes), NoteID(relativePath: "Other Note.md"))
        XCTAssertEqual(LinkRoute.wikilink("Sub/Plan", among: notes), NoteID(relativePath: "Sub/Plan.md"))
        XCTAssertEqual(LinkRoute.wikilink("idea", among: notes), NoteID(relativePath: "Idea.md"))
        XCTAssertEqual(LinkRoute.wikilink("Nested/Idea", among: notes), NoteID(relativePath: "Deep/Nested/Idea.md"))
        XCTAssertNil(LinkRoute.wikilink("Missing", among: notes))
    }

    func testANewNoteFromAWikilinkTakesItsLastNameWithoutTheHeading() {
        XCTAssertEqual(LinkRoute.newNoteTitle(for: "New Idea#Part"), "New Idea")
        XCTAssertEqual(LinkRoute.newNoteTitle(for: "Folder/Fresh "), "Fresh")
        XCTAssertNil(LinkRoute.newNoteTitle(for: "#only"))
        XCTAssertNil(LinkRoute.newNoteTitle(for: "../.."))
    }
}
