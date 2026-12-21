import XCTest
@testable import Margin

final class AskPassagesTests: XCTestCase {
    func testAQuestionKeepsItsMeaningfulWordsOnce() {
        XCTAssertEqual(AskPassages.terms(of: "What did we decide about pricing, and about Pricing tiers?"), ["decide", "pricing", "tiers"])
    }

    func testShortWordsAndCommonWordsDrop() {
        XCTAssertEqual(AskPassages.terms(of: "Is it on the list?"), ["list"])
        XCTAssertEqual(AskPassages.terms(of: "what is it"), [])
    }

    func testTheSectionWithTheMostHitsWins() throws {
        let note = "# Plan\n\nIntro words\n\n## Pricing\n\nPricing tiers start at 9.\n\n## Team\n\nAda does pricing once.\n"
        let found = try XCTUnwrap(AskPassages.best(in: note, terms: ["pricing", "tiers"], maxWords: 100))
        XCTAssertEqual(found.heading, "Pricing")
        XCTAssertEqual(found.text, "## Pricing\n\nPricing tiers start at 9.")
    }

    func testANoteWithNoHeadingsIsOneSection() throws {
        let found = try XCTUnwrap(AskPassages.best(in: "Pricing starts at 9.\n", terms: ["pricing"], maxWords: 100))
        XCTAssertNil(found.heading)
        XCTAssertEqual(found.text, "Pricing starts at 9.")
    }

    func testNoHitIsNoPassage() {
        XCTAssertNil(AskPassages.best(in: "# Plan\n\nWords\n", terms: ["pricing"], maxWords: 100))
    }

    func testAMatchIgnoresCase() {
        XCTAssertNotNil(AskPassages.best(in: "PRICING\n", terms: ["pricing"], maxWords: 100))
    }

    func testALongSectionIsCutToTheWordsAllowed() throws {
        let words = (1...50).map { "w\($0)" }.joined(separator: " ")
        let found = try XCTUnwrap(AskPassages.best(in: "pricing \(words)\n", terms: ["pricing"], maxWords: 3))
        XCTAssertEqual(found.text, "pricing w1 w2")
    }

    func testMarkedPassagesComeOutWhole() {
        XCTAssertEqual(AskPassages.withoutProtected("a <!-- margin:protect -->one\n# Heading\ntwo<!-- /margin:protect --> b"), "a (protected) b")
        XCTAssertEqual(AskPassages.withoutProtected("a <!-- margin:protect -->to the end"), "a (protected)")
        XCTAssertEqual(AskPassages.withoutProtected("plain text"), "plain text")
    }

    func testAHashInsideACodeFenceIsNotAHeading() throws {
        let note = "## Setup\n\n```sh\n# pricing comment\n```\n\nMore\n"
        let found = try XCTUnwrap(AskPassages.best(in: note, terms: ["pricing"], maxWords: 100))
        XCTAssertEqual(found.heading, "Setup")
    }
}

@MainActor
final class AskModelTests: XCTestCase {
    private var root: URL!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let storage = MemorySettings()

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("AskModelTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Private"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        try write("Plan.md", "# Plan\n\n## Pricing\n\nPricing tiers start at 9.\n\n## Team\n\nAda.\n")
        try write("Notes.md", "A word on pricing.\n")
        try write("Other.md", "Nothing here.\n")
        try write("Private/Secret.md", "Secret pricing tiers.\n")
        try write("Out.md", "---\nai: false\n---\nOut pricing tiers.\n")
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        try write(".margin/ai.md", "Write for engineers.\n")
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        try await model.choose(root, remember: false)
    }

