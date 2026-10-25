import Foundation
import XCTest
@testable import Margin

final class NoteIndexTests: XCTestCase {
    /// Builds an index from (path, text, minutes ago) rows.
    private func index(_ rows: [(String, String, Double)]) async -> NoteIndex {
        let index = NoteIndex()
        let now = Date(timeIntervalSince1970: 2_000_000_000)
        for (path, text, minutesAgo) in rows {
            let file = path as NSString
            let meta = NoteMeta(id: NoteID(relativePath: path), title: (file.lastPathComponent as NSString).deletingPathExtension, folder: file.deletingLastPathComponent, modified: now - minutesAgo * 60, size: text.utf8.count)
            await index.update(meta, text: text)
        }
        return index
    }

    private func search(_ index: NoteIndex, _ query: String) async -> [String] {
        await index.search(query).map(\.id.relativePath)
    }

    private let groceryNotes: [(String, String, Double)] = [
        ("Groceries.md", "milk\n", 50),
        ("Groceries list.md", "eggs\n", 40),
        ("Weekly groceries.md", "bread\n", 30),
        ("Plan.md", "# Saturday groceries run\n\nleave early\n", 20),
        ("Journal.md", "remembered the groceries today\n", 10),
        ("Unrelated.md", "nothing to see\n", 0),
    ]

    func testTiersRunExactTitleThenPrefixThenTitleThenHeadingThenAnywhere() async {
        let index = await index(groceryNotes)
        let results = await search(index, "groceries")
        XCTAssertEqual(results, ["Groceries.md", "Groceries list.md", "Weekly groceries.md", "Plan.md", "Journal.md"])
    }

    func testASingleWordMatchesAsAWordPrefixNotAnywhereInAWord() async {
        let index = await index(groceryNotes)
        let prefix = await search(index, "gro")
        XCTAssertEqual(prefix, ["Groceries list.md", "Groceries.md", "Weekly groceries.md", "Plan.md", "Journal.md"])
        let middle = await search(index, "ceries")
        XCTAssertEqual(middle, [])
    }

    func testEveryWordMustMatchInAnyOrderAcrossTitleFolderAndBody() async {
        let index = await index([
            ("Breakfast.md", "oat milk and honey\n", 3),
            ("Shopping/Dairy.md", "milk only\n", 2),
            ("Oats.md", "rolled oats\n", 1),
        ])
        let both = await search(index, "milk oat")
        XCTAssertEqual(both, ["Breakfast.md"])
        let folderAndBody = await search(index, "shop milk")
        XCTAssertEqual(folderAndBody, ["Shopping/Dairy.md"])
    }

    func testAQuotedPhraseMustMatchAsWritten() async {
        let index = await index([
            ("A.md", "we drink oat milk daily\n", 2),
            ("B.md", "milk and oat\n", 1),
        ])
        let phrase = await search(index, "\"oat milk\"")
        XCTAssertEqual(phrase, ["A.md"])
        let mixed = await search(index, "daily \"oat milk\"")
        XCTAssertEqual(mixed, ["A.md"])
    }

    func testCaseAndDiacriticsAreIgnoredBothWays() async {
        let index = await index([
            ("Café.md", "a naïve plan\n", 2),
            ("Resume.md", "my résumé draft\n", 1),
        ])
        let cafe = await search(index, "cafe")
        XCTAssertEqual(cafe, ["Café.md"])
        let shouted = await search(index, "CAFÉ")
        XCTAssertEqual(shouted, ["Café.md"])
        let naive = await search(index, "naive")
        XCTAssertEqual(naive, ["Café.md"])
        let resume = await search(index, "résumé")
        XCTAssertEqual(resume, ["Resume.md"])
    }

    func testTiesGoToTheMostRecentlyModified() async {
        let index = await index([("Old notes.md", "x\n", 90), ("New notes.md", "x\n", 5), ("Mid notes.md", "x\n", 30)])
        let results = await search(index, "notes")
        XCTAssertEqual(results, ["New notes.md", "Mid notes.md", "Old notes.md"])
    }

    func testAnEmptyQueryListsEveryNoteNewestFirst() async {
        let index = await index(groceryNotes)
        let all = await search(index, "   ")
        XCTAssertEqual(all, ["Unrelated.md", "Journal.md", "Plan.md", "Weekly groceries.md", "Groceries list.md", "Groceries.md"])
    }

    func testHashesInsideCodeFencesAreNotHeadings() async {
        let index = await index([
            ("Script.md", "```sh\n# install the tools\n```\n", 1),
            ("Setup.md", "# Install guide\n", 2),
        ])
        let results = await search(index, "install")
        XCTAssertEqual(results, ["Setup.md", "Script.md"])
    }

    func testQueryParsing() {
        XCTAssertEqual(Query("  Oat  \"Milk Bar\" café ").terms, [.word("oat"), .phrase("milk bar"), .word("cafe")])
        XCTAssertEqual(Query("\"unclosed phrase").terms, [.phrase("unclosed phrase")])
        XCTAssertEqual(Query("").terms, [])
    }

    func testRankNamesTheTier() {
        let meta = NoteMeta(id: NoteID(relativePath: "Groceries.md"), title: "Groceries", folder: "", modified: .distantPast, size: 0)
        let note = IndexedNote(meta: meta, text: "# Weekend\n\nbuy milk\n")
        XCTAssertEqual(rank(query: Query("groceries"), note: note), .exactTitle)
        XCTAssertEqual(rank(query: Query("groc"), note: note), .titlePrefix)
        XCTAssertEqual(rank(query: Query("weekend"), note: note), .inHeading)
        XCTAssertEqual(rank(query: Query("milk"), note: note), .anywhere)
        XCTAssertNil(rank(query: Query("bread"), note: note))
    }
}
