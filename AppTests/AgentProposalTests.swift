import XCTest
@testable import Margin

@MainActor
final class AgentProposalTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let plan = NoteID(relativePath: "Plan.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AgentProposalTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Private"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Work"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        try write("Plan.md", "Ship in May.\nShip the docs.\n")
        try write("Private/Secret.md", "Secret.\n")
        try write("Out.md", "---\nai: false\n---\nOut.\n")
        try write("Marked.md", "Open.\n<!-- margin:protect -->zebra code<!-- /margin:protect -->\n")
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: MemorySettings()))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        model.trashItem = { [root] url in
            let kept = root!.appendingPathExtension("trash").appendingPathComponent(url.lastPathComponent)
            try FileManager.default.createDirectory(at: kept.deletingLastPathComponent(), withIntermediateDirectories: true)
            try FileManager.default.moveItem(at: url, to: kept)
            return kept
        }
        try await model.choose(root, remember: false)
    }

    override func tearDown() async throws {
        await model.stopWatching()
        for folder in [root!, root.appendingPathExtension("snapshots"), root.appendingPathExtension("trash")] { try? FileManager.default.removeItem(at: folder) }
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    private func bytes(_ path: String) throws -> Data { try Data(contentsOf: root.appendingPathComponent(path)) }
    private func text(_ path: String) throws -> String { try String(contentsOf: root.appendingPathComponent(path), encoding: .utf8) }

    private func call(_ tool: String, _ arguments: [String: String], client: String = "codex") async -> AgentResult {
        await AppAgentTools(model: model).call(tool, arguments, client: client)
    }

    private func edit(_ path: String = "Plan.md", find: String = "in May", replace: String = "in June", why: String = "The date moved", client: String = "codex") async -> AgentResult {
        await call("propose_edit", ["path": path, "find": find, "replace": replace, "why": why], client: client)
    }

    private let accepted = "Proposed. The user reviews it in Margin, and nothing changes until they accept it."
    private func stale(_ count: Int) -> AgentResult { .stale("stale: find matches \(count) times, and it must match once. Read the note again.") }

    func testAnEditLeavesTheFileByteIdentical_andWaitsForTheUser() async throws {
        let before = try bytes("Plan.md")
        let result = await edit()
        XCTAssertEqual(result, .text(accepted))
        XCTAssertEqual(try bytes("Plan.md"), before)
        XCTAssertEqual(model.agentProposals.map(\.text), ["Ship in June.\nShip the docs.\n"])
        XCTAssertEqual(model.agentProposals.first?.base, "Ship in May.\nShip the docs.\n")
        XCTAssertEqual(model.agentProposals.first?.client, "codex")
        XCTAssertEqual(model.agentProposals.first?.why, "The date moved")
    }

    func testThePageHearsOfEachProposal() async {
        _ = await edit()
        let sent = editor.sent.compactMap { if case .agentProposals(let proposals) = $0 { proposals.list } else { nil } }.last
        XCTAssertEqual(sent, model.agentProposals)
    }

    func testAFindThatMatchesNothingIsStale() async {
        let result = await edit(find: "in June")
        XCTAssertEqual(result, stale(0))
        XCTAssertEqual(model.agentProposals, [])
        XCTAssertEqual(model.agentEvents.last?.outcome, .stale)
    }

    func testAFindThatMatchesTwiceIsStale() async {
        let result = await edit(find: "Ship")
        XCTAssertEqual(result, stale(2))
    }

    /// An answer that differed for text inside a marked passage would let an agent test guesses at it.
    func testAFindInsideAMarkedPassageLooksLikeNoMatch() async {
        let result = await edit("Marked.md", find: "zebra")
        XCTAssertEqual(result, stale(0))
    }

    func testAnEditCannotReachAMarkOrItsPassage() async {
        let result = await edit("Marked.md", find: "<!-- margin:protect -->")
        XCTAssertEqual(result, stale(0))
    }

    func testAKeptOutNoteRefuses() async {
        let folder = await edit("Private/Secret.md", find: "Secret")
        XCTAssertEqual(folder, .failure("No note at Private/Secret.md."))
        let optedOut = await edit("Out.md", find: "Out")
        XCTAssertEqual(optedOut, .failure("No note at Out.md."))
    }

    func testAPathOutOfTheFolderRefuses() async {
        let result = await edit("../Other.md")
        XCTAssertEqual(result, .failure("That path is outside the notes folder."))
    }

    func testAnEditNeedsEveryField() async {
        for (field, reason) in [("path", "propose_edit needs a path."), ("find", "propose_edit needs find."), ("why", "propose_edit needs why.")] {
            var arguments = ["path": "Plan.md", "find": "in May", "replace": "x", "why": "y"]
            arguments[field] = nil
            let result = await call("propose_edit", arguments)
            XCTAssertEqual(result, .failure(reason), field)
        }
    }

    func testAnEmptyReplaceDeletes() async {
        let result = await edit(replace: "")
        XCTAssertEqual(result, .text(accepted))
        XCTAssertEqual(model.agentProposals.first?.text, "Ship .\nShip the docs.\n")
    }

    func testAnotherEditFromTheSameAgentBuildsOnTheFirst() async {
        _ = await edit()
        let result = await edit(find: "the docs", replace: "the guide", why: "Renamed")
        XCTAssertEqual(result, .text(accepted))
        XCTAssertEqual(model.agentProposals.count, 1)
        XCTAssertEqual(model.agentProposals.first?.text, "Ship in June.\nShip the guide.\n")
        XCTAssertEqual(model.agentProposals.first?.base, "Ship in May.\nShip the docs.\n")
        XCTAssertEqual(model.agentProposals.first?.why, "The date moved. Renamed")
    }

    func testAnotherAgentsEditStandsAlone() async {
        _ = await edit()
        _ = await edit(find: "the docs", replace: "the guide", client: "claude-code")
        XCTAssertEqual(model.agentProposals.map(\.client), ["codex", "claude-code"])
    }

    func testANewNoteWritesNothingYet() async throws {
        let result = await call("propose_note", ["title": "Idea", "text": "A thought.\n", "why": "Keeps it", "folder": "Work"])
        XCTAssertEqual(result, .text(accepted))
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Work/Idea.md").path))
        XCTAssertEqual(model.agentProposals.first?.path, NoteID(relativePath: "Work/Idea.md"))
        XCTAssertEqual(model.agentProposals.first?.base, "")
        XCTAssertEqual(model.agentProposals.first?.digest, "")
    }

    func testANewNoteCannotLandOutsideTheFolder() async {
        for folder in ["../Away", ".margin"] {
            let result = await call("propose_note", ["title": "Idea", "text": "x", "why": "y", "folder": folder])
            XCTAssertEqual(result, .failure("That path is outside the notes folder."), folder)
        }
    }

    /// The answer must not differ for a kept-out folder, or an agent could map the rules. The user's Apply holds it.
    func testANewNoteInAKeptOutFolderAnswersLikeAnyOther_andNeverLands() async throws {
        let result = await call("propose_note", ["title": "Idea", "text": "x", "why": "y", "folder": "Private"])
        XCTAssertEqual(result, .text(accepted))
        let proposal = try XCTUnwrap(model.agentProposals.first)
        let applied = await model.applyAcross([AcrossEdit(id: proposal.path, digest: proposal.digest, text: proposal.text)])
        XCTAssertEqual(applied.applied, [])
        XCTAssertEqual(applied.held, [AcrossHeld(id: proposal.path, reason: "Private is kept out of AI by .margin/ai.json.")])
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Private/Idea.md").path))
    }

    func testANewNoteThatOptsOutOfAIRefusesWithItsReason() async {
        let result = await call("propose_note", ["title": "Idea", "text": "---\nai: false\n---\nx\n", "why": "y"])
        XCTAssertEqual(result, .failure("This note says ai: false, so it stays out of AI."))
    }

    func testANewNoteNeedsATitle() async {
        let result = await call("propose_note", ["text": "x", "why": "y"])
        XCTAssertEqual(result, .failure("propose_note needs a title."))
    }

    func testTheQueueStopsAtFifty() async {
        for number in 0..<50 { _ = await call("propose_note", ["title": "Idea \(number)", "text": "x", "why": "y"]) }
        let result = await call("propose_note", ["title": "One more", "text": "x", "why": "y"])
        XCTAssertEqual(result, .failure("Margin is holding 50 proposals for review. Ask the user to review them."))
    }

    func testAcceptingWritesThroughTheSameHashCheck() async throws {
        _ = await edit()
        let proposal = try XCTUnwrap(model.agentProposals.first)
        let result = await model.applyAcross([AcrossEdit(id: proposal.path, digest: proposal.digest, text: proposal.text)])
        XCTAssertEqual(result.applied, [plan])
        XCTAssertEqual(try text("Plan.md"), "Ship in June.\nShip the docs.\n")
    }

    func testAcceptingANoteChangedSinceHoldsItBack() async throws {
        _ = await edit()
        let proposal = try XCTUnwrap(model.agentProposals.first)
        try write("Plan.md", "Changed by hand.\n")
        let result = await model.applyAcross([AcrossEdit(id: proposal.path, digest: proposal.digest, text: proposal.text)])
        XCTAssertEqual(result.held.map(\.reason), ["Plan.md changed on disk, so Margin left it alone."])
        XCTAssertEqual(try text("Plan.md"), "Changed by hand.\n")
    }

    func testAcceptingANewNoteCreatesItAndListsIt() async throws {
        _ = await call("propose_note", ["title": "Idea", "text": "A thought.\n", "why": "y", "folder": "Work"])
        let proposal = try XCTUnwrap(model.agentProposals.first)
        let result = await model.applyAcross([AcrossEdit(id: proposal.path, digest: "", text: proposal.text)])
        XCTAssertEqual(result.applied, [NoteID(relativePath: "Work/Idea.md")])
        XCTAssertEqual(try text("Work/Idea.md"), "A thought.\n")
        XCTAssertTrue(model.notes.contains { $0.id.relativePath == "Work/Idea.md" })
    }

    func testAcceptingANewNoteNeverOverwritesOne() async throws {
        _ = await call("propose_note", ["title": "Idea", "text": "Theirs.\n", "why": "y"])
        let proposal = try XCTUnwrap(model.agentProposals.first)
        try write("Idea.md", "Mine.\n")
        let result = await model.applyAcross([AcrossEdit(id: proposal.path, digest: "", text: proposal.text)])
        XCTAssertEqual(result.held.map(\.reason), ["Idea.md already exists, so Margin left it alone."])
        XCTAssertEqual(try text("Idea.md"), "Mine.\n")
    }

    func testUndoMovesANewNoteToTheTrash() async throws {
        _ = await call("propose_note", ["title": "Idea", "text": "A thought.\n", "why": "y"])
        let proposal = try XCTUnwrap(model.agentProposals.first)
        _ = await model.applyAcross([AcrossEdit(id: proposal.path, digest: "", text: proposal.text)])
        let undone = await model.undoAcross()
        XCTAssertEqual(undone.applied, [NoteID(relativePath: "Idea.md")])
        XCTAssertFalse(FileManager.default.fileExists(atPath: root.appendingPathComponent("Idea.md").path))
        XCTAssertTrue(FileManager.default.fileExists(atPath: root.appendingPathExtension("trash").appendingPathComponent("Idea.md").path))
    }

    func testFinishingClearsTheQueueAndTellsThePage() async throws {
        _ = await edit()
        _ = await call("propose_note", ["title": "Idea", "text": "x", "why": "y"])
        let first = try XCTUnwrap(model.agentProposals.first?.id)
        await model.finishProposals([first])
        XCTAssertEqual(model.agentProposals.map(\.path.relativePath), ["Idea.md"])
        let sent = editor.sent.compactMap { if case .agentProposals(let proposals) = $0 { proposals.list } else { nil } }.last
        XCTAssertEqual(sent?.map(\.path.relativePath), ["Idea.md"])
    }

    func testAFolderSwitchDropsTheQueue() async throws {
        _ = await edit()
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        addTeardownBlock { try? FileManager.default.removeItem(at: other) }
        try await model.choose(other, remember: false)
        XCTAssertEqual(model.agentProposals, [])
        let sent = editor.sent.compactMap { if case .agentProposals(let proposals) = $0 { proposals.list } else { nil } }.last
        XCTAssertEqual(sent, [], "the page dropped its copy too")
    }

    func testAnEditAfterTheNoteChangedStartsFromTheNote() async throws {
        _ = await edit()
        try write("Plan.md", "Ship in July.\nShip the docs.\n")
        let result = await edit(find: "in July", replace: "in August")
        XCTAssertEqual(result, .text(accepted))
        XCTAssertEqual(model.agentProposals.count, 1)
        XCTAssertEqual(model.agentProposals.first?.base, "Ship in July.\nShip the docs.\n")
        XCTAssertEqual(model.agentProposals.first?.text, "Ship in August.\nShip the docs.\n")
        XCTAssertEqual(model.agentProposals.first?.why, "The date moved")
    }

    func testAMergedProposalGetsANewID_soAnOpenReviewCannotSettleIt() async throws {
        _ = await edit()
        let first = try XCTUnwrap(model.agentProposals.first).id
        _ = await edit(find: "the docs", replace: "the guide")
        let merged = try XCTUnwrap(model.agentProposals.first)
        XCTAssertNotEqual(merged.id, first)
        XCTAssertEqual(model.agentProposals.count, 1)
        await model.finishProposals([first])
        XCTAssertEqual(model.agentProposals.map(\.id), [merged.id])
    }

    func testTheQueueStopsAtItsByteLimit() async {
        model.proposalByteLimit = 60
        let first = await call("propose_note", ["title": "One", "text": String(repeating: "x", count: 50), "why": "y"])
        XCTAssertEqual(first, .text(accepted))
        let second = await call("propose_note", ["title": "Two", "text": String(repeating: "x", count: 50), "why": "y"])
        XCTAssertEqual(second, .failure("Margin is holding too much for review. Ask the user to review it."))
        XCTAssertEqual(model.agentProposals.map(\.path.relativePath), ["One.md"])
    }

    func testAMergeReplacesItsFirstInTheByteCount() async throws {
        _ = await edit()
        let held = try XCTUnwrap(model.agentProposals.first)
        model.proposalByteLimit = held.base.utf8.count + held.text.utf8.count + 10
        let result = await edit(find: "the docs", replace: "the guide")
        XCTAssertEqual(result, .text(accepted))
    }

    func testAMergeAlsoCountsAgainstTheByteLimit() async {
        _ = await edit()
        model.proposalByteLimit = 10
        let result = await edit(find: "the docs", replace: "the guide")
        XCTAssertEqual(result, .failure("Margin is holding too much for review. Ask the user to review it."))
        XCTAssertEqual(model.agentProposals.first?.text, "Ship in June.\nShip the docs.\n")
    }
}
