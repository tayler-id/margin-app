import XCTest
@testable import Margin

/// M36.5: Affected Docs… finds each snippet whose source changed or went, and each repo: link whose
/// file went (D51).
@MainActor
final class AffectedDocsTests: XCTestCase {
    private var base: URL!
    private var notes: URL { base.appendingPathComponent("Notes") }
    private var api: URL { base.appendingPathComponent("api") }

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("AffectedDocsTests-\(UUID().uuidString)")
        for folder in [notes, api.appendingPathComponent("src")] {
            try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        }
        try Data("a\nb\nc\nd\n".utf8).write(to: api.appendingPathComponent("src/user.ts"))
        try Data("x\ny\n".utf8).write(to: api.appendingPathComponent("src/team.ts"))
        let same = RepositoryRead.sha("b\nc")
        let notesText: [(String, String)] = [
            ("Same.md", "# Same\n\n```ts origin=api/src/user.ts#L2-L3 sha=\(same)\nb\nc\n```\n"),
            ("Changed.md", "# Changed\n\n```ts origin=api/src/team.ts#L1-L2 sha=\(same)\nb\nc\n```\n"),
            ("Short.md", "# Short\n\n```ts origin=api/src/user.ts#L4-L9 sha=\(same)\nd\n```\n"),
            ("Gone.md", "# Gone\n\n```ts origin=api/src/gone.ts#L1-L2 sha=\(same)\nb\nc\n```\n"),
            ("Links.md", "See [team](repo:api/src/team.ts#L1) and [old](repo:api/src/old.ts).\n"),
            ("Plain.md", "Nothing from a repository.\n"),
            ("Other.md", "# Other\n\n```ts origin=web/src/x.ts#L1-L1 sha=\(same)\nb\n```\n"),
        ]
        for (name, text) in notesText { try Data(text.utf8).write(to: notes.appendingPathComponent(name)) }
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    func testASnippetsOriginAndHashAreFoundWithTheirLine() {
        XCTAssertEqual(SnippetScan.snippets(in: "# T\n\n~~~ts origin=api/a.ts#L1-L2 sha=0123456789ab\nx\n~~~\n```py\nprint(1)\n```\n"), [FoundSnippet(origin: "api/a.ts#L1-L2", sha: "0123456789ab", line: 3)])
        XCTAssertEqual(SnippetScan.links(in: "One [a](repo:api/a.ts)\n\nTwo [b](repo:api/b%20c.md#L2) [c](https://x.org)\n```md\n[d](repo:api/in-code.ts)\n```\n"), [FoundLink(target: "api/a.ts", line: 1), FoundLink(target: "api/b%20c.md#L2", line: 3)])
        // M36.F4: a link written as inline code is text about a link, not one.
        XCTAssertEqual(SnippetScan.links(in: "Write `[x](repo:api/x.ts)` or ``[y](repo:api/y.ts)``, then [z](repo:api/z.ts).\n"), [FoundLink(target: "api/z.ts", line: 1)])
    }

    /// Lines move after the list was read, so Enter finds the line by its text, the copy nearest the line it had.
    func testEnterFindsTheLineAgainByItsTextNearestItsOldLine() {
        let note = "# T\n```ts origin=a/b.ts#L1 sha=0123456789ab\nx\n```\n\n```ts origin=a/b.ts#L1 sha=0123456789ab\nx\n```\n"
        XCTAssertEqual(SnippetScan.offset(of: "```ts origin=a/b.ts#L1 sha=0123456789ab", near: 7, in: note), 51)
        XCTAssertEqual(SnippetScan.offset(of: "```ts origin=a/b.ts#L1 sha=0123456789ab", near: 1, in: note), 4)
        XCTAssertNil(SnippetScan.offset(of: "```ts origin=a/gone.ts#L1 sha=0123456789ab", near: 2, in: note))
    }

    func testAffectedDocsListsWhatChangedOrWentAndLeavesTheRestOut() async throws {
        let model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("snapshots")
        model.backupsBase = base.appendingPathComponent("backups")
        model.retrievalFolder = base.appendingPathComponent("Retrieval")
        try await model.choose(notes, remember: false)
        await model.stopWatching()
        XCTAssertNil(model.addRepository(api))
        let affected = await model.affectedDocs()
        XCTAssertEqual(affected.rows.map { "\($0.note):\($0.line) \($0.kind.rawValue) \($0.origin)" }, [
            "Changed.md:3 changed api/src/team.ts#L1-L2",
            "Gone.md:3 gone api/src/gone.ts#L1-L2",
            "Links.md:1 link api/src/old.ts",
            "Other.md:3 repository web/src/x.ts#L1-L1",
            "Short.md:3 lines api/src/user.ts#L4-L9",
        ])
        XCTAssertEqual(affected.rows.first.map { "\($0.title) \($0.source)" }, "Changed ```ts origin=api/src/team.ts#L1-L2 sha=6c516cfc306e")
    }
}
