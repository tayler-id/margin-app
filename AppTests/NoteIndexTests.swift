import Foundation
import XCTest
@testable import Margin

final class NoteIndexTests: XCTestCase {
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

    private let groceryNotes: [(String, String, Double)] = [
        ("Groceries.md", "milk\n", 50),
        ("Groceries list.md", "eggs\n", 40),
        ("Weekly groceries.md", "bread\n", 30),
        ("Plan.md", "# Saturday groceries run\n\nleave early\n", 20),
        ("Journal.md", "remembered the groceries today\n", 10),
        ("Unrelated.md", "nothing to see\n", 0),
    ]

    func testTiersRunExactTitleThenPrefixThenTitleThenHeadingThenAnywhere() async {
        let index = await index(groceryNotes)
        let results = await search(index, "groceries")
        XCTAssertEqual(results, ["Groceries.md", "Groceries list.md", "Weekly groceries.md", "Plan.md", "Journal.md"])
    }

    /// M16.4: a search that starts with # matches headings alone: a heading equal to the query, then
    /// one that starts with it, then one that holds every word, newest first in each. A title, the
    /// body and a # inside a code fence do not count.
    func testAHashSearchMatchesHeadingsAloneInTiersOfItsOwn() async {
        // The notes whose headings only start with or hold the word are the newest, so only the
        // tiers put the exact headings first.
        let index = await index([
            ("Exact.md", "# Intro\n\n## Pricing\n", 40),
            ("Exact too.md", "### pricing\n", 30),
            ("Tiers.md", "# Pricing tiers\n", 20),
            ("Old.md", "## Old pricing notes\n", 10),
            ("Pricing.md", "no heading here\n", 70),
            ("Body.md", "pricing in the body only\n", 80),
            ("Code.md", "```\n# pricing\n```\n", 90),
        ])
        let headings = await search(index, "#pricing")
        XCTAssertEqual(headings, ["Exact too.md", "Exact.md", "Tiers.md", "Old.md"])
        let spaced = await search(index, "# old pricing")
        XCTAssertEqual(spaced, ["Old.md"])
        let prefix = await search(index, "#pri")
        XCTAssertEqual(prefix, ["Tiers.md", "Exact too.md", "Exact.md", "Old.md"])
        let any = await search(index, "#")
        XCTAssertEqual(any, ["Old.md", "Tiers.md", "Exact too.md", "Exact.md"], "# alone lists the notes with a heading, newest first")
        let plain = await search(index, "pricing")
        XCTAssertEqual(plain, ["Pricing.md", "Old.md", "Tiers.md", "Exact too.md", "Exact.md", "Body.md", "Code.md"], "a search without # ranks as before")
    }

    func testASingleWordMatchesAsAWordPrefixNotAnywhereInAWord() async {
        let index = await index(groceryNotes)
        let prefix = await search(index, "gro")
        XCTAssertEqual(prefix, ["Groceries list.md", "Groceries.md", "Weekly groceries.md", "Plan.md", "Journal.md"])
        let middle = await search(index, "ceries")
        XCTAssertEqual(middle, [])
    }

    func testEveryWordMustMatchInAnyOrderAcrossTitleFolderAndBody() async {
        let index = await index([
            ("Breakfast.md", "oat milk and honey\n", 3),
            ("Shopping/Dairy.md", "milk only\n", 2),
            ("Oats.md", "rolled oats\n", 1),
        ])
        let both = await search(index, "milk oat")
        XCTAssertEqual(both, ["Breakfast.md"])
        let folderAndBody = await search(index, "shop milk")
        XCTAssertEqual(folderAndBody, ["Shopping/Dairy.md"])
    }

    func testAQuotedPhraseMustMatchAsWritten() async {
        let index = await index([
            ("A.md", "we drink oat milk daily\n", 2),
            ("B.md", "milk and oat\n", 1),
        ])
        let phrase = await search(index, "\"oat milk\"")
        XCTAssertEqual(phrase, ["A.md"])
        let mixed = await search(index, "daily \"oat milk\"")
        XCTAssertEqual(mixed, ["A.md"])
    }

