import CryptoKit
import XCTest
@testable import Margin

/// M41.2: the notes closest in meaning to the section at the caret, from the Find by meaning index.
final class RelatedIndexTests: XCTestCase {
    private let plan = NoteID(relativePath: "Plan.md")
    private let team = NoteID(relativePath: "Team.md")
    private let budget = NoteID(relativePath: "Budget.md")

    private func filled() async -> SemanticIndex {
        let semantic = SemanticIndex(embedder: WordEmbedder(), file: nil)
        await semantic.add(plan, text: "# Plan\n\n## Pricing\n\nPricing tiers start at nine.\n\n## Launch\n\nWe launch in May.\n")
        await semantic.add(budget, text: "## Costs\n\nCosts rise with pricing.\n")
        await semantic.add(team, text: "Ada writes the code.\n")
        return semantic
    }

    func testTheClosestNotesComeFirst_eachAtItsClosestPassage_withItsHeading() async {
        let found = await filled().related(to: "## Tiers\n\nOur pricing tiers start at nine dollars.\n", leavingOut: [])
        XCTAssertEqual(found, [
            SemanticIndex.Related(note: plan, heading: "Pricing", snippet: "Pricing tiers start at nine."),
            SemanticIndex.Related(note: budget, heading: "Costs", snippet: "Costs rise with pricing."),
            SemanticIndex.Related(note: team, heading: nil, snippet: "Ada writes the code."),
        ])
    }

    func testFiveAtMost() async {
        let semantic = SemanticIndex(embedder: WordEmbedder(), file: nil)
        for number in 1...7 { await semantic.add(NoteID(relativePath: "\(number).md"), text: "Pricing tiers \(String(repeating: "and more ", count: number))\n") }
        let found = await semantic.related(to: "Pricing tiers", leavingOut: [])
        XCTAssertEqual(found.map(\.note.relativePath), ["1.md", "2.md", "3.md", "4.md", "5.md"])
    }

    func testTheNotesLeftOutNeverShow() async {
        let found = await filled().related(to: "Our pricing tiers start at nine dollars.", leavingOut: [plan, team])
        XCTAssertEqual(found.map(\.note), [budget])
    }

    /// A first-level heading is the note's title, so its passage links the note itself.
    func testAPassageUnderATitleHeadingCarriesNoHeading() async {
        let semantic = SemanticIndex(embedder: WordEmbedder(), file: nil)
        await semantic.add(plan, text: "# Plan\n\nPricing tiers start at nine.\n")
        let found = await semantic.related(to: "Pricing tiers", leavingOut: [])
        XCTAssertEqual(found, [SemanticIndex.Related(note: plan, heading: nil, snippet: "Pricing tiers start at nine.")])
    }

    func testAMarkedPassageAtTheCaretIsNotEmbedded() async {
        let embedder = WordEmbedder()
        let semantic = SemanticIndex(embedder: embedder, file: nil)
        await semantic.add(plan, text: "Pricing tiers\n")
        let before = embedder.calls.count
        _ = await semantic.related(to: "<!-- margin:protect -->Secret words<!-- /margin:protect --> and pricing\n", leavingOut: [])
        XCTAssertEqual(Array(embedder.calls.dropFirst(before)), ["(protected) and pricing\n"])
    }

    /// M41.F2: a passage drops the marks its line opens with, and a line left empty gives way to the next.
    func testAPassageDropsTheMarksItsLineOpensWith() async {
        let semantic = SemanticIndex(embedder: WordEmbedder(), file: nil)
        let notes = [
            "Quote.md": "> [!warning] Mind the step\n> on the pier.\n",
            "List.md": "- The Design of Everyday Things\n- Thinking in Systems\n",
            "Tasks.md": "- [ ] Paint the railings\n",
            "Done.md": "* [x] Order the rope\n",
            "Ordered.md": "1. Tide tables first\n",
            "Nested.md": "> > Said twice over\n",
            "Callout.md": "> [!note]+\n> The light is low in January.\n",
            "Code.md": "```swift\nlet pier = 40\n```\n",
            "Plain.md": "Forty metres - wall to post.\n",
        ]
        for (path, text) in notes { await semantic.add(NoteID(relativePath: path), text: text) }
        let found = await semantic.related(to: "anything", leavingOut: [], limit: 20)
        XCTAssertEqual(Dictionary(uniqueKeysWithValues: found.map { ($0.note.relativePath, $0.snippet) }), [
            "Quote.md": "Mind the step",
            "List.md": "The Design of Everyday Things",
            "Tasks.md": "Paint the railings",
            "Done.md": "Order the rope",
            "Ordered.md": "Tide tables first",
            "Nested.md": "Said twice over",
            "Callout.md": "The light is low in January.",
            "Code.md": "let pier = 40",
            "Plain.md": "Forty metres - wall to post.",
        ])
    }

