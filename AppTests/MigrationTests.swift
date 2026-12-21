import XCTest
@testable import Margin

/// M24.11: a folder or a zip from another app, planned from the list of its paths.
final class MigrationTests: XCTestCase {
    private typealias Move = Migration.Move
    private let id = "0123456789abcdef0123456789abcdef"
    private let other = "fedcba9876543210fedcba9876543210"

    func testTheTreeIsKeptWithOneWrappingFolderDroppedAndHiddenFilesLeftBehind() {
        let plan = Migration.plan(["Vault/.obsidian/app.json", "Vault/.DS_Store", "Vault/Plan.md", "Vault/Journal/Day.markdown", "Vault/Journal/img/a.png", "Vault/.trash/Old.md", "__MACOSX/Vault/._Plan.md", "Vault/node_modules/x/readme.md"])
        XCTAssertEqual(plan.moves, [
            Move(from: "Vault/Journal/Day.markdown", to: "Journal/Day.markdown", isNote: true),
            Move(from: "Vault/Journal/img/a.png", to: "Journal/img/a.png", isNote: false),
            Move(from: "Vault/Plan.md", to: "Plan.md", isNote: true),
        ])
        XCTAssertEqual(plan.left, ["Vault/.DS_Store", "Vault/.obsidian/app.json", "Vault/.trash/Old.md", "Vault/node_modules/x/readme.md", "__MACOSX/Vault/._Plan.md"])
        XCTAssertEqual(plan.renamed, 0)
    }

    func testAFolderIsDroppedOnlyWhenItWrapsEverything() {
        XCTAssertEqual(Migration.plan(["Plan.md", "Sub/A.md"]).moves.map(\.to), ["Plan.md", "Sub/A.md"])
        XCTAssertEqual(Migration.plan(["A/x.md", "B/y.md"]).moves.map(\.to), ["A/x.md", "B/y.md"])
        XCTAssertEqual(Migration.plan(["Vault/Plan.md"]).moves.map(\.to), ["Plan.md"])
        XCTAssertEqual(Migration.plan(["Plan.md"]).moves.map(\.to), ["Plan.md"])
        // Only one level is dropped.
        XCTAssertEqual(Migration.plan(["Out/In/a.md", "Out/In/b.md"]).moves.map(\.to), ["In/a.md", "In/b.md"])
        XCTAssertEqual(Migration.plan([]), Migration())
    }

    func testAPathThatWouldLeaveTheFolderIsLeftBehind() {
        let plan = Migration.plan(["../evil.md", "a/../../evil.md", "/abs.md", "ok.md", "a//b.md", "./c.md", "a/..", "sub/fine.md"])
        XCTAssertEqual(plan.moves.map(\.to), ["ok.md", "sub/fine.md"])
        XCTAssertEqual(plan.left, ["../evil.md", "./c.md", "/abs.md", "a/..", "a/../../evil.md", "a//b.md"])
    }

    func testANameThatEndsInAnExportsIdLosesItUnlessTwoNamesWouldBeOne() {
        let plan = Migration.plan(["Export/Trip \(id).md", "Export/Trip \(id)/Day one \(other).md", "Export/Trip \(id)/map.png", "Export/Tasks-\(other).csv", "Export/Glued\(id).md"])
        XCTAssertEqual(plan.moves, [
            Move(from: "Export/Glued\(id).md", to: "Glued.md", isNote: true),
            Move(from: "Export/Tasks-\(other).csv", to: "Tasks.csv", isNote: false),
            Move(from: "Export/Trip \(id).md", to: "Trip.md", isNote: true),
            Move(from: "Export/Trip \(id)/Day one \(other).md", to: "Trip/Day one.md", isNote: true),
            Move(from: "Export/Trip \(id)/map.png", to: "Trip/map.png", isNote: false),
        ])
        // The four files whose own names changed. The map's folder changed and its name did not.
        XCTAssertEqual(plan.renamed, 4)
        // A name that needs no change keeps it, and the ones that would take it keep their ids.
        let same = Migration.plan(["A \(id).md", "A \(other).md", "A.md"])
        XCTAssertEqual(same.moves.map(\.to), ["A \(id).md", "A \(other).md", "A.md"])
        XCTAssertEqual(same.renamed, 0)
        let two = Migration.plan(["B \(id).md", "B \(other).md"])
        XCTAssertEqual(two.moves.map(\.to), ["B \(other).md", "B.md"])
        XCTAssertEqual(two.renamed, 1)
        // 32 such characters are an id only at a name's end, after something, and in small letters.
        XCTAssertEqual(Migration.plan(["\(id).md", "\(id) notes.md", "Caps 0123456789ABCDEF0123456789ABCDEF.md", "Short 0123456789abcdef.md"]).renamed, 0)
    }