    func testCaseAndDiacriticsAreIgnoredBothWays() async {
        let index = await index([
            ("Café.md", "a naïve plan\n", 2),
            ("Resume.md", "my résumé draft\n", 1),
        ])
        let cafe = await search(index, "cafe")
        XCTAssertEqual(cafe, ["Café.md"])
        let shouted = await search(index, "CAFÉ")
        XCTAssertEqual(shouted, ["Café.md"])
        let naive = await search(index, "naive")
        XCTAssertEqual(naive, ["Café.md"])
        let resume = await search(index, "résumé")
        XCTAssertEqual(resume, ["Resume.md"])
    }

    func testNotesHoldingEachTextAreFoundFoldedAnywhereInAWordAndByPath() async {
        let index = await index([
            ("Schema.md", "CREATE TABLE Users (id uuid);\n", 3),
            ("Orders.md", "user_id uuid REFERENCES public.users (id)\n", 2),
            ("Café.md", "the superusers café\n", 1),
            ("Plain.md", "nothing here\n", 0),
        ])
        let users = await index.notes(holding: ["USERS"])
        XCTAssertEqual(users.map(\.relativePath), ["Café.md", "Orders.md", "Schema.md"])
        let both = await index.notes(holding: ["users", "id"])
        XCTAssertEqual(both.map(\.relativePath), ["Orders.md", "Schema.md"])
        let accent = await index.notes(holding: ["CAFE"])
        XCTAssertEqual(accent.map(\.relativePath), ["Café.md"])
        let none = await index.notes(holding: ["users", "absent"])
        XCTAssertEqual(none, [])
        let every = await index.notes(holding: [])
        XCTAssertEqual(every.map(\.relativePath), ["Café.md", "Orders.md", "Plain.md", "Schema.md"])
    }

    func testTiesGoToTheMostRecentlyModified() async {
        let index = await index([("Old notes.md", "x\n", 90), ("New notes.md", "x\n", 5), ("Mid notes.md", "x\n", 30)])
        let results = await search(index, "notes")
        XCTAssertEqual(results, ["New notes.md", "Mid notes.md", "Old notes.md"])
    }

    func testAnEmptyQueryListsEveryNoteNewestFirst() async {
        let index = await index(groceryNotes)
        let all = await search(index, "   ")
        XCTAssertEqual(all, ["Unrelated.md", "Journal.md", "Plan.md", "Weekly groceries.md", "Groceries list.md", "Groceries.md"])
    }

    /// M16.F4: the index reads a heading of each kind as its text alone. An ATX heading loses its
    /// marks, a closing run of # that follows a space, and the spaces around it. The line above an
    /// underline of = or - is a heading when it is a paragraph's line. Front matter, a fence, a list
    /// item, a quote, a rule after a blank line and a table are not.
    func testHeadingsOfEachKindReadAsTheirTextAlone() {
        let text = [
            "---", "title: Not a heading", "---",
            "# Plain",
            "## Closed ##",
            "### Closed with spaces ###   ",
            "#### C#",
            "##### Escaped \\#",
            "###### #",
            "#",
            "## ##",
            "",
            "Setext one",
            "==========",
            "",
            "Setext two",
            "---",
            "",
            "  Indented setext  ",
            "  ===",
            "",
            "A paragraph's",
            "last line names it",
            "---",
            "",
            "- a list item",
            "---",
            "",
            "> a quote",
            "===",
            "",
            "---",
            "",
            "```",
            "Not this",
            "===",
            "```",
            "#NoSpace",
            "####### Seven",
            "",
            "| a | b |",
            "| --- | --- |",
            "",
            "1. numbered",
            "===",
            "",
            "Some text",
            "- then a list item",
            "",
            "***",
            "===",
            "",
            "___",
            "---",
            "",
            "2026 plan",
            "===",
            "",
            "3.14 is pi",
            "---",
            "",
            "1) numbered too",
            "===",
        ].joined(separator: "\n")
        XCTAssertEqual(IndexedNote.headings(in: text), [
            "Plain", "Closed", "Closed with spaces", "C#", "Escaped \\#",
            "Setext one", "Setext two", "Indented setext", "last line names it",
            "2026 plan", "3.14 is pi",
        ])
    }

