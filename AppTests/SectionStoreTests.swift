import XCTest
@testable import Margin

/// M50.3 (D41): the section store holds each section the folder's rules let into AI and nothing
/// else, on disk as well as in its rows. Each canary word sits only in text kept out.
@MainActor
final class SectionStoreTests: XCTestCase {
    private var base: URL!
    private let storage = MemorySettings()
    private var root: URL { base.appendingPathComponent("Notes") }
    private var retrieval: URL { base.appendingPathComponent("Retrieval") }

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("SectionStoreTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func write(_ path: String, _ text: String) throws {
        let file = root.appendingPathComponent(path)
        try FileManager.default.createDirectory(at: file.deletingLastPathComponent(), withIntermediateDirectories: true)
        try Data(text.utf8).write(to: file)
    }

    private func model() async throws -> AppModel {
        AppSettings(defaults: storage).aiChoice = .onDevice
        let model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("snapshots")
        model.backupsBase = base.appendingPathComponent("backups")
        model.retrievalFolder = retrieval
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.sectionBuild?.value
        return model
    }

    private struct NoStore: Error {}

    /// Whether any file the store keeps, its write-ahead log included, holds the word.
    private func onDisk(_ word: String) throws -> Bool {
        let files = try FileManager.default.contentsOfDirectory(at: retrieval, includingPropertiesForKeys: nil)
        guard !files.isEmpty else { throw NoStore() }
        // The FTS5 index keeps each word folded to lower case and stemmed, so its first six letters are looked for too.
        let stem = String(word.lowercased().prefix(6))
        return try files.contains { file in
            let data = try Data(contentsOf: file)
            return data.range(of: Data(word.utf8)) != nil || data.range(of: Data(stem.utf8)) != nil
        }
    }

    private func notes(_ model: AppModel) async -> [String] {
        Array(Set(await model.storedSections().map(\.note))).sorted()
    }

    func testOnlyWhatTheRulesLetInGetsARow() async throws {
        try write("Pier.md", "# Pier\n\nThe north pier is 212 metres long.\n\n## Decking\n\nThe last forty metres need new boards.\n<!-- margin:protect -->Wexmoor holds the key. #Wexmoor<!-- /margin:protect -->\n")
        try write("Secret.md", "---\nai: false\n---\n# Secret\n\nEmbersley wrote the code down.\n")
        try write("Private/Bank.md", "# Bank\n\nQuillmere holds the account.\n")
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        let model = try await model()
        let stored = await model.storedSections()
        XCTAssertEqual(stored, [
            SectionStore.Section(note: "Pier.md", heading: "Pier", header: "Pier", text: "# Pier\n\nThe north pier is 212 metres long.", hash: "a538a10fe2b4d57613d631cd29e7f278a0c4389541d1e508afe29a8a1177ab11"),
            SectionStore.Section(note: "Pier.md", heading: "Decking", header: "Pier > Decking", text: "## Decking\n\nThe last forty metres need new boards.\n(protected)", hash: "24d991c67261e063156ed36b86ac3969723642a5c7bce89c73e2a37929d30085"),
        ])
        XCTAssertTrue(try onDisk("212 metres"), "the file holds no section at all, so the checks below prove nothing")
        XCTAssertEqual(try ["Wexmoor", "Embersley", "Quillmere"].filter(onDisk), [])
    }

    func testRulesThatChangePurgeWhatTheyNowKeepOut() async throws {
        try write("Pier.md", "# Pier\n\nThe north pier is 212 metres long.\n")
        try write("Private/Bank.md", "# Bank\n\nQuillmere holds the account.\n")
        let model = try await model()
        let before = await notes(model)
        XCTAssertEqual(before, ["Pier.md", "Private/Bank.md"])
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        await model.apply(FolderEvents(paths: [root.appendingPathComponent(".margin/ai.json").path], rescan: false))
        await model.sectionBuild?.value
        let after = await notes(model)
        XCTAssertEqual(after, ["Pier.md"])
        XCTAssertEqual(try onDisk("Quillmere"), false)
    }