    func testLinksToFilesThatMovedArePointedAtWhereTheyWentOutsideCode() throws {
        let plan = Migration.plan(["Export/Trip \(id).md", "Export/Trip \(id)/Day one \(other).md", "Export/Trip \(id)/map.png"])
        let top = try XCTUnwrap(plan.moves.first { $0.to == "Trip.md" })
        let text = """
        [Day one](Trip%20\(id)/Day%20one%20\(other).md#morning) and ![map](Trip%20\(id)/map.png) and [angled](<Trip \(id)/map.png>)
        `[code](Trip%20\(id)/map.png)`
        [web](https://example.com/a.md) [gone](Trip%20\(id)/gone.png) [anchor](#top) [mail](mailto:a@example.com) [rooted](/etc/hosts)
        [other case](trip%20\(id)/MAP.png) [angled, with a space](<Trip \(id)/Day one \(other).md>)
        """
        let settled = plan.settled(text, of: top)
        XCTAssertEqual(settled.text, """
        [Day one](Trip/Day%20one.md#morning) and ![map](Trip/map.png) and [angled](<Trip/map.png>)
        `[code](Trip%20\(id)/map.png)`
        [web](https://example.com/a.md) [gone](Trip%20\(id)/gone.png) [anchor](#top) [mail](mailto:a@example.com) [rooted](/etc/hosts)
        [other case](Trip/map.png) [angled, with a space](<Trip/Day one.md>)
        """)
        XCTAssertEqual(settled.links, 5)
        XCTAssertEqual(settled.missing, ["Trip%20\(id)/gone.png"])
        let sub = try XCTUnwrap(plan.moves.first { $0.to == "Trip/Day one.md" })
        let up = plan.settled("[up](../Trip%20\(id).md) and ![m](map.png) and [out](../../elsewhere.md)", of: sub)
        XCTAssertEqual(up.text, "[up](../Trip.md) and ![m](map.png) and [out](../../elsewhere.md)")
        XCTAssertEqual(up.links, 1)
        XCTAssertEqual(up.missing, ["../../elsewhere.md"])
        // A link that climbs past the top names nothing that came, though a file of that name is at the top.
        let deep = Migration.plan(["a/b/n \(id).md", "x \(other).md"])
        let note = try XCTUnwrap(deep.moves.first { $0.isNote && $0.to.hasPrefix("a/") })
        let out = deep.settled("[x](../../../x%20\(other).md) and [in](../../x%20\(other).md)", of: note)
        XCTAssertEqual(out.text, "[x](../../../x%20\(other).md) and [in](../../x.md)")
        XCTAssertEqual(out.missing, ["../../../x%20\(other).md"])
    }

    func testATreeWhoseNamesStayHasItsTextLeftAsItIs() throws {
        let plan = Migration.plan(["Vault/Plan.md", "Vault/img/a b.png"])
        let note = try XCTUnwrap(plan.moves.first { $0.isNote })
        let text = "![a](img/a%20b.png) [[Other]] ![[a b.png]] [none](img/none.png)"
        let settled = plan.settled(text, of: note)
        XCTAssertEqual(settled.text, text)
        XCTAssertEqual(settled.links, 0)
        XCTAssertEqual(settled.missing, ["img/none.png"])
    }