    override func tearDown() async throws {
        await model.stopWatching()
        try? FileManager.default.removeItem(at: root)
        try? FileManager.default.removeItem(at: root.appendingPathExtension("snapshots"))
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    func testTheNotesThatMatchMostComeFirst() async {
        let found = await model.askNotes("What are the pricing tiers?")
        XCTAssertEqual(found.passages.map(\.id.relativePath), ["Plan.md", "Notes.md"])
        XCTAssertEqual(found.passages.first, AskPassage(id: NoteID(relativePath: "Plan.md"), heading: "Pricing", text: "## Pricing\n\nPricing tiers start at 9."))
    }

    func testNotesKeptOutOfAINeverAppear() async {
        let found = await model.askNotes("pricing tiers")
        XCTAssertFalse(found.passages.contains { $0.id.relativePath == "Private/Secret.md" || $0.id.relativePath == "Out.md" })
    }

    func testTheFoldersInstructionsAreNamed() async {
        let found = await model.askNotes("pricing")
        XCTAssertEqual(found.context, [AIPreparedContext(title: "Project instructions", words: 3, bytes: 21)])
    }

    /// A heading or the word limit would cut a passage in two, and a half has no pair of marks for the page to find.
    func testAPassageSplitByAHeadingNeverGoesOut() async throws {
        try write("Mark.md", "## Pricing\n\nPricing <!-- margin:protect -->first half\n\n## Pricing again\n\npricing second half<!-- /margin:protect --> end\n")
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Mark.md").path], rescan: false))
        let found = await model.askNotes("pricing")
        let text = found.passages.first { $0.id.relativePath == "Mark.md" }?.text ?? ""
        XCTAssertTrue(text.contains("(protected)"), text)
        XCTAssertFalse(text.contains("half"), text)
    }

    func testAPassageCutByTheWordLimitNeverGoesOut() async throws {
        let words = (1...700).map { "w\($0)" }.joined(separator: " ")
        try write("Mark.md", "pricing pricing pricing <!-- margin:protect -->\(words)<!-- /margin:protect -->\n")
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Mark.md").path], rescan: false))
        let found = await model.askNotes("pricing")
        XCTAssertEqual(found.passages.first { $0.id.relativePath == "Mark.md" }?.text, "pricing pricing pricing (protected)")
    }

    func testAQuestionWithNoMatchFindsNothing() async {
        let found = await model.askNotes("zebra")
        XCTAssertEqual(found.passages, [])
    }

    /// The on-device window holds about 1,500 words, and a split would answer each half alone.
    func testOnThisMacThePassagesStayInOneWindow() async throws {
        let long = (1...3000).map { "pricing\($0)" }.joined(separator: " ")
        let names = ["Long1.md", "Long2.md", "Long3.md"]
        for name in names { try write(name, "pricing \(long)\n") }
        await model.apply(FolderEvents(paths: names.map { root.appendingPathComponent($0).path }, rescan: false))
        let found = await model.askNotes("pricing")
        let words = found.passages.reduce(0) { $0 + $1.text.split(whereSeparator: \.isWhitespace).count }
        XCTAssertEqual(words, 1100)
    }

    /// M41.15: OpenAI reads as much as Claude, past the on-device window.
    func testOpenAIReadsAsMuchAsClaude() async throws {
        let long = (1...3000).map { "pricing\($0)" }.joined(separator: " ")
        let names = ["Long1.md", "Long2.md", "Long3.md"]
        for name in names { try write(name, "pricing \(long)\n") }
        await model.apply(FolderEvents(paths: names.map { root.appendingPathComponent($0).path }, rescan: false))
        var counts: [Int] = []
        for choice in [AIChoice.claude, .openAI, .onDevice] {
            AppSettings(defaults: storage).aiChoice = choice
            let found = await model.askNotes("pricing")
            counts.append(found.passages.reduce(0) { $0 + $1.text.split(whereSeparator: \.isWhitespace).count })
        }
        XCTAssertEqual(counts, [1811, 1811, 1100])
    }

    func testARunsTaskCarriesTheQuestionAndTheRule() throws {
        let run = AIRun(run: 7, command: "ai.ask", scope: .note, text: "passages", detail: "What are the tiers?")
        XCTAssertEqual(AICommand.request(for: run)?.task, "Answer this question using only the notes given. After each claim, cite its note as [[Note#Heading]] followed by a short exact quote in double quotes. If the notes do not answer it, say so. Question: What are the tiers?")
    }
}
