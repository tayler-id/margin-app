import XCTest
@testable import Margin

/// A vector from word counts, so two texts sharing words sit close and every result can be worked out by hand.
final class WordEmbedder: TextEmbedder, @unchecked Sendable {
    private let lock = NSLock()
    private var seen: [String] = []
    var calls: [String] { lock.withLock { seen } }

    func vector(for text: String) throws -> [Float] {
        lock.withLock { seen.append(text) }
        var vector = [Float](repeating: 0, count: 64)
        for word in text.lowercased().split(whereSeparator: { !$0.isLetter }) {
            vector[word.unicodeScalars.reduce(0) { ($0 &* 31 &+ Int($1.value)) & 63 }] += 1
        }
        let length = sqrt(vector.reduce(0) { $0 + $1 * $1 })
        return length == 0 ? vector : vector.map { $0 / length }
    }
}

final class SemanticIndexTests: XCTestCase {
    private let plan = NoteID(relativePath: "Plan.md")
    private let team = NoteID(relativePath: "Team.md")

    private func index(_ embedder: WordEmbedder = WordEmbedder(), file: URL? = nil) -> SemanticIndex {
        SemanticIndex(embedder: embedder, file: file)
    }

    func testTheClosestPassageComesFirst_withItsOwnLine() async {
        let semantic = index()
        await semantic.add(plan, text: "# Plan\n\n## Pricing\n\nPricing tiers start at nine.\n\n## Launch\n\nWe launch in May.\n")
        await semantic.add(team, text: "Ada writes the code.\n")
        let found = await semantic.search("what are the pricing tiers")
        XCTAssertEqual(found.first, SemanticIndex.Match(note: plan, snippet: "Pricing tiers start at nine."))
    }

    func testANoteShowsOnceAtItsBestPassage() async {
        let semantic = index()
        await semantic.add(plan, text: "## One\n\nPricing tiers here.\n\n## Two\n\nPricing tiers there too, and pricing.\n")
        let found = await semantic.search("pricing tiers")
        XCTAssertEqual(found.map(\.note), [plan])
    }

    func testTheLimitHolds() async {
        let semantic = index()
        for number in 0..<5 { await semantic.add(NoteID(relativePath: "\(number).md"), text: "Pricing tiers\n") }
        let found = await semantic.search("pricing", limit: 2)
        XCTAssertEqual(found.count, 2)
    }

    /// M50.5: the header gives a section the title, headings and tags it sits under.
    func testEachSectionIsEmbeddedWithItsHeaderFirst() async {
        let embedder = WordEmbedder()
        await index(embedder).add(plan, text: "---\ntags: [money]\n---\n# Plan\n\n## Pricing\n\nTiers start at nine.\n")
        // A section with no prose, such as the front matter or a heading alone, gets no passage and is not embedded.
        XCTAssertEqual(embedder.calls, ["Plan > Pricing · #money\n\n## Pricing\n\nTiers start at nine."])
    }

    /// M50.F3: a change that takes a note out of AI while the build reads it wins over the build's older text.
    func testABuildSkipsANoteAChangeWroteMeanwhile() async {
        let semantic = index()
        await semantic.beginBuild()
        await semantic.remove(plan)
        await semantic.add(plan, text: "Pricing tiers start at nine.\n", fromBuild: true)
        let found = await semantic.search("pricing tiers")
        XCTAssertEqual(found, [])
    }

    func testAnEmptyIndexFindsNothing() async {
        let found = await index().search("pricing")
        XCTAssertEqual(found, [])
    }

    func testTheSameTextIsNotEmbeddedTwice() async {
        let embedder = WordEmbedder()
        let semantic = index(embedder)
        await semantic.add(plan, text: "Pricing tiers\n")
        let first = embedder.calls.count
        await semantic.add(plan, text: "Pricing tiers\n")
        XCTAssertEqual(embedder.calls.count, first)
    }