    func testATextBundleBecomesANoteBesideAFolderOfItsAssets() throws {
        let plan = Migration.plan(["Notes/Idea.textbundle/text.markdown", "Notes/Idea.textbundle/info.json", "Notes/Idea.textbundle/assets/sketch one.png", "Notes/Idea.textbundle/assets/deep/b.png", "Notes/Plain.md"])
        XCTAssertEqual(plan.moves, [
            Move(from: "Notes/Idea.textbundle/text.markdown", to: "Idea.md", isNote: true),
            Move(from: "Notes/Idea.textbundle/assets/deep/b.png", to: "Idea/deep/b.png", isNote: false),
            Move(from: "Notes/Idea.textbundle/assets/sketch one.png", to: "Idea/sketch one.png", isNote: false),
            Move(from: "Notes/Plain.md", to: "Plain.md", isNote: true),
        ])
        XCTAssertEqual(plan.left, ["Notes/Idea.textbundle/info.json"])
        let note = try XCTUnwrap(plan.moves.first { $0.to == "Idea.md" })
        let settled = plan.settled("![](assets/sketch%20one.png) and ![](assets/deep/b.png)", of: note)
        XCTAssertEqual(settled.text, "![](Idea/sketch%20one.png) and ![](Idea/deep/b.png)")
        XCTAssertEqual(settled.links, 2)
        // A bundle chosen by itself, or the one bundle in a pack, lands the same way.
        XCTAssertEqual(Migration.plan(["Idea.TextBundle/text.txt", "Idea.TextBundle/assets/a.png", "Idea.TextBundle/info.json"]).moves.map(\.to), ["Idea.md", "Idea/a.png"])
    }

    func testTheReportCountsWhatCameWhatChangedWhatIsMissingAndWhatWasLeft() {
        let missing = [(note: "Trip.md", link: "Trip/gone.png"), (note: "Trip/Day one.md", link: "../../elsewhere.md")]
        XCTAssertEqual(Migration.report(name: "Export", notes: 2, others: 1, renamed: 3, links: 4, missing: missing, left: [".DS_Store", ".obsidian/app.json"]), """
        # Imported from Export

        - 2 notes and 1 other file came in.
        - 3 names lost the id an export had added.
        - 4 links were pointed at where the files went.
        - 2 links point at a file that did not come:
          - `Trip.md`: `Trip/gone.png`
          - `Trip/Day one.md`: `../../elsewhere.md`
        - 2 files were left behind: `.DS_Store`, `.obsidian/app.json`

        """)
        XCTAssertEqual(Migration.report(name: "Vault", notes: 1, others: 0, renamed: 1, links: 1, missing: [(note: "a.md", link: "b.png")], left: ["x"]), """
        # Imported from Vault

        - 1 note and 0 other files came in.
        - 1 name lost the id an export had added.
        - 1 link was pointed at where the file went.
        - 1 link points at a file that did not come:
          - `a.md`: `b.png`
        - 1 file was left behind: `x`

        """)
        XCTAssertEqual(Migration.report(name: "Plain", notes: 3, others: 2, renamed: 0, links: 0, missing: [], left: []), "# Imported from Plain\n\n- 3 notes and 2 other files came in.\n")
    }

    func testALongListOfMissingLinksOrFilesLeftIsCutWithACount() {
        let missing = (1...23).map { (note: "n\($0).md", link: "l\($0).png") }
        let left = (1...12).map { "f\($0)" }
        let lines = Migration.report(name: "Big", notes: 23, others: 0, renamed: 0, links: 0, missing: missing, left: left).components(separatedBy: "\n")
        XCTAssertEqual(lines.count, 3 + 1 + 20 + 1 + 1 + 1)
        guard lines.count == 27 else { return }
        XCTAssertEqual(lines[23], "  - `n20.md`: `l20.png`")
        XCTAssertEqual(lines[24], "  - and 3 more")
        XCTAssertEqual(lines[25], "- 12 files were left behind: `f1`, `f2`, `f3`, `f4`, `f5`, `f6`, `f7`, `f8`, `f9`, `f10` and 2 more")
    }
}
