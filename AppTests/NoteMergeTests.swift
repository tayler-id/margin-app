import XCTest
@testable import Margin

/// M24.181: the text a merge writes and the paths it rewrites, as literal text.
final class NoteMergeTests: XCTestCase {
    private func meta(_ path: String) -> NoteMeta {
        let name = (path as NSString).lastPathComponent
        let folder = (path as NSString).deletingLastPathComponent
        return NoteMeta(id: NoteID(relativePath: path), title: (name as NSString).deletingPathExtension, folder: folder, modified: Date(timeIntervalSince1970: 0), size: 1)
    }

    func testTheMergedTextFollowsTheTargetAfterOneBlankLine() {
        XCTAssertEqual(NoteMerge.joined("# Plan\n\nSteps.\n\n\n", "# Harbour\n\nForty.\n"), "# Plan\n\nSteps.\n\n# Harbour\n\nForty.\n")
        XCTAssertEqual(NoteMerge.joined("# Plan", "# Harbour"), "# Plan\n\n# Harbour\n")
        XCTAssertEqual(NoteMerge.joined("\n", "# Harbour\n"), "# Harbour\n")
    }

    func testARelativePathClimbsOnlyOutOfTheFoldersTheTwoDoNotShare() {
        XCTAssertEqual(
            ["", "Work", "Work/Archive", "Notes", "Notes/Old"].map { NoteMerge.relative(from: $0, to: "Notes/Plan.md") },
            ["Notes/Plan.md", "../Notes/Plan.md", "../../Notes/Plan.md", "Plan.md", "../Plan.md"])
    }

    func testTheMergedTextsRelativeLinksAndImagesAreWrittenFromTheTargetsFolder() {
        XCTAssertEqual(
            NoteMerge.rebase("![m](attachments/map.png) [p](../Plan.md#a) [w](https://x.org/a) [h](#top) [s](Sub%20dir/a%20b.md) [g](<Sub dir/a b.md>) [t](./x.md \"Title\") [q](x.md?v=1) [k](dir/a:b.md) `[c](x.md)`\n", from: "Notes", to: "Work/Archive"),
            "![m](../../Notes/attachments/map.png) [p](../../Plan.md#a) [w](https://x.org/a) [h](#top) [s](../../Notes/Sub%20dir/a%20b.md) [g](<../../Notes/Sub dir/a b.md>) [t](../../Notes/x.md \"Title\") [q](../../Notes/x.md?v=1) [k](../../Notes/dir/a:b.md) `[c](x.md)`\n")
    }

    func testALinkThatClimbsOutOfTheNotesFolderOrStartsAtTheDisksRootStays() {
        XCTAssertEqual(
            NoteMerge.rebase("[o](../../out.md) [r](/etc/hosts) [m](mailto:a@b.org)\n", from: "Notes", to: "Work"),
            "[o](../../out.md) [r](/etc/hosts) [m](mailto:a@b.org)\n")
    }

    func testTheSameFolderChangesNothing() {
        XCTAssertEqual(NoteMerge.rebase("![m](attachments/map.png) [t](./x.md) [u](../Notes/y.md)\n", from: "Notes", to: "Notes"), "![m](attachments/map.png) [t](./x.md) [u](../Notes/y.md)\n")
    }

    func testALinkToANoteMergedIntoAnotherFolderGetsThePathFromItsOwnNote() {
        let before = ["Notes/Harbour.md", "Plan.md", "Work/Draft.md", "Work/Sub Folder/Plan.md"].map(meta)
        let after = ["Plan.md", "Work/Draft.md", "Work/Sub Folder/Plan.md"].map(meta)
        let into = NoteID(relativePath: "Work/Sub Folder/Plan.md")
        XCTAssertEqual(
            LinkRewrite.rewrite("[a](../Notes/Harbour.md#sizes) [b](<../Notes/Harbour.md>) [[Harbour#Sizes|S]] ![[Harbour]] [[Notes/Harbour]]\n", in: NoteID(relativePath: "Work/Draft.md"), from: NoteID(relativePath: "Notes/Harbour.md"), to: into, before: before, after: after),
            LinkRewrite.Result(text: "[a](Sub%20Folder/Plan.md#sizes) [b](<Sub Folder/Plan.md>) [[Work/Sub Folder/Plan#Sizes|S]] ![[Work/Sub Folder/Plan]] [[Work/Sub Folder/Plan]]\n", count: 5))
    }

    func testAWikilinkThatNamedTheMergedNotesFolderNamesTheTargetAsItsOwnLinksWould() {
        let before = ["Notes/Harbour.md", "Plan.md"].map(meta)
        let after = ["Plan.md"].map(meta)
        XCTAssertEqual(
            LinkRewrite.rewrite("[[Notes/Harbour#Light]] [[Harbour]]\n", in: NoteID(relativePath: "Plan.md"), from: NoteID(relativePath: "Notes/Harbour.md"), to: NoteID(relativePath: "Plan.md"), before: before, after: after),
            LinkRewrite.Result(text: "[[Plan#Light]] [[Plan]]\n", count: 2))
    }

    func testARenameInItsOwnFolderStillKeepsTheLinksFolder() {
        let before = ["Notes/Harbour.md", "Work/Draft.md"].map(meta)
        let after = ["Notes/Port.md", "Work/Draft.md"].map(meta)
        XCTAssertEqual(
            LinkRewrite.rewrite("[a](../Notes/Harbour.md#sizes) [[Notes/Harbour]]\n", in: NoteID(relativePath: "Work/Draft.md"), from: NoteID(relativePath: "Notes/Harbour.md"), to: NoteID(relativePath: "Notes/Port.md"), before: before, after: after),
            LinkRewrite.Result(text: "[a](../Notes/Port.md#sizes) [[Notes/Port]]\n", count: 2))
    }
}