    func testChangedTextReplacesTheOldPassages() async {
        let semantic = index()
        await semantic.add(plan, text: "Pricing tiers\n")
        await semantic.add(plan, text: "Launch dates\n")
        let found = await semantic.search("launch dates")
        XCTAssertEqual(found, [SemanticIndex.Match(note: plan, snippet: "Launch dates")])
        let count = await semantic.count
        XCTAssertEqual(count, 1)
    }

    func testARemovedNoteStopsMatching() async {
        let semantic = index()
        await semantic.add(plan, text: "Pricing tiers\n")
        await semantic.remove(plan)
        let found = await semantic.search("pricing tiers")
        XCTAssertEqual(found, [])
    }

    func testANoteWithNoBodyAddsNothing() async {
        let semantic = index()
        await semantic.add(plan, text: "\n\n")
        let count = await semantic.count
        XCTAssertEqual(count, 0)
    }

    func testAVeryLongNoteKeepsItsFirstSixteenSections() async {
        let semantic = index()
        await semantic.add(plan, text: (1...40).map { "## Part \($0)\n\nWords \($0)\n" }.joined(separator: "\n"))
        let count = await semantic.count
        XCTAssertEqual(count, 16)
    }

    func testAnIndexSavesAndLoads_withoutEmbeddingAgain() async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("SemanticIndexTests-\(UUID().uuidString)/index.plist")
        addTeardownBlock { try? FileManager.default.removeItem(at: file.deletingLastPathComponent()) }
        let first = index(file: file)
        await first.add(plan, text: "Pricing tiers\n")
        await first.save()
        let embedder = WordEmbedder()
        let second = index(embedder, file: file)
        await second.load()
        await second.add(plan, text: "Pricing tiers\n")
        XCTAssertEqual(embedder.calls, [])
        let found = await second.search("pricing tiers")
        XCTAssertEqual(found.map(\.note), [plan])
    }

    func testABrokenFileLoadsAsEmpty() async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("SemanticIndexTests-\(UUID().uuidString).plist")
        addTeardownBlock { try? FileManager.default.removeItem(at: file) }
        try Data("not a plist".utf8).write(to: file)
        let semantic = index(file: file)
        await semantic.load()
        let count = await semantic.count
        XCTAssertEqual(count, 0)
    }

    func testClearingRemovesTheFile() async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("SemanticIndexTests-\(UUID().uuidString).plist")
        let semantic = index(file: file)
        await semantic.add(plan, text: "Pricing tiers\n")
        await semantic.save()
        await semantic.clear()
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
        let count = await semantic.count
        XCTAssertEqual(count, 0)
    }

    /// The model's assets may not be ready on the first pass, so a note that failed gets another go.
    func testANoteThatFailedIsTriedAgain() async {
        final class FailsOnce: TextEmbedder, @unchecked Sendable {
            let words = WordEmbedder()
            private let lock = NSLock()
            private var failed = false
            func vector(for text: String) throws -> [Float] {
                let first = lock.withLock { () -> Bool in
                    defer { failed = true }
                    return !failed
                }
                if first { throw URLError(.unknown) }
                return try words.vector(for: text)
            }
        }
        let semantic = SemanticIndex(embedder: FailsOnce(), file: nil)
        await semantic.add(plan, text: "Pricing\n")
        await semantic.add(plan, text: "Pricing\n")
        let count = await semantic.count
        XCTAssertEqual(count, 1)
    }

    func testAMarkedPassageIsNeitherEmbeddedNorShown() async {
        let embedder = WordEmbedder()
        let semantic = index(embedder)
        await semantic.add(plan, text: "<!-- margin:protect -->Secret words<!-- /margin:protect --> and pricing tiers\n")
        XCTAssertFalse(embedder.calls.contains { $0.contains("Secret") })
        let found = await semantic.search("pricing tiers")
        XCTAssertEqual(found.first?.snippet, "(protected) and pricing tiers")
    }

    func testAnEmbedderThatFailsLeavesTheNoteOut() async {
        struct Broken: TextEmbedder { func vector(for text: String) throws -> [Float] { throw URLError(.unknown) } }
        let semantic = SemanticIndex(embedder: Broken(), file: nil)
        await semantic.add(plan, text: "Pricing\n")
        let found = await semantic.search("pricing")
        XCTAssertEqual(found, [])
    }
}

