import XCTest
@testable import Margin

/// M24.33: the header and footer words, and where a note's properties change them.
@MainActor
final class PageMarksTests: XCTestCase {
    private let marks = PageMarks(header: "${title} - ${author}", footer: "No. ${pageNo} / ${pageCount}", values: ["title": "Plan", "author": "Ana", "today": "2026-11-14", "project": "Pier"])

    func testEachPlaceholderFillsInAndAKeyWithNoValueIsNothing() {
        XCTAssertEqual(marks.words(marks.header, page: 2, pages: 3), "Plan - Ana")
        XCTAssertEqual(marks.words(marks.footer, page: 2, pages: 3), "No. 2 / 3")
        XCTAssertEqual(marks.words("${pageNo} of ${totalPages}, ${today}, ${project}", page: 1, pages: 7), "1 of 7, 2026-11-14, Pier")
        XCTAssertEqual(marks.words("[${nope}]", page: 1, pages: 1), "[]")
    }

    func testOnlyTheDollarAndBracesFormFillsIn() {
        XCTAssertEqual(marks.words("$title {title} ${ title } $${title}", page: 1, pages: 1), "$title {title} ${ title } $Plan")
    }

    func testANotesPropertiesAreValuesAndItsHeaderTakesTheSettingsPlace() {
        let note = "---\ntitle: Harbour plan\nauthor: Ana\nheader: \"${title}\"\ncount: 12\nshare: 0.5\ndraft: true\ndue: 2026-12-01\npeople: [Ana, Bo]\n---\n# Plan\n"
        let made = PageMarks.of(note: note, title: "Plan", header: "From settings", footer: "${pageNo}", today: "2026-11-14")
        XCTAssertEqual(made, PageMarks(header: "${title}", footer: "${pageNo}", values: [
            "title": "Harbour plan", "author": "Ana", "today": "2026-11-14", "count": "12", "share": "0.5", "draft": "true", "due": "2026-12-01", "people": "Ana, Bo",
        ]))
    }

    func testAnEmptyQuotedFooterLeavesItOffAndAnEmptyBareOneKeepsTheSetting() {
        XCTAssertEqual(PageMarks.of(note: "---\nfooter: \"\"\n---\nText\n", title: "Plan", header: "H", footer: "${pageNo}", today: "2026-11-14"), PageMarks(header: "H", footer: "", values: ["title": "Plan", "author": "", "today": "2026-11-14"]))
        XCTAssertEqual(PageMarks.of(note: "---\nfooter:\n---\nText\n", title: "Plan", header: "H", footer: "${pageNo}", today: "2026-11-14").footer, "${pageNo}")
    }

    func testANoteWithoutFrontMatterTakesItsTitleAndTheSettings() {
        XCTAssertEqual(PageMarks.of(note: "# Plan\n", title: "Plan", header: "", footer: "${pageNo}", today: "2026-11-14"), PageMarks(header: "", footer: "${pageNo}", values: ["title": "Plan", "author": "", "today": "2026-11-14"]))
    }

    /// M24.331: a note's cover property takes the setting's place, and the cover holds its title, author and date.
    func testACoverPropertyTakesTheSettingsPlace() {
        let on = PageMarks.of(note: "---\ntitle: Harbour plan\nauthor: Ana\ndate: 2026-12-01\ncover: true\n---\n# Plan\n", title: "Plan", header: "", footer: "", today: "2026-11-14", cover: false)
        XCTAssertEqual(on.cover, Cover(title: "Harbour plan", author: "Ana", date: "2026-12-01"))
        XCTAssertNil(on.values["cover"])
        XCTAssertNil(PageMarks.of(note: "---\ncover: false\n---\n# Plan\n", title: "Plan", header: "", footer: "", today: "2026-11-14", cover: true).cover)
    }

    func testWithoutACoverPropertyTheSettingDecidesAndTheDayStandsInForADate() {
        XCTAssertEqual(PageMarks.of(note: "# Plan\n", title: "Plan", header: "", footer: "", today: "2026-11-14", cover: true).cover, Cover(title: "Plan", author: "", date: "2026-11-14"))
        XCTAssertNil(PageMarks.of(note: "# Plan\n", title: "Plan", header: "", footer: "", today: "2026-11-14", cover: false).cover)
        XCTAssertEqual(PageMarks.of(note: "---\ncover: yes please\n---\n", title: "Plan", header: "", footer: "", today: "2026-11-14", cover: true).cover?.title, "Plan", "only true or false is a cover property")
    }

    func testASectionsCoverHoldsItsHeading() {
        XCTAssertEqual(PageMarks.of(note: "---\ntitle: Harbour plan\ncover: true\n---\n## Light\n", title: "Light", header: "", footer: "", today: "2026-11-14", section: true).cover?.title, "Light")
    }

    /// M24.332: a note's template property is kept apart from the values a header reads.
    func testATemplatePropertyIsTheNotesTemplateAndNotAValue() {
        let made = PageMarks.of(note: "---\ntemplate: Letter\n---\n# Plan\n", title: "Plan", header: "", footer: "", today: "2026-11-14")
        XCTAssertEqual(made.template, "Letter")
        XCTAssertNil(made.values["template"])
        XCTAssertNil(PageMarks.of(note: "# Plan\n", title: "Plan", header: "", footer: "", today: "2026-11-14").template)
    }

    func testASectionIsTitledByItsHeadingOverTheNotesTitleProperty() {
        let made = PageMarks.of(note: "---\ntitle: Harbour plan\n---\n## Light\n", title: "Light", header: "${title}", footer: "", today: "2026-11-14", section: true)
        XCTAssertEqual(made.values["title"], "Light")
    }
}
