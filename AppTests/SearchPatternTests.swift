import Foundation
import XCTest
@testable import Margin

/// M24.191: a search term between slashes is a pattern, matched against the text search folds.
final class SearchPatternTests: XCTestCase {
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

    private let notes: [(String, String, Double)] = [
        ("Harbour.md", "boats\n", 25),
        ("Archive.md", "letters\n", 30),
        ("Work/Journal.md", "Started 2025-11-13.\nCafé at noon\n", 20),
        ("Plan.md", "# Arrival\n\nno dates\n", 10),
        ("Other.md", "nothing\n", 0),
    ]

    func testATermBetweenSlashesIsAPatternThatMayHoldSpacesAndAnEscapedSlash() {
        XCTAssertEqual(Query("/\\d{4}-\\d\\d/ oat").terms, [.pattern("\\d{4}-\\d\\d"), .word("oat")])
        XCTAssertEqual(Query("/oat milk/").terms, [.pattern("oat milk")])
        XCTAssertEqual(Query("/a\\/b/").terms, [.pattern("a\\/b")])
        XCTAssertEqual(Query("/a\\\\/ b").terms, [.pattern("a\\\\"), .word("b")])
        XCTAssertEqual(Query("/Café \\D/").terms, [.pattern("Cafe \\D")])
        XCTAssertEqual(Query("/ar").terms, [.word("ar")])
        XCTAssertEqual(Query("/oat milk").terms, [.word("oat"), .word("milk")])
        XCTAssertEqual(Query("a/b/").terms, [.word("a"), .word("b")])
        XCTAssertEqual(Query("//").terms, [])
        XCTAssertEqual(Query("\"/x/\"").terms, [.phrase("x")])
        XCTAssertNil(Query("/a+/").problem)
        XCTAssertEqual(Query("/(/ oat").problem, .invalidPattern)
    }

    /// A pattern matches anywhere in a word, so /ar/ finds Harbour, which the word ar does not.
    /// A pattern in a title ranks it with the titles, then a heading, then the text.
    func testAPatternMatchesTitleFolderOrTextAnywhereAndRanksByWhereItMatched() async {
        let index = await index(notes)
        let pattern = await search(index, "/ar/")
        XCTAssertEqual(pattern, ["Harbour.md", "Archive.md", "Plan.md", "Work/Journal.md"])
        let word = await search(index, "ar")
        XCTAssertEqual(word, ["Archive.md", "Plan.md"])
        let folder = await search(index, "/^work$/")
        XCTAssertEqual(folder, ["Work/Journal.md"])
    }

    /// A search that starts with # matches headings alone, patterns included (M16.4), and opening
    /// a result puts the caret on the first heading that holds every term.
    func testAHashSearchAppliesAPatternToHeadingsAlone() async {
        let index = await index(notes)
        let headings = await search(index, "# /RRI/")
        XCTAssertEqual(headings, ["Plan.md"])
        let body = await search(index, "# /noon/")
        XCTAssertEqual(body, [])
    }

    @MainActor
    func testOpeningAHashSearchsResultFindsTheHeadingAPatternMatches() {
        XCTAssertEqual(AppModel.heading(in: "intro\n\n# Arrival\n", holding: Query("# /RRI/")), 9, "the caret goes to the heading's text")
        XCTAssertNil(AppModel.heading(in: "intro\n\n# Arrival\n", holding: Query("# /noon/")))
        XCTAssertNil(AppModel.heading(in: "intro\n\n# Arrival\n", holding: Query("# /(/")), "a pattern that does not compile holds nowhere")
    }

    func testAPatternIgnoresCaseAndDiacriticsAndReadsAnchorsAtEachLine() async {
        let index = await index(notes)
        let folded = await search(index, "/CAFÉ AT/")
        XCTAssertEqual(folded, ["Work/Journal.md"])
        let lineStart = await search(index, "/^cafe/")
        XCTAssertEqual(lineStart, ["Work/Journal.md"])
        let notAtStart = await search(index, "/^at/")
        XCTAssertEqual(notAtStart, [])
        let dates = await search(index, "/\\d{4}-\\d{2}-\\d{2}/")
        XCTAssertEqual(dates, ["Work/Journal.md"])
    }

