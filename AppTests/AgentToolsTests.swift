import XCTest
@testable import Margin

@MainActor
final class AgentToolsTests: XCTestCase {
    private var root: URL!
    private var outside: URL!
    private var editor: FakeEditor!
    private var model: AppModel!

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AgentToolsTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        outside = root.appendingPathExtension("outside")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Private"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Work"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: outside, withIntermediateDirectories: true)
        try write("Plan.md", "# Plan\n\n## Pricing\n\nPricing tiers start at nine.\n\n### Detail\n\nMore.\n")
        try write("Work/Roadmap.md", "Pricing comes first.\n")
        try write("Private/Secret.md", "Secret pricing tiers.\n")
        try write("Out.md", "---\nai: false\n---\nOut pricing tiers.\n")
        try write("Marked.md", "Open words.\n<!-- margin:protect -->zebra code 42<!-- /margin:protect -->\nMore open words.\n")
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        try write(".margin/ai.md", "Write for engineers.\n")
        try Data("outside words\n".utf8).write(to: outside.appendingPathComponent("Away.md"))
        try FileManager.default.createSymbolicLink(at: root.appendingPathComponent("Link.md"), withDestinationURL: outside.appendingPathComponent("Away.md"))
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
    }

    override func tearDown() async throws {
        await model.stopWatching()
        for folder in [root!, outside!, root.appendingPathExtension("snapshots")] { try? FileManager.default.removeItem(at: folder) }
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    private func call(_ tool: String, _ arguments: [String: String] = [:]) async -> AgentResult {
        await AppAgentTools(model: model).call(tool, arguments, client: "test")
    }

    private func json(_ result: AgentResult, file: StaticString = #filePath, line: UInt = #line) throws -> [String: Any] {
        guard case .text(let text) = result else {
            XCTFail("\(result)", file: file, line: line)
            return [:]
        }
        return try XCTUnwrap(JSONSerialization.jsonObject(with: Data(text.utf8)) as? [String: Any], file: file, line: line)
    }

    private func paths(_ result: AgentResult, _ key: String, file: StaticString = #filePath, line: UInt = #line) throws -> [String] {
        let rows = try XCTUnwrap(json(result, file: file, line: line)[key] as? [[String: Any]], file: file, line: line)
        return rows.compactMap { $0["path"] as? String }
    }

    private let outsideText = "# Plan\n\nPricing tiers, written outside.\n"

    /// What the store knows stands for what the editor holds, so a reader that updates it hides an
    /// outside edit from the watcher and from a save's conflict check.
    func testEveryAgentToolLeavesAnOutsideEditVisible() async throws {
        let id = NoteID(relativePath: "Plan.md")
        await model.open(id)
        await model.stopWatching()
        let store = try XCTUnwrap(model.store)
        try write("Plan.md", outsideText)
        let calls: [(String, [String: String])] = [
            ("read_note", ["path": "Plan.md"]), ("outline", ["path": "Plan.md"]), ("search_notes", ["query": "tiers"]), ("list_notes", [:]),
            ("propose_edit", ["path": "Plan.md", "find": "written", "replace": "kept", "why": "w"]),
        ]
        for (tool, arguments) in calls {
            _ = await call(tool, arguments)
            let seen = try await store.readOutsideEdit(id)
            XCTAssertEqual(seen?.text, outsideText, tool)
        }
    }

    func testEveryOtherBackgroundReaderLeavesAnOutsideEditVisible() async throws {
        let id = NoteID(relativePath: "Plan.md")
        try write("Plan.md", "---\ndepends: [[Roadmap]]\n---\nPricing tiers.\n")
        try write("Work/Roadmap.md", "---\ndepends: [[Plan]]\n---\nPricing comes first.\n")
        await model.apply(FolderEvents(paths: ["Plan.md", "Work/Roadmap.md"].map { root.appendingPathComponent($0).path }, rescan: false))
        await model.open(id)
        await model.stopWatching()
        let store = try XCTUnwrap(model.store)
        let wanted = "---\ndepends: [[Roadmap]]\n---\nPricing tiers, written outside.\n"
        try write("Plan.md", wanted)
        _ = await model.aiPreparation()
        var seen = try await store.readOutsideEdit(id)
        XCTAssertEqual(seen?.text, wanted, "aiPreparation")
        _ = await model.readAcross([id])
        seen = try await store.readOutsideEdit(id)
        XCTAssertEqual(seen?.text, wanted, "readAcross")
        _ = await model.askNotes("pricing tiers")
        seen = try await store.readOutsideEdit(id)
        XCTAssertEqual(seen?.text, wanted, "askNotes")
        _ = await model.needsReview()
        seen = try await store.readOutsideEdit(id)
        XCTAssertEqual(seen?.text, wanted, "needsReview")
        let refused = await model.applyAcross([AcrossEdit(id: id, digest: "old", text: "Replaced.\n")])
        XCTAssertEqual(refused.applied, [])
        seen = try await store.readOutsideEdit(id)
        XCTAssertEqual(seen?.text, wanted, "applyAcross")
    }

    func testASaveAfterAnAgentsReadStillKeepsTheOutsideEdit() async throws {
        let id = NoteID(relativePath: "Plan.md")
        await model.open(id)
        await model.stopWatching()
        let store = try XCTUnwrap(model.store)
        try write("Plan.md", outsideText)
        _ = await call("read_note", ["path": "Plan.md"])
        guard case .written(_, let copy?) = try await store.write(id, text: "Typed in Margin.\n", version: 1) else { return XCTFail("the save kept no conflict copy") }
        XCTAssertEqual(try String(contentsOf: root.appendingPathComponent(copy.relativePath), encoding: .utf8), outsideText)
    }

    func testAnAgentsReadKeepsAnOlderSaveFromLanding() async throws {
        let id = NoteID(relativePath: "Plan.md")
        await model.open(id)
        await model.stopWatching()
        let store = try XCTUnwrap(model.store)
        _ = try await store.write(id, text: "Version five.\n", version: 5)
        _ = await call("read_note", ["path": "Plan.md"])
        let late = try await store.write(id, text: "Version three.\n", version: 3)
        XCTAssertEqual(late, .stale)
    }

    func testSearchFindsNotesWithTheirTitleAndALine() async throws {
        let result = await call("search_notes", ["query": "tiers"])
        let found = try json(result)
        let rows = try XCTUnwrap(found["notes"] as? [[String: String]])
        XCTAssertEqual(rows, [["path": "Plan.md", "title": "Plan", "line": "Pricing tiers start at nine."]])
    }

    func testASearchCannotConfirmAWordInAMarkedPassage() async throws {
        let both = try paths(await call("search_notes", ["query": "open zebra"]), "notes")
        XCTAssertEqual(both, [])
        let phrase = try paths(await call("search_notes", ["query": "\"zebra code\""]), "notes")
        XCTAssertEqual(phrase, [])
        let visible = try paths(await call("search_notes", ["query": "open words"]), "notes")
        XCTAssertEqual(visible, ["Marked.md"])
    }

    func testAHitOnlyInAHeadingStillFindsItsNote() async throws {
        try write("Headed.md", "# Zebra crossing\n\nThe body says nothing of it.\n")
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Headed.md").path], rescan: false))
        let found = try paths(await call("search_notes", ["query": "zebra"]), "notes")
        XCTAssertEqual(found, ["Headed.md"])
    }

    func testAMarkedHitIsDroppedAndLaterHitsFillTheFifty() async throws {
        // Search ranks the newest first, so the marked notes lead the first batch and the second overshoots the fifty.
        for number in 0..<100 { try write("Open\(number).md", "A quokka in the open.\n") }
        for number in 0..<20 {
            try write("Marked\(number).md", "Open text.\n<!-- margin:protect -->quokka<!-- /margin:protect -->\n")
            try FileManager.default.setAttributes([.modificationDate: Date().addingTimeInterval(60)], ofItemAtPath: root.appendingPathComponent("Marked\(number).md").path)
        }
        let written = (0..<20).map { "Marked\($0).md" } + (0..<100).map { "Open\($0).md" }
        await model.apply(FolderEvents(paths: written.map { root.appendingPathComponent($0).path }, rescan: false))
        let found = try paths(await call("search_notes", ["query": "quokka"]), "notes")
        XCTAssertEqual(found.count, 50)
        XCTAssertTrue(found.allSatisfy { $0.hasPrefix("Open") }, "\(found)")
    }

    func testResultsKeepTheIndexsOrder() async throws {
        for number in 0..<30 { try write("Rank\(number).md", "A quokka.\n") }
        await model.apply(FolderEvents(paths: (0..<30).map { root.appendingPathComponent("Rank\($0).md").path }, rescan: false))
        let ranked = await model.index.search("quokka").map(\.id.relativePath)
        XCTAssertEqual(ranked.count, 30)
        let found = try paths(await call("search_notes", ["query": "quokka"]), "notes")
        XCTAssertEqual(found, ranked)
    }

    func testListKeepsItsOrderAcrossManyNotes() async throws {
        for number in 0..<30 { try write("Work/Item\(number).md", "Text.\n") }
        await model.apply(FolderEvents(paths: (0..<30).map { root.appendingPathComponent("Work/Item\($0).md").path }, rescan: false))
        let found = try paths(await call("list_notes", ["folder": "Work"]), "notes")
        XCTAssertEqual(found.count, 31)
        XCTAssertEqual(found, found.sorted())
    }

    func testAKeptOutNoteNeverAppearsInSearch() async throws {
        let result = await call("search_notes", ["query": "pricing"])
        let found = try paths(result, "notes")
        XCTAssertEqual(Set(found), ["Plan.md", "Work/Roadmap.md"])
    }

    /// Searching for a protected word must not show that a note holds it.
    func testSearchDoesNotAnswerForAProtectedWord() async throws {
        let result = await call("search_notes", ["query": "zebra"])
        let found = try paths(result, "notes")
        XCTAssertEqual(found, [])
    }

    func testATitleCountsAsAMatch() async throws {
        try write("Work/Agenda.md", "Nothing here.\n")
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Work/Agenda.md").path], rescan: false))
        let result = await call("search_notes", ["query": "agenda"])
        XCTAssertEqual(try paths(result, "notes"), ["Work/Agenda.md"])
    }

    func testSearchStopsAtFifty() async throws {
        let names = (1...60).map { "Work/Many \($0).md" }
        for name in names { try write(name, "Pricing again.\n") }
        await model.apply(FolderEvents(paths: names.map { root.appendingPathComponent($0).path }, rescan: false))
        let result = await call("search_notes", ["query": "again"])
        XCTAssertEqual(try paths(result, "notes").count, 50)
    }

    func testSearchNeedsAQuery() async {
        let result = await call("search_notes")
        XCTAssertEqual(result, .failure("search_notes needs a query."))
    }

    func testListNamesEveryNoteAgentsMaySee() async throws {
        let result = await call("list_notes")
        let found = try paths(result, "notes")
        XCTAssertEqual(found, ["Marked.md", "Plan.md", "Work/Roadmap.md"])
    }

    func testListNarrowsToAFolder() async throws {
        let result = await call("list_notes", ["folder": "Work"])
        let found = try paths(result, "notes")
        XCTAssertEqual(found, ["Work/Roadmap.md"])
    }

    func testAFolderListsWhatIsInsideItToo() async throws {
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Work/Deep"), withIntermediateDirectories: true)
        try write("Work/Deep/Note.md", "Words.\n")
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Work/Deep/Note.md").path], rescan: false))
        let result = await call("list_notes", ["folder": "Work"])
        XCTAssertEqual(try paths(result, "notes"), ["Work/Deep/Note.md", "Work/Roadmap.md"])
    }

    func testAKeptOutFolderListsNothing() async throws {
        let result = await call("list_notes", ["folder": "Private"])
        let found = try paths(result, "notes")
        XCTAssertEqual(found, [])
    }

    func testReadGivesTheNotesText() async {
        let result = await call("read_note", ["path": "Work/Roadmap.md"])
        XCTAssertEqual(result, .text("Pricing comes first.\n"))
    }

    func testReadSeesWhatTheUserJustTyped() async {
        await model.open(NoteID(relativePath: "Plan.md"))
        editor.flushReply = FlushResult(id: NoteID(relativePath: "Plan.md"), epoch: model.epoch, version: 1, text: "Typed just now\n")
        let result = await call("read_note", ["path": "Plan.md"])
        XCTAssertEqual(result, .text("Typed just now\n"))
    }

    func testAMarkedPassageComesBackAsProtected() async {
        let result = await call("read_note", ["path": "Marked.md"])
        XCTAssertEqual(result, .text("Open words.\n(protected)\nMore open words.\n"))
    }

    func testAKeptOutNoteReadsLikeAMissingOne_whichever_wayItIsKeptOut() async {
        let missing = await call("read_note", ["path": "Gone.md"])
        XCTAssertEqual(missing, .failure("No note at Gone.md."))
        let folder = await call("read_note", ["path": "Private/Secret.md"])
        XCTAssertEqual(folder, .failure("No note at Private/Secret.md."))
        let optedOut = await call("read_note", ["path": "Out.md"])
        XCTAssertEqual(optedOut, .failure("No note at Out.md."))
    }

    func testANoteOverTheMessageLimitFailsWithItsReason() async throws {
        try write("Huge.md", String(repeating: "word ", count: 1_800_000))
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Huge.md").path], rescan: false))
        let result = await call("read_note", ["path": "Huge.md"])
        XCTAssertEqual(result, .failure("Huge.md is over 8 MB, more than one answer holds."))
    }

    func testAPathOutOfTheFolderIsRefused() async {
        for path in ["../outside/Away.md", "/etc/hosts", "Work/../../Away.md", "."] {
            let result = await call("read_note", ["path": path])
            XCTAssertEqual(result, .failure("That path is outside the notes folder."), path)
        }
    }

    func testASymlinkOutOfTheFolderIsRefused() async {
        let result = await call("read_note", ["path": "Link.md"])
        XCTAssertEqual(result, .failure("That path is outside the notes folder."))
    }

    func testMargingsOwnFilesAreNotNotes() async {
        let result = await call("read_note", ["path": ".margin/ai.md"])
        XCTAssertEqual(result, .failure("No note at .margin/ai.md."))
    }

    func testAMissingNoteSaysSo() async {
        let result = await call("read_note", ["path": "Gone.md"])
        XCTAssertEqual(result, .failure("No note at Gone.md."))
    }

    func testReadNeedsAPath() async {
        let result = await call("read_note")
        XCTAssertEqual(result, .failure("read_note needs a path."))
    }

    func testOutlineListsHeadingsWithTheirLevels() async throws {
        let result = await call("outline", ["path": "Plan.md"])
        let found = try XCTUnwrap(json(result)["headings"] as? [[String: AnyHashable]])
        XCTAssertEqual(found, [["level": 1, "text": "Plan"], ["level": 2, "text": "Pricing"], ["level": 3, "text": "Detail"]])
    }

    func testOutlineKeepsToTheSameRules() async {
        let result = await call("outline", ["path": "Private/Secret.md"])
        XCTAssertEqual(result, .failure("No note at Private/Secret.md."))
    }

    func testAHeadingInsideAMarkedPassageStaysOut() async throws {
        try write("Work/Hidden.md", "# Open\n\n<!-- margin:protect -->\n# Hidden plan\n<!-- /margin:protect -->\n")
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Work/Hidden.md").path], rescan: false))
        let result = await call("outline", ["path": "Work/Hidden.md"])
        let found = try XCTUnwrap(json(result)["headings"] as? [[String: AnyHashable]])
        XCTAssertEqual(found, [["level": 1, "text": "Open"]])
    }

    /// The file may be what keeps a note out, so a broken one stops every tool.
    func testABrokenRulesFilePausesEveryTool() async throws {
        try write(".margin/ai.json", "not json")
        let paused = AgentResult.failure("AI is paused for this folder. .margin/ai.json is not valid JSON.")
        for (tool, arguments) in [("search_notes", ["query": "pricing"]), ("list_notes", [:]), ("read_note", ["path": "Plan.md"]), ("outline", ["path": "Plan.md"])] as [(String, [String: String])] {
            let result = await call(tool, arguments)
            XCTAssertEqual(result, paused, tool)
        }
    }

    /// An update waits on the index, so another can finish inside it. The first must not write back a list that lacks the second's note.
    func testTwoFolderUpdatesAtOnceKeepEachOthersNotes() async throws {
        // The watcher's own deliveries would interleave with the two this test makes.
        await model.stopWatching()
        var nested = false
        model.whileDelivering = { [self] step in
            guard step == .indexed, !nested else { return }
            nested = true
            try? write("Work/Late.md", "Late.\n")
            await model.apply(FolderEvents(paths: [root.appendingPathComponent("Work/Late.md").path], rescan: false))
        }
        try write("Work/Roadmap.md", "Changed.\n")
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Work/Roadmap.md").path], rescan: false))
        XCTAssertTrue(model.notes.contains { $0.id.relativePath == "Work/Late.md" })
    }

    /// A rescan reads the folder, then waits on the index, so an update can finish inside it. What
    /// that update added or removed stands over the rescan's older read.
    func testAnUpdateInsideARescanKeepsWhatItAddedAndRemoved() async throws {
        await model.stopWatching()
        var nested = false
        model.whileDelivering = { [self] step in
            guard step == .indexed, !nested else { return }
            nested = true
            try? write("Work/Late.md", "Late.\n")
            try? FileManager.default.removeItem(at: root.appendingPathComponent("Work/Roadmap.md"))
            await model.apply(FolderEvents(paths: ["Work/Late.md", "Work/Roadmap.md"].map { root.appendingPathComponent($0).path }, rescan: false))
        }
        try write("Work/Found.md", "Only the rescan sees this.\n")
        await model.apply(FolderEvents(paths: [], rescan: true))
        let listed = Set(model.notes.map(\.id.relativePath))
        XCTAssertEqual([listed.contains("Work/Late.md"), listed.contains("Work/Roadmap.md"), listed.contains("Work/Found.md")], [true, false, true])
    }

    func testAnUnknownToolSaysSo() async {
        let result = await call("delete_everything")
        XCTAssertEqual(result, .failure("Margin does not know that tool."))
    }

    func testEachCallLeavesAnEvent() async {
        _ = await call("read_note", ["path": "Plan.md"])
        _ = await call("read_note", ["path": "Private/Secret.md"])
        XCTAssertEqual(model.agentEvents.map(\.tool), ["read_note", "read_note"])
        XCTAssertEqual(model.agentEvents.map(\.note), ["Plan.md", "Private/Secret.md"])
        XCTAssertEqual(model.agentEvents.map(\.outcome), [.ok, .refused])
        XCTAssertEqual(model.agentEvents.first?.client, "test")
    }

    func testTheEventListStaysShort() async {
        for _ in 0..<120 { _ = await call("list_notes") }
        XCTAssertEqual(model.agentEvents.count, 100)
    }

    func testACallThroughTheProtocolReachesTheNote() async throws {
        let session = AgentSession()
        let line = Data(#"{"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"read_note","arguments":{"path":"Work/Roadmap.md"}}}"#.utf8)
        let answer = await AgentRPC.answer(line, session: session, tools: AppAgentTools(model: model))
        let reply = try XCTUnwrap(answer)
        XCTAssertTrue(String(decoding: reply, as: UTF8.self).contains("Pricing comes first."))
    }
}
