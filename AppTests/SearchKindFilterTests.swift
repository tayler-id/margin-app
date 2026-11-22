import Foundation
import XCTest
@testable import Margin

/// M24.211: `kind:` filters the search field by what a note holds, from the set Bear's search
/// help names: images, files, attachments, tasks, todo, done, code and links.
final class SearchKindFilterTests: XCTestCase {
    /// M36.F4: Affected Docs… reads only the notes the index marks as naming a repository.
    func testASnippetOrARepoLinkMarksTheNoteAsNamingARepository() {
        XCTAssertEqual(NoteKinds(text: "See [the model](repo:api/src/user.ts#L2).\n"), [.repository])
        XCTAssertEqual(NoteKinds(text: "```ts origin=api/a.ts#L1-L2 sha=0123456789ab\nx\n```\n"), [.code, .repository])
        XCTAssertEqual(NoteKinds(text: "```ts\nconst origin=1\n```\nThe [paper](paper.pdf).\n"), [.code, .files])
    }

    func testEachKindReadsFromTheTextOutsideFencedCode() {
        XCTAssertEqual(NoteKinds(text: "plain words\n"), [])
        XCTAssertEqual(NoteKinds(text: "![a cat](cat.png)\n"), [.images])
        XCTAssertEqual(NoteKinds(text: "![[Photo 1.JPEG]]\n"), [.images])
        XCTAssertEqual(NoteKinds(text: "<img src=\"x.webp\">\n"), [.images])
        XCTAssertEqual(NoteKinds(text: "[the paper](attachments/paper.pdf)\n"), [.files])
        XCTAssertEqual(NoteKinds(text: "![[slides.key]]\n"), [.files])
        XCTAssertEqual(NoteKinds(text: "[site](https://example.com/page.html)\n"), [])
        XCTAssertEqual(NoteKinds(text: "- [ ] buy milk\n- [x] call\n"), [.tasks, .openTasks])
        XCTAssertEqual(NoteKinds(text: "1. [X] filed\n"), [.tasks])
        XCTAssertEqual(NoteKinds(text: "  * [x] star\n"), [.tasks])
        XCTAssertEqual(NoteKinds(text: "+ [ ] plus\n"), [.tasks, .openTasks])
        XCTAssertEqual(NoteKinds(text: "2) [ ] paren\n"), [.tasks, .openTasks])
        XCTAssertEqual(NoteKinds(text: "-[ ] no space\n"), [])
        XCTAssertEqual(NoteKinds(text: "- [y] not a box\n"), [])
        XCTAssertEqual(NoteKinds(text: "- [ ]no space after\n"), [])
        XCTAssertEqual(NoteKinds(text: "```swift\nlet x = 1\n```\n"), [.code])
        XCTAssertEqual(NoteKinds(text: "run `make check` now\n"), [.code])
        XCTAssertEqual(NoteKinds(text: "a lone ` backtick\n"), [])
        XCTAssertEqual(NoteKinds(text: "see [[Plan]] and [notes](Other.md)\n"), [.links])
        XCTAssertEqual(NoteKinds(text: "[up](../Plan.md#light)\n"), [.links])
        XCTAssertEqual(NoteKinds(text: "~~~\n![x](x.png)\n- [ ] not a task\n[[Not a link]]\n~~~\n"), [.code], "a fence holds code and nothing else")
        XCTAssertEqual(NoteKinds(text: "```\nopen fence\n"), [.code])
        XCTAssertEqual(NoteKinds(text: "```\n~~~\n![x](x.png)\n```\n"), [.code], "tildes do not close a fence of backticks")
        XCTAssertEqual(NoteKinds(text: "    ```\n![x](x.png)\n"), [.code, .images], "four spaces in, a run of backticks is indented code and opens no fence")
        XCTAssertEqual(NoteKinds(text: "`` a ``\n![x](x.png)\n"), [.code, .images], "two backticks are inline code, not a fence")
        XCTAssertEqual(NoteKinds(text: "[[Plan.md#Light]] [[Plan|the plan]]\n"), [.links])
        XCTAssertEqual(NoteKinds(text: "[[Plan|see v1.2]]\n"), [.links], "an alias is not the target")
        XCTAssertEqual(NoteKinds(text: "[x](<my paper.pdf>)\n"), [.files])
        XCTAssertEqual(NoteKinds(text: "[mail](mailto:a@b.co) [top](#intro)\n"), [])
        XCTAssertEqual(NoteKinds(text: "![x](https://example.com/a.png)\n"), [.images])
        XCTAssertEqual(NoteKinds(text: "[photo](cat.png)\n"), [.files], "an image linked and not shown is a file")
        XCTAssertEqual(NoteKinds(text: "[x](a.markdown)\n"), [.links])
    }

