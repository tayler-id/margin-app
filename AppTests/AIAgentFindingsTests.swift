import Foundation
import XCTest
@testable import Margin

// M24.397: what earlier reviews found in AI and agents.

final class AIRequestSizeTests: XCTestCase {
    /// M25-P3-2: the Send bar's estimate counted the note alone and left out what native adds.
    func testEveryBuiltInRequestFitsInThePromptBytesThePageCounts() throws {
        // Each command the palette offers is one request(for:) knows, and so is Fill Property with AI's (M41.12),
        // and Write Tests for Block (M35.4).
        XCTAssertEqual(AICommand.commands.count, 27)
        // The page counts a run's detail itself, so a one-byte detail stands for it here.
        let sizes = try AICommand.commands.map { id in
            let request = try XCTUnwrap(AICommand.request(for: AIRun(run: 1, command: id, scope: .selection, text: "", detail: "x", property: "x")), id)
            let detail = request.task.contains("x") && AICommand.request(for: AIRun(run: 1, command: id, scope: .selection, text: "", detail: nil)) == nil ? 1 : 0
            return request.instructions.utf8.count + request.task.utf8.count - detail
        }
        XCTAssertEqual(sizes.max(), AICommand.promptBytes)
    }
}

final class DependsTomlTests: XCTestCase {
    /// M26-P2-4: a note with TOML front matter and depends = ["[[Spec]]"] never needed review.
    func testTomlFrontMatterNamesItsNotesToo() {
        XCTAssertEqual(AIDepends.targets(in: "+++\ntitle = \"x\"\ndepends = [\"[[Spec]]\", \"[[Plans/Road map#Dates]]\"]\n+++\nBody\n"), ["Spec", "Plans/Road map"])
        XCTAssertEqual(AIDepends.targets(in: "+++\ndepends = \"[[Spec]]\"\n+++\n"), ["Spec"])
        XCTAssertEqual(AIDepends.targets(in: "+++\nother = \"[[Spec]]\"\n+++\n"), [])
        XCTAssertEqual(AIDepends.targets(in: "+++\ndepends = [\"[[Spec]]\"]\n"), [], "an unclosed fence names nothing")
    }
}

/// An embedder that holds its first call until released, and counts how many calls ran at once.
final class GateEmbedder: TextEmbedder, @unchecked Sendable {
    private let lock = NSLock()
    private let gate = DispatchSemaphore(value: 0)
    private var inFlight = 0
    private var first = true
    private(set) var most = 0
    private(set) var startedFirst = false

    func vector(for text: String) throws -> [Float] {
        let holds = lock.withLock {
            inFlight += 1
            most = max(most, inFlight)
            defer { first = false }
            if first { startedFirst = true }
            return first
        }
        if holds { gate.wait() }
        lock.withLock { inFlight -= 1 }
        return [Float](repeating: 0.1, count: 64)
    }

    func release() { gate.signal() }
}