    /// M16.F4: Swift reads \r\n as one Character, so a note with those line ends is read line by line.
    func testANoteWithCRLFLineEndsReadsItsHeadingsLineByLine() {
        XCTAssertEqual(IndexedNote.headings(in: "# One\r\n\r\nTwo\r\n===\r\n\r\n## Three ##\r\n"), ["One", "Two", "Three"])
    }

    /// M16.F4: a # search finds a Setext heading, and front matter under its closing --- is no heading.
    func testAHashSearchFindsASetextHeadingAndNotFrontMatter() async {
        let index = await index([
            ("Setext.md", "Pricing\n=======\n", 30),
            ("Closed.md", "## Pricing ##\n", 20),
            ("Front.md", "---\npricing: high\n---\nbody\n", 10),
        ])
        let found = await search(index, "#pricing")
        XCTAssertEqual(found, ["Closed.md", "Setext.md"])
    }

    func testHashesInsideCodeFencesAreNotHeadings() async {
        let index = await index([
            ("Script.md", "```sh\n# install the tools\n```\n", 1),
            ("Setup.md", "# Install guide\n", 2),
        ])
        let results = await search(index, "install")
        XCTAssertEqual(results, ["Setup.md", "Script.md"])
    }

    func testBuildReadsEveryScannedNoteFromDisk() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteIndexBuild-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Projects"), withIntermediateDirectories: true)
        try Data("# Plan\n\noat milk\n".utf8).write(to: root.appendingPathComponent("Projects/Plan.md"))
        try Data([0xEF, 0xBB, 0xBF] + Array("caf\u{E9} list\r\n".utf8)).write(to: root.appendingPathComponent("Shopping.md"))
        let metas = try await NoteStore(root: root).scan()
        let index = NoteIndex()
        await index.build(root: root, notes: metas)
        let count = await index.count
        XCTAssertEqual(count, 2)
        let milk = await search(index, "oat milk")
        XCTAssertEqual(milk, ["Projects/Plan.md"])
        let cafe = await search(index, "cafe")
        XCTAssertEqual(cafe, ["Shopping.md"])
    }

    /// A build holds only the notes it was given, so search never offers one that is gone (M10-P1-2).
    func testABuildDropsNotesTheNewScanNoLongerHas() async throws {
        let root = FileManager.default.temporaryDirectory.appendingPathComponent("NoteIndexRebuild-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("oat milk\n".utf8).write(to: root.appendingPathComponent("Plan.md"))
        try Data("lemons\n".utf8).write(to: root.appendingPathComponent("Shopping.md"))
        let index = NoteIndex()
        await index.build(root: root, notes: try await NoteStore(root: root).scan())
        try FileManager.default.removeItem(at: root.appendingPathComponent("Plan.md"))
        await index.build(root: root, notes: try await NoteStore(root: root).scan())
        let ids = await index.ids
        XCTAssertEqual(ids, [NoteID(relativePath: "Shopping.md")])
        let milk = await search(index, "oat milk")
        XCTAssertEqual(milk, [])
    }

    func testTypingAQueryKeyByKeyGivesTheSameResultsAsAFreshSearch() async {
        let typed = await index(groceryNotes + [("Café menu.md", "oat milk and \"quoted\" text\n", 5)])
        let fresh = await index(groceryNotes + [("Café menu.md", "oat milk and \"quoted\" text\n", 5)])
        for query in ["groceries list", "\"oat milk\"", "café menu", "saturday run"] {
            for end in 1...query.count {
                let prefix = String(query.prefix(end))
                let keyByKey = await typed.search(prefix)
                let once = await fresh.search(prefix)
                XCTAssertEqual(keyByKey.map(\.id.relativePath), once.map(\.id.relativePath), "after typing \(prefix)")
            }
        }
    }

    func testAnUpdateBetweenKeystrokesIsSeen() async {
        let index = await index([("A.md", "alpha\n", 2)])
        let before = await search(index, "zeb")
        XCTAssertEqual(before, [])
        let meta = NoteMeta(id: NoteID(relativePath: "B.md"), title: "B", folder: "", modified: Date(timeIntervalSince1970: 2_000_000_000), size: 6)
        await index.update(meta, text: "zebra\n")
        let after = await search(index, "zebr")
        XCTAssertEqual(after, ["B.md"])
    }

    /// Packed notes answer every query the same, and a build's folded text sits in one mapped file,
    /// so it is clean memory the system can drop and read back (M12.1).
    func testPackedNotesRankTheSameFromOneMappedFile() throws {
        let rows = [("Plan.md", "Projects", "# Saturday groceries run\n\nleave early\n"), ("Café menu.md", "", "oat milk and \"quoted\" text\n")]
        let notes = rows.map { path, folder, text in
            IndexedNote(meta: NoteMeta(id: NoteID(relativePath: path), title: (path as NSString).deletingPathExtension, folder: folder, modified: .distantPast, size: 0), text: text)
        }
        func pack(inMemory: Bool) -> [IndexedNote]? {
            var packer = IndexedNote.Packer(inMemory: inMemory)
            for note in notes { packer.append(note) }
            return packer.finish()
        }
        let mapped = try XCTUnwrap(pack(inMemory: false))
        let inMemory = try XCTUnwrap(pack(inMemory: true))
        for query in ["plan", "groc", "saturday run", "\"oat milk\"", "cafe menu", "projects", "early", "bread"] {
            let expected = notes.map { rank(query: Query(query), note: $0) }
            XCTAssertEqual(mapped.map { rank(query: Query(query), note: $0) }, expected, query)
            XCTAssertEqual(inMemory.map { rank(query: Query(query), note: $0) }, expected, query)
        }
        let bodies = mapped.map(\.body.bytes)
        let origins = Set(bodies.map { body in body.withUnsafeBytes { Int(bitPattern: $0.baseAddress) } - body.startIndex })
        XCTAssertEqual(origins.count, 1, "one buffer holds both bodies")
        XCTAssertEqual(bodies.map { body in body.withUnsafeBytes { Self.isFileBacked($0.baseAddress) } }, [true, true], "and it is a mapped file")
        XCTAssertEqual(inMemory.map { note in note.body.bytes.withUnsafeBytes { Self.isFileBacked($0.baseAddress) } }, [false, false])
    }

    /// Whether the memory at `pointer` is backed by a file, from the kernel's region info.
    private static func isFileBacked(_ pointer: UnsafeRawPointer?) -> Bool {
        guard let pointer else { return false }
        var address = mach_vm_address_t(UInt(bitPattern: pointer))
        var size: mach_vm_size_t = 0
        var info = vm_region_extended_info_data_t()
        var count = mach_msg_type_number_t(MemoryLayout<vm_region_extended_info_data_t>.size / MemoryLayout<natural_t>.size)
        var object: mach_port_t = 0
        let result = withUnsafeMutablePointer(to: &info) {
            $0.withMemoryRebound(to: Int32.self, capacity: Int(count)) {
                mach_vm_region(mach_task_self_, &address, &size, VM_REGION_EXTENDED_INFO, $0, &count, &object)
            }
        }
        return result == KERN_SUCCESS && address <= mach_vm_address_t(UInt(bitPattern: pointer)) && info.external_pager != 0
    }

    func testQueryParsing() {
        XCTAssertEqual(Query("  Oat  \"Milk Bar\" café ").terms, [.word("oat"), .phrase("milk bar"), .word("cafe")])
        XCTAssertEqual(Query("\"unclosed phrase").terms, [.phrase("unclosed phrase")])
        XCTAssertEqual(Query("").terms, [])
    }

    func testRankNamesTheTier() {
        let meta = NoteMeta(id: NoteID(relativePath: "Groceries.md"), title: "Groceries", folder: "", modified: .distantPast, size: 0)
        let note = IndexedNote(meta: meta, text: "# Weekend\n\nbuy milk\n")
        XCTAssertEqual(rank(query: Query("groceries"), note: note), .exactTitle)
        XCTAssertEqual(rank(query: Query("groc"), note: note), .titlePrefix)
        XCTAssertEqual(rank(query: Query("weekend"), note: note), .inHeading)
        XCTAssertEqual(rank(query: Query("milk"), note: note), .anywhere)
        XCTAssertNil(rank(query: Query("bread"), note: note))
    }

    func testTheIndexHoldsEachNotesPropertiesAndTags() async throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("NoteIndexProperties-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        try "---\nstatus: draft\ntags: [work]\n---\nBody #home\n".write(to: folder.appendingPathComponent("Plan.md"), atomically: true, encoding: .utf8)
        try "No front matter.\n".write(to: folder.appendingPathComponent("Plain.md"), atomically: true, encoding: .utf8)
        let metas = ["Plan.md", "Plain.md"].map { NoteMeta(id: NoteID(relativePath: $0), title: ($0 as NSString).deletingPathExtension, folder: "", modified: .distantPast, size: 0) }
        let index = NoteIndex()
        await index.build(root: folder, notes: metas)
        let plan = await index.properties(of: NoteID(relativePath: "Plan.md"))
        XCTAssertEqual(plan, NoteProperties(properties: ["status": .text("draft")], tags: ["work", "home"]))
        let plain = await index.properties(of: NoteID(relativePath: "Plain.md"))
        XCTAssertEqual(plain, NoteProperties())
        await index.update(metas[1], text: "---\nstatus: done\n---\n")
        let updated = await index.properties(of: NoteID(relativePath: "Plain.md"))
        XCTAssertEqual(updated, NoteProperties(properties: ["status": .text("done")]))
    }

    func testABaseEvaluatesOverTheIndexAndGivesTheColumnsItAsks() async throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("NoteIndexBase-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: folder.appendingPathComponent("Projects"), withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: folder) }
        let files = ["Projects/Plan.md": "---\nstatus: draft\npriority: 2\n---\n#work\n", "Groceries.md": "---\nstatus: done\n---\n#home\n", "Zeta.md": "---\nstatus: draft\n---\n#work\n"]
        for (path, text) in files { try text.write(to: folder.appendingPathComponent(path), atomically: true, encoding: .utf8) }
        let metas = files.keys.map { path in NoteMeta(id: NoteID(relativePath: path), title: ((path as NSString).lastPathComponent as NSString).deletingPathExtension, folder: (path as NSString).deletingLastPathComponent, modified: .distantPast, size: 0) }
        let index = NoteIndex()
        await index.build(root: folder, notes: metas)
        let rows = await index.evaluate(EvaluateBase(filter: .test(#"file.hasTag("work")"#), columns: ["file.name", "status", "priority", "file.folder"]), today: "2026-11-08")
        XCTAssertEqual(rows, BaseRows(rows: [
            BaseRow(id: "Projects/Plan.md", values: ["file.name": .text("Plan"), "status": .text("draft"), "priority": .number(2), "file.folder": .text("Projects")]),
            BaseRow(id: "Zeta.md", values: ["file.name": .text("Zeta"), "status": .text("draft"), "file.folder": .text("")]),
        ]))
        let none = await index.evaluate(EvaluateBase(filter: .test("now() > 1"), columns: ["file.name"]), today: "2026-11-08")
        XCTAssertEqual(none, BaseRows(unreadable: ["now() > 1"]))
    }
}
