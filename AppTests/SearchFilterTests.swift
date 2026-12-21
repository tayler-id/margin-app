import XCTest
@testable import Margin

/// `tag:work` and `status:draft` in the search field (M28.8). A filter narrows the notes, words then
/// rank what is left, and a `word:` that names no property stays a word.
final class SearchFilterTests: XCTestCase {
    private var index: NoteIndex!

    override func setUp() async throws {
        index = NoteIndex()
        let notes: [(path: String, text: String, minutesAgo: Double)] = [
            ("Plan.md", "---\nstatus: draft\ntags: [work]\n---\nPlan the launch\n", 1),
            ("Review.md", "---\nstatus: in review\n---\nThe launch review #work/launch\n", 2),
            ("Done.md", "---\nstatus: Done\nowners: [Ann, Bo]\n---\nShipped #Work\n", 3),
            ("Home.md", "---\nstatus: draft\n---\nPaint the hall, see http://paint.example\n", 4),
            ("Café.md", "---\nstatus: brouillon\nplace: Café\n---\nNotes from the café\n", 5),
            // Every word the filters below use, in its text, and none of their values in its properties.
            ("Decoy.md", "---\nstatus: idle\nplace: home\nowners: [Cy]\n---\nNot a draft, not done, not in review. The cafe place, Bo and the owners.\n", 6),
        ]
        let now = Date(timeIntervalSince1970: 2_000_000_000)
        for note in notes {
            let meta = NoteMeta(id: NoteID(relativePath: note.path), title: (note.path as NSString).deletingPathExtension, folder: "", modified: now - note.minutesAgo * 60, size: note.text.utf8.count)
            await index.update(meta, text: note.text)
        }
    }

    private func found(_ query: String) async -> [String] {
        await index.search(query).map(\.title)
    }

    func testTagMatchesFrontMatterAndTextTags_andTheTagsUnderIt() async {
        let tagged = await found("tag:work")
        XCTAssertEqual(tagged, ["Plan", "Review", "Done"])
        let hashed = await found("tag:#work")
        XCTAssertEqual(hashed, ["Plan", "Review", "Done"], "a leading # is the same tag")
        let nested = await found("tag:work/launch")
        XCTAssertEqual(nested, ["Review"])
        let none = await found("tag:wor")
        XCTAssertEqual(none, [], "a tag matches whole, not by its start")
    }

    func testAPropertyMatchesItsValue_withCaseAndAccentsFolded() async {
        let drafts = await found("status:draft")
        XCTAssertEqual(drafts, ["Plan", "Home"])
        let done = await found("status:done")
        XCTAssertEqual(done, ["Done"])
        let place = await found("place:cafe")
        XCTAssertEqual(place, ["Café"])
    }

    func testAQuotedValueKeepsItsSpaces() async {
        let review = await found("status:\"in review\"")
        XCTAssertEqual(review, ["Review"])
    }

    func testAListPropertyMatchesAnyOfItsItems() async {
        let owned = await found("owners:bo")
        XCTAssertEqual(owned, ["Done"])
    }

    func testFiltersAndWordsNarrowTogether() async {
        let both = await found("status:draft launch")
        XCTAssertEqual(both, ["Plan"])
        let two = await found("tag:work status:done")
        XCTAssertEqual(two, ["Done"])
    }

    /// No note has an `http` property, so `http:` is text, as it always was.
    func testAWordBeforeAColonThatNamesNoPropertyStaysText() async {
        let link = await found("http://paint.example")
        XCTAssertEqual(link, ["Home"])
    }

    /// Typing goes "tag:wo" then "tag:work", and the first matched nothing, so its matches cannot narrow the second.
    func testTypingAFilterOutDoesNotReuseTheShorterOnesMatches() async {
        _ = await found("tag:wo")
        let typed = await found("tag:work")
        XCTAssertEqual(typed, ["Plan", "Review", "Done"])
        _ = await found("status:dra")
        let drafts = await found("status:draft")
        XCTAssertEqual(drafts, ["Plan", "Home"])
    }

    func testAFilterWithNoValueYetFiltersNothing() async {
        let half = await found("status:")
        XCTAssertEqual(half, ["Plan", "Review", "Done", "Home", "Café", "Decoy"])
    }
}