    func testRulesThatCannotBeReadEmptyTheStore() async throws {
        try write("Pier.md", "# Pier\n\nThe north pier is 212 metres long.\n")
        let model = try await model()
        let before = await notes(model)
        XCTAssertEqual(before, ["Pier.md"])
        try write(".margin/ai.json", #"{"exclude": "Private"}"#)
        await model.apply(FolderEvents(paths: [root.appendingPathComponent(".margin/ai.json").path], rescan: false))
        await model.sectionBuild?.value
        let after = await notes(model)
        XCTAssertEqual(after, [])
        XCTAssertEqual(try onDisk("212 metres"), false)
    }

    func testANoteThatSaysAIFalseLeavesOnItsNextChange() async throws {
        try write("Pier.md", "# Pier\n\nHarrowgate measured the north pier.\n")
        let model = try await model()
        let before = await notes(model)
        XCTAssertEqual(before, ["Pier.md"])
        let asked = await model.askNotes("Who measured Harrowgate's pier?").passages.map(\.id.relativePath)
        XCTAssertEqual(asked, ["Pier.md"])
        try write("Pier.md", "---\nai: false\n---\n# Pier\n\nHarrowgate measured the north pier.\n")
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Pier.md").path], rescan: false))
        let after = await notes(model)
        XCTAssertEqual(after, [])
        let askedAfter = await model.askNotes("Who measured Harrowgate's pier?").passages
        XCTAssertEqual(askedAfter, [])
        XCTAssertEqual(try onDisk("Harrowgate"), false)
    }

    func testTurningAIOffDeletesTheStore() async throws {
        try write("Pier.md", "# Pier\n\nThe north pier is 212 metres long.\n")
        let model = try await model()
        XCTAssertEqual(try onDisk("212 metres"), true)
        AppSettings(defaults: storage).aiChoice = .off
        await model.aiChoiceChanged()
        XCTAssertEqual(try FileManager.default.contentsOfDirectory(atPath: retrieval.path), [])
        let off = await notes(model)
        XCTAssertEqual(off, [])
        AppSettings(defaults: storage).aiChoice = .claude
        await model.aiChoiceChanged()
        await model.sectionBuild?.value
        let on = await notes(model)
        XCTAssertEqual(on, ["Pier.md"])
    }

    /// A change that lands while a fill is reading the same note wins, since the fill's text is older.
    func testAFillNeverPutsBackTextOlderThanAChange() async throws {
        let store = try SectionStore(file: retrieval.appendingPathComponent("race.sqlite"))
        let rules = AIWorkspace()
        let pier = NoteID(relativePath: "Pier.md")
        await store.fill([pier, NoteID(relativePath: "Harbour.md")], rules: rules) { id in
            guard id == pier else { return "# Harbour\n\nThe harbour opens at six." }
            await store.update(pier, text: "---\nai: false\n---\n# Pier\n\nTallowmere was here.", rules: rules)
            return "# Pier\n\nTallowmere was here."
        }
        let stored = await store.sections()
        XCTAssertEqual(stored, [
            SectionStore.Section(note: "Harbour.md", heading: "Harbour", header: "Harbour", text: "# Harbour\n\nThe harbour opens at six.", hash: "7f337ec286f7d58f4eb7da48d64e73ecbcee5745cf7efc8c19ec93bcc9a912bd"),
        ])
    }

    // M50.4: BM25 over the sections, with the title and headings weighted.
    private static let ranked: [String: String] = [
        "Pier.md": "Forty metres of new boards went down.",
        "Harbour.md": "The pier, the pier wall and the pier lamps.",
        "Log.md": "## Decking\n\nBoards came on Tuesday.",
        "Diary.md": "Decking, decking and more decking talk today.",
    ]

    private func rankedStore() async throws -> SectionStore {
        let store = try SectionStore(file: retrieval.appendingPathComponent("ranked.sqlite"))
        let texts = Self.ranked
        await store.fill(texts.keys.sorted().map(NoteID.init(relativePath:)), rules: AIWorkspace()) { texts[$0.relativePath] }
        return store
    }

    func testATitleOutweighsAWordThreeTimesInABody() async throws {
        let hits = try await rankedStore().search("pier")
        XCTAssertEqual(hits.map(\.note), ["Pier.md", "Harbour.md"])
    }

    func testAHeadingOutweighsAWordThreeTimesInAParagraph() async throws {
        let hits = try await rankedStore().search("decking")
        XCTAssertEqual(hits, [
            SectionStore.Hit(note: "Log.md", heading: "Decking", text: "## Decking\n\nBoards came on Tuesday.", hash: "38f5e2915ba95aab27bdc793522f3600aa4dcd034cf43306057517d04b6ac0da"),
            SectionStore.Hit(note: "Diary.md", heading: nil, text: "Decking, decking and more decking talk today.", hash: "972567284273f015a9cb9ddaac78126439cde0eacfa00b013ec82e831a1eb665"),
        ])
    }

    func testAWordFindsItsOtherEndings() async throws {
        let hits = try await rankedStore().search("decked")
        XCTAssertEqual(hits.map(\.note), ["Log.md", "Diary.md"])
    }

    func testAQuestionsPunctuationNeverRunsAsSearchSyntax() async throws {
        let hits = try await rankedStore().search("pier\" OR * NEAR(")
        XCTAssertEqual(hits.map(\.note), ["Pier.md", "Harbour.md"])
    }

    func testAskAboutNotesRanksFromTheStore() async throws {
        for (path, text) in Self.ranked { try write(path, text) }
        let model = try await model()
        let found = await model.askNotes("What got decked?").passages
        XCTAssertEqual(found, [
            AskPassage(id: NoteID(relativePath: "Log.md"), heading: "Decking", text: "## Decking\n\nBoards came on Tuesday."),
            AskPassage(id: NoteID(relativePath: "Diary.md"), heading: nil, text: "Decking, decking and more decking talk today."),
        ])
    }

    // M50.5: the header's tags and heading path are searched too.
    /// The tag sits in the front matter's own section, so only the header puts it beside the text that answers.
    func testANotesTagLiftsTheSectionThatAnswers() async throws {
        let store = try SectionStore(file: retrieval.appendingPathComponent("tags.sqlite"))
        let texts = ["Pier.md": "---\ntags: [survey]\n---\n# Pier\n\nForty metres of new decking.\n", "Harbour.md": "Decking talk at the harbour, decking and decking.\n"]
        await store.fill(texts.keys.sorted().map(NoteID.init(relativePath:)), rules: AIWorkspace()) { texts[$0.relativePath] }
        let hits = await store.search("survey decking")
        XCTAssertEqual(hits.first, SectionStore.Hit(note: "Pier.md", heading: "Pier", text: "# Pier\n\nForty metres of new decking.", hash: "5fe51090806c6e0a3f44199cb137bc72be1890b05e41e5a71c4b06f139b2dc46"))
    }

    func testAHeadingAboveASectionFindsIt() async throws {
        let store = try SectionStore(file: retrieval.appendingPathComponent("path.sqlite"))
        let texts = ["Plan.md": "# Plan\n\n## Pricing\n\n### Tiers\n\nNine and nineteen.\n", "Other.md": "Nothing here.\n"]
        await store.fill(texts.keys.sorted().map(NoteID.init(relativePath:)), rules: AIWorkspace()) { texts[$0.relativePath] }
        let hits = await store.search("pricing nineteen")
        XCTAssertEqual(hits.first, SectionStore.Hit(note: "Plan.md", heading: "Tiers", text: "### Tiers\n\nNine and nineteen.", hash: "4b42dd889ac209f052b54d32b3657255c2c3b25c4ac40c28c0fd87e9d2f18abe"))
    }

    /// The note is not the open one, which a question reads as it is now anyway.
    func testANoteMarkedAIFalseOnDiskStaysOutBeforeItsFileEvent() async throws {
        try write("Pier.md", "# Pier\n\nHarrowgate measured the north pier.\n")
        try write("Open.md", "# Open\n\nThe note on screen.\n")
        try FileManager.default.setAttributes([.modificationDate: Date(timeIntervalSinceNow: -3600)], ofItemAtPath: root.appendingPathComponent("Pier.md").path)
        let model = try await model()
        let before = await model.askNotes("Who measured Harrowgate's pier?").passages.map(\.id.relativePath)
        XCTAssertEqual(before, ["Pier.md"])
        try write("Pier.md", "---\nai: false\n---\n# Pier\n\nHarrowgate measured the north pier.\n")
        let found = await model.askNotes("Who measured Harrowgate's pier?").passages
        XCTAssertEqual(found, [])
    }

    /// No file event reaches a test, as none may yet when a question follows typing at once.
    func testAskAboutNotesReadsTheOpenNoteAsItIsNow() async throws {
        try write("Pier.md", "# Pier\n\nThe north pier.\n")
        let model = try await model()
        await model.open(NoteID(relativePath: "Pier.md"))
        try write("Pier.md", "# Pier\n\nThe north pier has a lighthouse.\n")
        let found = await model.askNotes("Where is the lighthouse?").passages.map(\.id.relativePath)
        XCTAssertEqual(found, ["Pier.md"])
    }

    // M50.F3: a passage that becomes protected leaves no copy on disk, and updates apply in order.
    func testAPassageThatBecomesProtectedLeavesNoCopyOnDisk() async throws {
        let store = try SectionStore(file: retrieval.appendingPathComponent("protect.sqlite"))
        let pier = NoteID(relativePath: "Pier.md")
        await store.update(pier, text: "# Pier\n\nHarrowgate measured the north pier.\n", rules: AIWorkspace())
        await store.update(pier, text: "# Pier\n\n<!-- margin:protect -->Harrowgate<!-- /margin:protect --> measured the north pier.\n", rules: AIWorkspace())
        XCTAssertEqual(try onDisk("Harrowgate"), false)
    }

    func testTwoUpdatesOfOneNoteApplyInTheOrderTheyStarted() async throws {
        // The older text's PDF read is slow, so without an order it would land last.
        let store = try SectionStore(file: retrieval.appendingPathComponent("order.sqlite")) { _, text, _ in
            if text.contains("older") { try? await Task.sleep(for: .milliseconds(300)) }
            return []
        }
        let pier = NoteID(relativePath: "Pier.md")
        async let older: Void = store.update(pier, text: "# Pier\n\nThe older text.\n", rules: AIWorkspace())
        try await Task.sleep(for: .milliseconds(50))
        await store.update(pier, text: "# Pier\n\nThe newer text.\n", rules: AIWorkspace())
        await older
        let stored = await store.sections().map(\.text)
        XCTAssertEqual(stored, ["# Pier\n\nThe newer text."])
    }
}