@MainActor
final class SemanticModelTests: XCTestCase {
    private var root: URL!
    private var settings: AppSettings!
    private var model: AppModel!
    private let embedder = WordEmbedder()

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("SemanticModelTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Private"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        try write("Plan.md", "Pricing tiers start at nine.\n")
        try write("Team.md", "Ada writes code.\n")
        try write("Private/Secret.md", "Pricing tiers secret.\n")
        try write("Out.md", "---\nai: false\n---\nPricing tiers out.\n")
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        settings = AppSettings(defaults: MemorySettings())
        model = AppModel(editor: FakeEditor(), settings: settings)
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        model.semanticEmbedder = embedder
        model.semanticFile = nil
    }

    override func tearDown() async throws {
        await model.stopWatching()
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    /// The watcher can see the rules this test just wrote and restart the build, so one wait is not enough.
    private func settled(_ model: AppModel) async {
        var last: Task<Void, Never>?
        while let build = model.semanticBuild, build != last {
            last = build
            await build.value
        }
    }

    private func turnOn() async throws {
        settings.semanticSearch = true
        try await model.choose(root, remember: false)
        await settled(model)
    }

    func testOffByDefault_nothingIsEmbeddedAndAQuestionMarkIsAnOrdinarySearch() async throws {
        XCTAssertFalse(settings.semanticSearch)
        try await model.choose(root, remember: false)
        await model.search("?pricing")
        XCTAssertEqual(embedder.calls, [])
    }

    func testAQuestionMarkSearchesByMeaning_andShowsThePassage() async throws {
        try await turnOn()
        await model.search("?what are the pricing tiers")
        XCTAssertEqual(model.results.map(\.id.relativePath), ["Plan.md", "Team.md"])
        XCTAssertEqual(model.semanticSnippet(NoteID(relativePath: "Plan.md")), "Pricing tiers start at nine.")
    }

    /// M24.191: the list's empty row says what the last search found wrong, and a search by
    /// meaning has nothing wrong to say.
    func testASearchByMeaningClearsWhatAPatternSaid() async throws {
        try await turnOn()
        await model.search("/(/")
        XCTAssertEqual(model.searchProblem, .invalidPattern)
        await model.search("?what are the pricing tiers")
        XCTAssertNil(model.searchProblem)
        XCTAssertEqual(model.results.map(\.id.relativePath), ["Plan.md", "Team.md"])
    }

    func testExactSearchStaysOneKeyAway() async throws {
        try await turnOn()
        await model.search("?pricing")
        await model.search("pricing")
        XCTAssertEqual(model.results.map(\.id.relativePath).sorted(), ["Out.md", "Plan.md", "Private/Secret.md"])
        XCTAssertNil(model.semanticSnippet(NoteID(relativePath: "Plan.md")))
    }

    func testBuildingTheIndexLeavesAnOutsideEditVisible() async throws {
        let id = NoteID(relativePath: "Plan.md")
        try await model.choose(root, remember: false)
        await model.open(id)
        await model.stopWatching()
        try write("Plan.md", "Written outside.\n")
        await model.setSemanticSearch(true)
        await settled(model)
        XCTAssertTrue(embedder.calls.contains { $0.contains("Written outside") }, "the build read the note")
        let seen = try await XCTUnwrap(model.store).readOutsideEdit(id)
        XCTAssertEqual(seen?.text, "Written outside.\n")
    }

    func testNotesKeptOutOfAIAreNeverEmbedded() async throws {
        try await turnOn()
        XCTAssertFalse(embedder.calls.contains { $0.contains("secret") || $0.contains("out.") })
    }

    func testAChangedNoteUpdatesTheIndex() async throws {
        try await turnOn()
        // This test delivers the change itself, so the real watcher must not deliver it a second time.
        await model.stopWatching()
        try write("Team.md", "Launch dates in May.\n")
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Team.md").path], rescan: false))
        await model.search("?launch dates")
        XCTAssertEqual(model.results.first?.id.relativePath, "Team.md")
    }

    func testANoteThatOptsOutLaterLeavesTheIndex() async throws {
        try await turnOn()
        try write("Team.md", "---\nai: false\n---\nAda writes code.\n")
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Team.md").path], rescan: false))
        await model.search("?ada writes code")
        XCTAssertFalse(model.results.contains { $0.id.relativePath == "Team.md" })
    }

    func testTurningItOffClearsTheIndex() async throws {
        try await turnOn()
        await model.setSemanticSearch(false)
        await model.search("?pricing")
        XCTAssertNil(model.semanticSnippet(NoteID(relativePath: "Plan.md")))
    }

    /// Vectors saved last time must not outlive the rules, or a note kept out would still show its passage.
    func testAReloadedIndexDropsNotesNowKeptOutAndNotesGone() async throws {
        let file = root.appendingPathExtension("vectors.plist")
        addTeardownBlock { try? FileManager.default.removeItem(at: file) }
        model.semanticFile = file
        try await turnOn()
        await model.stopWatching()
        try write("Team.md", "---\nai: false\n---\nAda writes code.\n")
        try FileManager.default.removeItem(at: root.appendingPathComponent("Plan.md"))
        let later = AppSettings(defaults: MemorySettings())
        later.semanticSearch = true
        let next = AppModel(editor: FakeEditor(), settings: later)
        next.startDownload = { _ in }
        next.snapshotsBase = root.appendingPathExtension("snapshots")
        next.semanticEmbedder = WordEmbedder()
        next.semanticFile = file
        try await next.choose(root, remember: false)
        await settled(next)
        await next.search("?ada writes code pricing tiers")
        XCTAssertEqual(next.results.map(\.id.relativePath), [])
        XCTAssertNil(next.semanticSnippet(NoteID(relativePath: "Team.md")))
        XCTAssertNil(next.semanticSnippet(NoteID(relativePath: "Plan.md")))
        await next.stopWatching()
    }

    func testEditingTheRulesTakesANoteOutOfTheIndex() async throws {
        try await turnOn()
        await model.search("?ada writes code")
        XCTAssertEqual(model.results.first?.id.relativePath, "Team.md")
        try write(".margin/ai.json", #"{"exclude": ["Private", "Team.md"]}"#)
        for _ in 0..<100 {
            await settled(model)
            await model.search("?ada writes code")
            if !model.results.contains(where: { $0.id.relativePath == "Team.md" }) { break }
            try await Task.sleep(for: .milliseconds(50))
        }
        XCTAssertFalse(model.results.contains { $0.id.relativePath == "Team.md" })
    }

    func testTurningItOffDeletesTheVectors() async throws {
        let file = root.appendingPathExtension("vectors.plist")
        addTeardownBlock { try? FileManager.default.removeItem(at: file) }
        model.semanticFile = file
        try await turnOn()
        XCTAssertTrue(FileManager.default.fileExists(atPath: file.path))
        await model.setSemanticSearch(false)
        XCTAssertFalse(FileManager.default.fileExists(atPath: file.path))
    }

    func testTurningItOnBuildsTheIndex() async throws {
        try await model.choose(root, remember: false)
        await model.setSemanticSearch(true)
        await settled(model)
        await model.search("?pricing tiers")
        XCTAssertEqual(model.results.first?.id.relativePath, "Plan.md")
    }
}