    func testAPatternAndWordsMustEachMatch() async {
        let index = await index(notes)
        let both = await search(index, "/\\d{4}/ noon")
        XCTAssertEqual(both, ["Work/Journal.md"])
        let neither = await search(index, "/\\d{4}/ boats")
        XCTAssertEqual(neither, [])
    }

    /// Typing the closing slash turns the word ar into a pattern that matches more notes, so the
    /// search cannot narrow to what ar matched.
    func testClosingThePatternFindsWhatTheWordBeforeItCouldNot() async {
        let index = await index(notes)
        let typed = await search(index, "/ar")
        XCTAssertEqual(typed, ["Archive.md", "Plan.md"])
        let closed = await search(index, "/ar/")
        XCTAssertEqual(closed, ["Harbour.md", "Archive.md", "Plan.md", "Work/Journal.md"])
    }

    func testAPatternThatDoesNotCompileMatchesNothingAndSaysSo() async {
        let index = await index(notes)
        let invalid = await index.searchReporting("/(/ boats")
        XCTAssertEqual(invalid, SearchAnswer(notes: [], problem: .invalidPattern))
        let valid = await index.searchReporting("/oat/")
        XCTAssertEqual(valid.notes.map(\.id.relativePath), ["Harbour.md"])
        XCTAssertNil(valid.problem)
    }

    /// (a+)+b backtracks through every split of the a's, which takes about a minute for thirty.
    func testAPatternThatRunsPastTheTimeLimitStopsAndSaysSo() async {
        let index = await index([("Slow.md", String(repeating: "a", count: 30) + "\n", 1), ("Fast.md", "ab\n", 0)])
        await index.setPatternTimeLimit(.milliseconds(300))
        let start = ContinuousClock.now
        let answer = await index.searchReporting("/(a+)+b/")
        XCTAssertEqual(answer, SearchAnswer(notes: [], problem: .patternTooSlow))
        XCTAssertLessThan(ContinuousClock.now - start, .seconds(5))
        let quick = await index.searchReporting("/b/")
        XCTAssertEqual(quick.notes.map(\.id.relativePath), ["Fast.md"])
        XCTAssertNil(quick.problem)
    }

    func testTheProblemsHaveWordsForTheList() {
        XCTAssertEqual(SearchProblem.invalidPattern.words, "Invalid pattern")
        XCTAssertEqual(SearchProblem.patternTooSlow.words, "Pattern took too long")
    }

    func testTheSnippetMarksAPatternsMatchesOnTheTextAsWritten() {
        let dates = Snippet.make(body: "# Title\n\nStarted 2025-11-13 and 2026-01-02.\n", query: "/\\d{4}-\\d\\d/")
        XCTAssertEqual(dates?.text, "Started 2025-11-13 and 2026-01-02.")
        XCTAssertEqual(dates?.highlights, [NSRange(location: 8, length: 7), NSRange(location: 23, length: 7)])
        let folded = Snippet.make(body: "Le Café 2025 ouvert\n", query: "/CAFE \\d/")
        XCTAssertEqual(folded?.highlights, [NSRange(location: 3, length: 6)])
        let mixed = Snippet.make(body: "first line\nLe Café 2025 ouvert\n", query: "/\\d+/ le")
        XCTAssertEqual(mixed?.text, "Le Café 2025 ouvert")
        XCTAssertEqual(mixed?.highlights, [NSRange(location: 0, length: 2), NSRange(location: 8, length: 4)])
        let invalid = Snippet.make(body: "first line\nsecond\n", query: "/(/")
        XCTAssertEqual(invalid, Snippet(text: "first line", highlights: []))
        let literal = Snippet.make(body: "a ^x b\n", query: "/^x/")
        XCTAssertEqual(literal, Snippet(text: "a ^x b", highlights: []), "the pattern's own text is not a term")
        let empty = Snippet.make(body: "abc\n", query: "/(?<=b)x*/")
        XCTAssertEqual(empty?.highlights, [], "a match of no length marks nothing")
    }
}
