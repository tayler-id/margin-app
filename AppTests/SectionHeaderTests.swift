import XCTest
@testable import Margin

/// M50.5: what goes before each section's text when it is indexed and embedded.
final class SectionHeaderTests: XCTestCase {
    private let note = "---\ntags: [harbour, survey]\ndate: 2026-02-14\n---\n# Pier survey\n\nIntro.\n\n## Findings\n\nThe pier is long.\n\n### Decking\n\nNew boards.\n\n## Costs\n\nNine thousand. #budget\n"

    private func headers(_ text: String, title: String) -> [String] {
        let sections = AskPassages.sections(of: text)
        return SectionHeader.headers(of: sections, title: title, properties: NoteProperties.read(text))
    }

    func testEachSectionGetsTheTitleItsHeadingPathTheTagsAndTheDate() {
        XCTAssertEqual(headers(note, title: "Pier survey"), [
            "Pier survey · #harbour #survey #budget · 2026-02-14",
            "Pier survey · #harbour #survey #budget · 2026-02-14",
            "Pier survey > Findings · #harbour #survey #budget · 2026-02-14",
            "Pier survey > Findings > Decking · #harbour #survey #budget · 2026-02-14",
            "Pier survey > Costs · #harbour #survey #budget · 2026-02-14",
        ])
    }

    func testATopHeadingThatIsNotTheTitleStaysInThePath() {
        // The text before the first heading is a section too, empty here, which the store and the index leave out.
        XCTAssertEqual(headers("# Plan\n\n## Pricing\n\nTiers.\n", title: "Roadmap"), ["Roadmap", "Roadmap > Plan", "Roadmap > Plan > Pricing"])
    }

    func testANoteWithNoHeadingsTagsOrDateIsItsTitle() {
        XCTAssertEqual(headers("Just text.\n", title: "Scratch"), ["Scratch"])
    }

    func testTheTitleIsTheFileNameWithoutItsExtension() {
        XCTAssertEqual(SectionHeader.title(of: NoteID(relativePath: "Harbour/Pier survey.md")), "Pier survey")
        XCTAssertEqual(SectionHeader.title(of: NoteID(relativePath: ".hidden")), ".hidden")
    }
}
