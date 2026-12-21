import XCTest
@testable import Margin

/// M24.20: the text Replace in Notes finds and writes, and the lines its preview shows.
final class TextReplaceTests: XCTestCase {
    private func found(_ find: String, _ text: String) -> [String] {
        TextReplace.matches(of: find, in: text).map { String(text[$0]) }
    }

    func testFindMatchesTheTextAnywhereIgnoringCaseAndDiacriticsLeftToRightWithoutOverlaps() {
        XCTAssertEqual(found("cafe", "Café cafe CAFE"), ["Café", "cafe", "CAFE"])
        XCTAssertEqual(found("é", "e é E"), ["e", "é", "E"])
        XCTAssertEqual(found("aa", "aaaa"), ["aa", "aa"])
        XCTAssertEqual(found("ana", "banana"), ["ana"])
        XCTAssertEqual(found("oat", "Boat oatmeal"), ["oat", "oat"])
        XCTAssertEqual(found(" two", "one two"), [" two"])
        XCTAssertEqual(found("", "anything"), [])
        XCTAssertEqual(found("s", "Straße"), ["S", "ß"], "ß folds to ss, and both halves are one match")
        XCTAssertEqual(TextReplace.replaced("Straße", find: "s", with: "z").text, "ztraze")
    }

    func testTheReplacementIsWrittenAsTypedInEachPlaceAndCounted() {
        let both = TextReplace.replaced("Buy oat milk and OAT bran.\n", find: "oat", with: "rice")
        XCTAssertEqual(both.text, "Buy rice milk and rice bran.\n")
        XCTAssertEqual(both.count, 2)
        let none = TextReplace.replaced("nothing\n", find: "oat", with: "rice")
        XCTAssertEqual(none.text, "nothing\n")
        XCTAssertEqual(none.count, 0)
        XCTAssertEqual(TextReplace.replaced("aa", find: "a", with: "aa").text, "aaaa")
        XCTAssertEqual(TextReplace.replaced("Café\r\nnext", find: "cafe", with: "bar").text, "bar\r\nnext")
    }

    func testEachChangedLineShowsOnceWithWhatWasFoundAndWhatReplacesIt() {
        let lines = TextReplace.lines(of: "Buy oat milk and OAT bran.\nNothing else\noat\n", find: "oat", with: "rice")
        XCTAssertEqual(lines, [
            [.kept("Buy "), .removed("oat"), .added("rice"), .kept(" milk and "), .removed("OAT"), .added("rice"), .kept(" bran.")],
            [.removed("oat"), .added("rice")],
        ])
    }

    func testALongLineIsCutFortyCharactersAroundItsChanges() {
        let x = String(repeating: "x", count: 60), y = String(repeating: "y", count: 60)
        let lines = TextReplace.lines(of: x + "oat" + y + "\n", find: "oat", with: "rice")
        XCTAssertEqual(lines, [[.kept("…" + String(repeating: "x", count: 40)), .removed("oat"), .added("rice"), .kept(String(repeating: "y", count: 40) + "…")]])
        let short = TextReplace.lines(of: "ab oat cd", find: "oat", with: "rice")
        XCTAssertEqual(short, [[.kept("ab "), .removed("oat"), .added("rice"), .kept(" cd")]])
        let forty = String(repeating: "x", count: 40)
        XCTAssertEqual(TextReplace.lines(of: forty + "oat" + forty, find: "oat", with: "rice"), [[.kept(forty), .removed("oat"), .added("rice"), .kept(forty)]])
    }

    func testAnEmptyReplacementShowsTheTextFoundAlone() {
        XCTAssertEqual(TextReplace.lines(of: "a oat b", find: "oat", with: ""), [[.kept("a "), .removed("oat"), .kept(" b")]])
    }
}