    /// Passages saved before M41.F2 kept their marks, so an entry saved without the current format is embedded again.
    func testAnEntrySavedBeforeThePlainPassagesIsEmbeddedAgain() async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("RelatedIndexTests-\(UUID().uuidString).plist")
        addTeardownBlock { try? FileManager.default.removeItem(at: file) }
        let text = "- The Design of Everyday Things\n"
        let sha = SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined()
        let old: [String: [String: Any]] = ["List.md": ["hash": sha, "passages": [["snippet": "- The Design of Everyday Things", "heading": "", "vector": [Float(1)]]]]]
        try PropertyListSerialization.data(fromPropertyList: old, format: .binary, options: 0).write(to: file)
        let embedder = WordEmbedder()
        let semantic = SemanticIndex(embedder: embedder, file: file)
        await semantic.load()
        await semantic.add(NoteID(relativePath: "List.md"), text: text)
        // M50.5 puts the section's header, here the title alone, before the text it embeds.
        XCTAssertEqual(embedder.calls, ["List\n\n" + text.trimmingCharacters(in: .newlines)])
        let found = await semantic.related(to: "design", leavingOut: [])
        XCTAssertEqual(found.first?.snippet, "The Design of Everyday Things")
    }

    /// An index saved before headings were kept has none to give, so it is built again rather than read.
    func testAnIndexSavedWithoutHeadingsIsBuiltAgain() async throws {
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("RelatedIndexTests-\(UUID().uuidString).plist")
        addTeardownBlock { try? FileManager.default.removeItem(at: file) }
        let old: [String: [String: Any]] = ["Plan.md": ["hash": "x", "passages": [["snippet": "Pricing", "vector": [Float(1)]]]]]
        try PropertyListSerialization.data(fromPropertyList: old, format: .binary, options: 0).write(to: file)
        let semantic = SemanticIndex(embedder: WordEmbedder(), file: file)
        await semantic.load()
        let count = await semantic.count
        XCTAssertEqual(count, 0)
    }
}

final class RelatedLinkTests: XCTestCase {
    private let plans = NoteID(relativePath: "Work/Plans.md")
    private let others = [NoteID(relativePath: "Team.md"), NoteID(relativePath: "Home/Trip.md")]

    func testALinkNamesTheNoteByItsTitle() {
        XCTAssertEqual(RelatedLink.text(to: plans, heading: nil, among: [plans] + others), "[[Plans]]")
    }

    func testAPassageUnderAHeadingLinksTheHeading() {
        XCTAssertEqual(RelatedLink.text(to: plans, heading: "Budget", among: [plans] + others), "[[Plans#Budget]]")
    }

    /// The page's `[[` list does the same, and native resolves a path before a title.
    func testATitleTwoNotesShareLinksByPath() {
        let home = NoteID(relativePath: "Home/plans.md")
        XCTAssertEqual(RelatedLink.text(to: plans, heading: "Budget", among: [plans, home] + others), "[[Work/Plans#Budget]]")
    }

    func testAHeadingALinkCannotHoldLinksTheNote() {
        XCTAssertEqual(RelatedLink.text(to: plans, heading: "Q1 | Q2", among: [plans]), "[[Plans]]")
        XCTAssertEqual(RelatedLink.text(to: plans, heading: "C# notes", among: [plans]), "[[Plans]]")
        XCTAssertEqual(RelatedLink.text(to: plans, heading: "[draft]", among: [plans]), "[[Plans]]")
    }
}