    func testKindWordsReadSingularOrPluralAndAnythingElseStaysAsBefore() {
        XCTAssertEqual(Query("kind:images").filters, [.kind(.images)])
        XCTAssertEqual(Query("KIND:Image").filters, [.kind(.images)])
        XCTAssertEqual(Query("kind:file kind:attachments").filters, [.kind(.files), .kind(.attachments)])
        XCTAssertEqual(Query("kind:task kind:todo kind:done").filters, [.kind(.tasks), .kind(.todo), .kind(.done)])
        XCTAssertEqual(Query("kind:code kind:links kind:wikilinks").filters, [.kind(.code), .kind(.links), .kind(.links)])
        XCTAssertEqual(Query("kind:recipe").terms, [.word("kind"), .word("recipe")])
        XCTAssertEqual(Query("kind:recipe", keys: ["kind"]).filters, [.property(key: "kind", value: "recipe")])
    }

    private func index(_ rows: [(String, String)]) async -> NoteIndex {
        let index = NoteIndex()
        for (n, (path, text)) in rows.enumerated() {
            let meta = NoteMeta(id: NoteID(relativePath: path), title: (path as NSString).deletingPathExtension, folder: "", modified: Date(timeIntervalSince1970: Double(1_000 + n)), size: text.utf8.count)
            await index.update(meta, text: text)
        }
        return index
    }

    private func search(_ index: NoteIndex, _ query: String) async -> [String] {
        await index.search(query).map(\.id.relativePath)
    }

    func testKindFiltersFindTheNotesThatHoldEachKindAndMixWithWords() async {
        let index = await index([
            ("Photo.md", "trip ![x](x.png)\n"),
            ("Paper.md", "trip [p](p.pdf)\n"),
            ("Open.md", "- [ ] pack\n- [x] book\n"),
            ("Done.md", "- [x] pack\n"),
            ("Code.md", "`ls`\n"),
            ("Linked.md", "trip [[Photo]]\n"),
            ("Plain.md", "trip\n"),
        ])
        let images = await search(index, "kind:images")
        XCTAssertEqual(images, ["Photo.md"])
        let files = await search(index, "kind:files")
        XCTAssertEqual(files, ["Paper.md"])
        let attachments = await search(index, "kind:attachments")
        XCTAssertEqual(attachments, ["Paper.md", "Photo.md"])
        let tasks = await search(index, "kind:tasks")
        XCTAssertEqual(tasks, ["Done.md", "Open.md"])
        let todo = await search(index, "kind:todo")
        XCTAssertEqual(todo, ["Open.md"])
        let done = await search(index, "kind:done")
        XCTAssertEqual(done, ["Done.md"])
        let code = await search(index, "kind:code")
        XCTAssertEqual(code, ["Code.md"])
        let links = await search(index, "kind:links trip")
        XCTAssertEqual(links, ["Linked.md"])
        let both = await search(index, "kind:attachments trip")
        XCTAssertEqual(both, ["Paper.md", "Photo.md"])
    }

    /// A built index packs each note's kinds with its text, so a build answers as updates do.
    func testABuiltIndexKeepsEachNotesKinds() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("SearchKindFilterTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: root) }
        try Data("- [ ] one\n".utf8).write(to: root.appendingPathComponent("Open.md"))
        try Data("plain\n".utf8).write(to: root.appendingPathComponent("Plain.md"))
        let index = NoteIndex()
        await index.build(root: root, notes: try await NoteStore(root: root).scan())
        let todo = await search(index, "kind:todo")
        XCTAssertEqual(todo, ["Open.md"])
    }
}
