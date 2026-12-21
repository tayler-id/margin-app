import XCTest
@testable import Margin

final class LinkRewriteTests: XCTestCase {
    private func meta(_ path: String) -> NoteMeta {
        let name = (path as NSString).lastPathComponent
        let folder = (path as NSString).deletingLastPathComponent
        return NoteMeta(id: NoteID(relativePath: path), title: (name as NSString).deletingPathExtension, folder: folder, modified: Date(timeIntervalSince1970: 0), size: 1)
    }

    /// Renames `old` to `new` among `paths` and rewrites `text`, written in `note`.
    private func rewrite(_ text: String, in note: String = "Ideas.md", from old: String, to new: String, among paths: [String]) -> LinkRewrite.Result {
        let before = paths.map(meta)
        let after = before.map { $0.id.relativePath == old ? meta(new) : $0 }
        return LinkRewrite.rewrite(text, in: NoteID(relativePath: note), from: NoteID(relativePath: old), to: NoteID(relativePath: new), before: before, after: after)
    }

    private let notes = ["Plan.md", "Ideas.md", "Planning.md", "Projects/Spec.md"]

    func testWikilinksKeepTheirHeadingAliasAndEmbedMark() {
        let result = rewrite("See [[Plan]], [[plan|the plan]], [[Plan#Goals]], [[Plan#Goals|g]] and ![[Plan]].\n", from: "Plan.md", to: "Roadmap.md", among: notes)
        XCTAssertEqual(result.text, "See [[Roadmap]], [[Roadmap|the plan]], [[Roadmap#Goals]], [[Roadmap#Goals|g]] and ![[Roadmap]].\n")
        XCTAssertEqual(result.count, 5)
    }

    func testAWikilinkWithAPathOrExtensionKeepsItsForm() {
        let paths = ["Projects/Plan.md", "Ideas.md"]
        let result = rewrite("[[Projects/Plan]] [[Plan.md]] [[projects/plan.md]]", from: "Projects/Plan.md", to: "Projects/Roadmap.md", among: paths)
        XCTAssertEqual(result.text, "[[Projects/Roadmap]] [[Roadmap.md]] [[projects/Roadmap.md]]")
        XCTAssertEqual(result.count, 3)
    }

    func testRelativeMarkdownLinksKeepTheirFolderFragmentAndEncoding() {
        let paths = ["My Plan.md", "Projects/Spec.md"]
        let result = rewrite("[a](My%20Plan.md) [b](../My%20Plan.md#goals \"Goals\") [c](<../My Plan.md>)", in: "Projects/Spec.md", from: "My Plan.md", to: "Road Map.md", among: paths)
        XCTAssertEqual(result.text, "[a](My%20Plan.md) [b](../Road%20Map.md#goals \"Goals\") [c](<../Road Map.md>)", "the first link is read from Projects/ and names no note")
        XCTAssertEqual(result.count, 2)
    }

    func testLinksToOtherNotesWebLinksAndCodeStayAsTheyAre() {
        let text = """
        [[Planning]] [[Plans]] [x](https://example.com/Plan.md) `[[Plan]]` ``[p](Plan.md)``
        ```
        [[Plan]]
        ```
        ~~~md
        [p](Plan.md)
        ~~~
        [[Plan]]
        """
        let result = rewrite(text, from: "Plan.md", to: "Roadmap.md", among: notes)
        XCTAssertEqual(result.text, text.replacingOccurrences(of: "~~~\n[[Plan]]", with: "~~~\n[[Roadmap]]"))
        XCTAssertEqual(result.count, 1)
    }

    func testABareTitleThatWouldNameAnotherNoteBecomesAPath() {
        let paths = ["Projects/Plan.md", "Ideas.md", "Roadmap.md"]
        let result = rewrite("[[Plan]]", from: "Projects/Plan.md", to: "Projects/Roadmap.md", among: paths)
        XCTAssertEqual(result.text, "[[Projects/Roadmap]]", "a bare [[Roadmap]] would open the root note")
    }

    func testAWikilinkThatNamesAShallowerNoteIsNotTheRenamedOne() {
        let paths = ["Plan.md", "Projects/Plan.md", "Ideas.md"]
        let result = rewrite("[[Plan]] [[Projects/Plan]]", from: "Projects/Plan.md", to: "Projects/Roadmap.md", among: paths)
        XCTAssertEqual(result.text, "[[Plan]] [[Projects/Roadmap]]")
        XCTAssertEqual(result.count, 1)
    }

    func testTextWithNoLinkToTheNoteComesBackUnchanged() {
        let result = rewrite("Plan the plan. [[Ideas]]", from: "Plan.md", to: "Roadmap.md", among: notes)
        XCTAssertEqual(result, LinkRewrite.Result(text: "Plan the plan. [[Ideas]]", count: 0))
    }
}