@MainActor
final class RelatedModelTests: XCTestCase {
    private var root: URL!
    private var settings: AppSettings!
    private var editor: FakeEditor!
    private var model: AppModel!
    private let embedder = WordEmbedder()
    private let plan = NoteID(relativePath: "Plan.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("RelatedModelTests-\(UUID().uuidString)").resolvingSymlinksInPath()
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Private"), withIntermediateDirectories: true)
        try FileManager.default.createDirectory(at: root.appendingPathComponent(".margin"), withIntermediateDirectories: true)
        try write("Plan.md", "Pricing tiers start at nine.\n")
        try write("Team.md", "## Roles\n\nAda writes code for pricing.\n")
        try write("Launch.md", "Pricing launch in May.\n")
        try write("Private/Secret.md", "Pricing tiers start at nine, secretly.\n")
        try write("Out.md", "---\nai: false\n---\nPricing tiers start at nine, out.\n")
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        settings = AppSettings(defaults: MemorySettings())
        editor = FakeEditor()
        model = AppModel(editor: editor, settings: settings)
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

    private func settled() async {
        var last: Task<Void, Never>?
        while let build = model.semanticBuild, build != last {
            last = build
            await build.value
        }
    }

    private func turnOn() async throws {
        settings.semanticSearch = true
        try await model.choose(root, remember: false)
        await settled()
        // The tests below change the folder themselves, so the watcher must not rebuild the index
        // under them, and a build it started before it stopped finishes first, since a build's end
        // fills the list again.
        await model.stopWatching()
        await settled()
    }

    private func caret(in id: NoteID, at section: String) async {
        await model.open(id)
        await model.caretMoved(CaretSection(id: id, text: section))
    }

    func testTheListLeavesOutTheOpenNoteAndNotesKeptOutOfAI() async throws {
        try await turnOn()
        await caret(in: plan, at: "Pricing tiers start at nine.")
        XCTAssertEqual(model.related, [
            RelatedNote(id: NoteID(relativePath: "Launch.md"), title: "Launch", folder: "", snippet: "Pricing launch in May.", link: "[[Launch]]"),
            RelatedNote(id: NoteID(relativePath: "Team.md"), title: "Team", folder: "", snippet: "Ada writes code for pricing.", link: "[[Team#Roles]]"),
        ])
    }

    func testNotesTheOpenNoteLinksAreLeftOut() async throws {
        try write("Plan.md", "Pricing tiers start at nine. See [[Team#Roles]].\n")
        try await turnOn()
        await caret(in: plan, at: "Pricing tiers start at nine.")
        XCTAssertEqual(model.related.map(\.id.relativePath), ["Launch.md"])
    }

    func testANoteKeptOutSinceTheIndexWasBuiltIsLeftOut() async throws {
        try await turnOn()
        try write(".margin/ai.json", #"{"exclude": ["Private", "Team.md"]}"#)
        await caret(in: plan, at: "Pricing tiers start at nine.")
        XCTAssertEqual(model.related.map(\.id.relativePath), ["Launch.md"])
    }

    /// Its text never reaches the model, so it has no section to compare.
    func testANoteKeptOutOfAIShowsNoList() async throws {
        try await turnOn()
        await caret(in: plan, at: "Pricing tiers start at nine.")
        XCTAssertEqual(model.related.map(\.id.relativePath), ["Launch.md", "Team.md"])
        await caret(in: NoteID(relativePath: "Out.md"), at: "Pricing tiers start at nine, out.")
        XCTAssertEqual(model.related, [])
        XCTAssertFalse(embedder.calls.contains { $0.contains(", out.") }, "the kept-out note's section reached the model")
    }

    func testWithFindByMeaningOffThereIsNoList_andTurningItOnFillsIt() async throws {
        try await model.choose(root, remember: false)
        await caret(in: plan, at: "Pricing tiers start at nine.")
        XCTAssertEqual(model.related, [])
        XCTAssertEqual(embedder.calls, [])
        await model.setSemanticSearch(true)
        await settled()
        XCTAssertEqual(model.related.map(\.id.relativePath), ["Launch.md", "Team.md"], "the section the page sent before fills the list once the index is built")
    }

    /// The page sends after 500 ms, so a section can arrive after another note opened.
    func testASectionFromANoteNoLongerOpenIsIgnored() async throws {
        try await turnOn()
        await caret(in: plan, at: "Pricing tiers start at nine.")
        let shown = model.related
        XCTAssertEqual(shown.map(\.id.relativePath), ["Launch.md", "Team.md"])
        await model.caretMoved(CaretSection(id: NoteID(relativePath: "Launch.md"), text: "Words from a note no longer open."))
        XCTAssertEqual(model.related, shown)
        XCTAssertFalse(embedder.calls.contains { $0.contains("no longer open") }, "a section from a note no longer open went to the model")
    }

    func testOpeningAnotherNoteClearsTheList() async throws {
        try await turnOn()
        await caret(in: plan, at: "Pricing tiers start at nine.")
        XCTAssertEqual(model.related.map(\.id.relativePath), ["Launch.md", "Team.md"])
        await model.open(NoteID(relativePath: "Launch.md"))
        XCTAssertEqual(model.related, [])
    }

    func testLinkPutsTheWikilinkAtTheCaret_andTheNoteLeavesTheList() async throws {
        try await turnOn()
        await caret(in: plan, at: "Pricing tiers start at nine.")
        let team = try XCTUnwrap(model.related.first { $0.title == "Team" })
        await model.link(team)
        XCTAssertEqual(editor.sent.last, .insertText(InsertText(id: plan, text: "[[Team#Roles]]")))
        XCTAssertEqual(model.related.map(\.id.relativePath), ["Launch.md"])
    }
}