@MainActor
final class AIAgentModelTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var settings: AppSettings!
    private var model: AppModel!
    private let a = NoteID(relativePath: "A.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AIAgentModelTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        for folder in ["Private", "Work", ".margin"] { try FileManager.default.createDirectory(at: root.appendingPathComponent(folder), withIntermediateDirectories: true) }
        try write("A.md", "A old\n")
        try write("Private/Secret.md", "Secret pricing tiers.\n")
        try write("Work/Roadmap.md", "Pricing comes first.\n")
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        editor = FakeEditor()
        settings = AppSettings(defaults: MemorySettings())
        model = AppModel(editor: editor, settings: settings)
        model.startDownload = { _ in }
        try await model.choose(root, remember: false)
    }

    override func tearDown() async throws {
        await model.stopWatching()
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("other"))
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    private let you = AuthorshipSource(kind: .you, provider: nil, model: nil, at: "2026-11-01T09:00:00.000Z")
    private let machine = AuthorshipSource(kind: .ai, provider: "onDevice", model: "SystemLanguageModel", at: "2026-11-06T12:00:00.000Z")

    private func edit(_ text: String, spans: [AuthorshipSpan]) async throws -> AcrossEdit {
        let read = await model.readAcross([a])
        let note = try XCTUnwrap(read.notes.first)
        return AcrossEdit(id: a, digest: try XCTUnwrap(note.digest), text: text, authorship: spans)
    }

    /// M26-P2-1: undo of a change across notes left the spans the change added.
    func testUndoPutsTheNotesRecordBackAsItWas() async throws {
        let before = AuthorshipSpan(from: 2, to: 5, quote: "old", source: you)
        try await model.store?.setAuthorship([before], of: a)
        _ = await model.applyAcross([try await edit("Intro line\nA old\n", spans: [AuthorshipSpan(from: 0, to: 10, quote: "Intro line", source: machine)])])
        _ = await model.undoAcross()
        let record = await model.store?.authorship(of: a)
        XCTAssertEqual(record, [before])
    }

    /// M26-P2-1: a note that had no record has none after undo.
    func testUndoOfANoteWithNoRecordLeavesNone() async throws {
        _ = await model.applyAcross([try await edit("Intro line\nA old\n", spans: [AuthorshipSpan(from: 0, to: 10, quote: "Intro line", source: machine)])])
        _ = await model.undoAcross()
        let record = await model.store?.authorship(of: a)
        XCTAssertNil(record)
    }

    /// M26-P2-2: spans already in the record kept offsets measured against the old text.
    func testSpansAlreadyInTheRecordMoveWithTheirText() async throws {
        try await model.store?.setAuthorship([AuthorshipSpan(from: 2, to: 5, quote: "old", source: you)], of: a)
        // The added line holds the same word, nearer the old place than where the change moved it.
        let added = AuthorshipSpan(from: 0, to: 3, quote: "old", source: machine)
        _ = await model.applyAcross([try await edit("old\nA old\n", spans: [added])])
        let record = await model.store?.authorship(of: a)
        XCTAssertEqual(record, [AuthorshipSpan(from: 6, to: 9, quote: "old", source: you), added])
    }

    /// M26-P3-3: a folder opened again while its index still built started a second index on the same file.
    func testASecondBuildWaitsForTheOneBeforeIt() async throws {
        // The gate holds an embedding until release(). A folder delivery that needed the held index
        // kept the second choose waiting on it, so the test hung under load. No watcher runs here.
        await model.stopWatching()
        model.makeWatcher = { _ in nil }
        let embedder = GateEmbedder()
        model.semanticEmbedder = embedder
        model.semanticFile = root.appendingPathExtension("semantic.plist")
        await model.setSemanticSearch(true)
        for _ in 0..<50 where !embedder.startedFirst { try await Task.sleep(for: .milliseconds(20)) }
        XCTAssertTrue(embedder.startedFirst)
        try await model.choose(root, remember: false)
        try await Task.sleep(for: .milliseconds(400))
        embedder.release()
        await model.setSemanticSearch(false)
        try await Task.sleep(for: .milliseconds(200))
        XCTAssertEqual(embedder.most, 1, "no two builds embedded at once")
        try? FileManager.default.removeItem(at: root.appendingPathExtension("semantic.plist"))
    }

    /// M29-P3-2: a note swapped for a link to a kept-out note, between two scans, read the kept-out text.
    func testANoteSwappedForALinkToAKeptOutNoteIsRefused() async throws {
        await model.stopWatching()
        let swapped = root.appendingPathComponent("Work/Roadmap.md")
        try FileManager.default.removeItem(at: swapped)
        try FileManager.default.createSymbolicLink(at: swapped, withDestinationURL: root.appendingPathComponent("Private/Secret.md"))
        let result = await AppAgentTools(model: model).call("read_note", ["path": "Work/Roadmap.md"], client: "test")
        guard case .failure(let reason) = result else { return XCTFail("the kept-out text was read: \(result)") }
        // An agent hears of a refused note as of a missing one, so it cannot map the rules (M29-P1.1).
        XCTAssertEqual(reason, "No note at Work/Roadmap.md.")
        let rules = AIWorkspace.read(root: root)
        XCTAssertEqual(rules.refusal(note: NoteID(relativePath: "Work/Roadmap.md"), text: ""), "Work/Roadmap.md is a link to another file, so it stays out of AI.")
        XCTAssertNil(rules.refusal(note: NoteID(relativePath: "A.md"), text: ""))
    }

    /// M29-P3-6: a tool call that ended after the folder changed queued its proposal into the new folder.
    func testAProposalFromACallTheFolderChangedUnderIsDropped() async throws {
        let other = root.appendingPathExtension("other")
        try FileManager.default.createDirectory(at: other, withIntermediateDirectories: true)
        try Data("other\n".utf8).write(to: other.appendingPathComponent("O.md"))
        editor.whileFlushing = { [model] in try? await model?.choose(other, remember: false) }
        let result = await AppAgentTools(model: model).call("propose_note", ["title": "New", "text": "new\n", "why": "test"], client: "test")
        XCTAssertEqual(result, .failure("The notes folder changed or Agents turned off while this ran, so Margin dropped the proposal."))
        XCTAssertEqual(model.agentProposals, [])
    }

    /// M29-P3-6: a tool call that ended after Agents turned off still queued its proposal.
    func testAProposalFromACallAgentsTurnedOffUnderIsDropped() async throws {
        editor.whileFlushing = { [model] in model?.setAgents(false) }
        let result = await AppAgentTools(model: model).call("propose_note", ["title": "New", "text": "new\n", "why": "test"], client: "test")
        XCTAssertEqual(result, .failure("The notes folder changed or Agents turned off while this ran, so Margin dropped the proposal."))
        XCTAssertEqual(model.agentProposals, [])
    }
}
