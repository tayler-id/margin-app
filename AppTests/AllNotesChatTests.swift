import XCTest
@testable import Margin

/// M50.7: Chat's All notes row finds passages for each question across the folder.
@MainActor
final class AllNotesChatTests: XCTestCase {
    private var base: URL!
    private var root: URL { base.appendingPathComponent("Notes") }
    private let storage = MemorySettings()
    private let pier = NoteID(relativePath: "Pier.md")
    private static let pierSection = "# Pier\n\nThe north pier is 212 metres long."
    private static let pierHash = "a538a10fe2b4d57613d631cd29e7f278a0c4389541d1e508afe29a8a1177ab11"

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("AllNotesChatTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    private func model(_ choice: AIChoice = .onDevice) async throws -> AppModel {
        AppSettings(defaults: storage).aiChoice = choice
        let model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("snapshots")
        model.backupsBase = base.appendingPathComponent("backups")
        model.retrievalFolder = base.appendingPathComponent("Retrieval")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.sectionBuild?.value
        return model
    }

    private func harbourAndPier() throws {
        try write("Pier.md", "# Pier\n\nThe north pier is 212 metres long.\n")
        try write("Harbour.md", "# Harbour\n\nBoats moor by the pier.\n")
    }

    func testAllNotesFindsAPassageANoteWithEachsHashAndWords() async throws {
        try harbourAndPier()
        let model = try await model()
        let found = await model.chatFind("How long is the pier?", earlier: [])
        XCTAssertEqual(found, [
            ChatPassage(note: "Pier.md", heading: "Pier", hash: Self.pierHash, words: 9),
            ChatPassage(note: "Harbour.md", heading: "Harbour", hash: "92c411a317272a4cede969cc1f395c19f64cb2f83225f9a27ef58fbff60d6741", words: 7),
        ])
    }

    /// "And when was it built?" holds no word a note holds, and the question before it names the pier.
    func testAFollowUpSearchesWithTheLastQuestionsFirst() async throws {
        try harbourAndPier()
        let model = try await model()
        let alone = await model.chatFind("And when was it built?", earlier: [])
        XCTAssertEqual(alone, [])
        let followed = await model.chatFind("And when was it built?", earlier: ["Where do the boats go?", "Tell me about the north pier."])
        XCTAssertEqual(followed.first?.note, "Pier.md")
    }

    func testOnlyTheLastTwoQuestionsComeAlong() async throws {
        try harbourAndPier()
        let model = try await model()
        let found = await model.chatFind("And when was it built?", earlier: ["Tell me about the north pier.", "Which kitchen?", "Which garden?"])
        XCTAssertEqual(found, [])
    }

    func testOnThisMacThePassagesFillOneWindow() async throws {
        let long = (1...3000).map { "pier\($0)" }.joined(separator: " ")
        for name in ["Long1.md", "Long2.md", "Long3.md"] { try write(name, "pier \(long)\n") }
        let model = try await model()
        let found = await model.chatFind("pier", earlier: [])
        XCTAssertEqual(found.reduce(0) { $0 + $1.words }, 1100)
    }

    // M50.10: a folder too big for the room is searched for each question.
    private func bigFolder() throws {
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Big"), withIntermediateDirectories: true)
        let words = (1...600).map { "word\($0)" }.joined(separator: " ")
        for name in ["One", "Two", "Three"] { try write("Big/\(name).md", "# \(name)\n\nThe pier \(words)\n") }
        try write("Outside.md", "# Outside\n\nThe pier, the pier, the pier.\n")
    }

    func testAFolderTooBigForTheRoomIsSearchedForEachQuestion() async throws {
        try bigFolder()
        let model = try await model()
        let added = await model.chatAdditions(["Big/"])
        XCTAssertEqual(added.rows, [ChatAddition(path: "Big/", words: 1100, notes: 3, keptOut: 0, searched: true)])
        XCTAssertEqual(added.notes, [])
        let going = await model.chatPassages(for: ChatSend(chat: "c", note: nil, text: "", question: "Where is the pier?", adds: ["Big/"]))
        XCTAssertFalse(going.isEmpty)
        XCTAssertTrue(going.allSatisfy { $0.note?.relativePath.hasPrefix("Big/") == true }, "\(going.map(\.title))")
        XCTAssertLessThanOrEqual(going.reduce(0) { $0 + $1.text.split(whereSeparator: \.isWhitespace).count }, 1100)
    }

    func testAFolderThatFitsGoesWhole() async throws {
        try harbourAndPier()
        try FileManager.default.createDirectory(at: root.appendingPathComponent("Small"), withIntermediateDirectories: true)
        try write("Small/Tide.md", "High tide at six.\n")
        let model = try await model()
        let added = await model.chatAdditions(["Small/"])
        XCTAssertEqual(added.rows, [ChatAddition(path: "Small/", words: 4, notes: 1, keptOut: 0)])
        XCTAssertEqual(added.notes.map(\.title), ["Small/Tide.md"])
    }

    /// Search Harder asks again without the notes the answer that missed already had.
    func testSearchHarderLeavesOutTheNotesTheAnswerHad() async throws {
        try harbourAndPier()
        let model = try await model()
        let found = await model.chatFind("How long is the pier?", earlier: [], excluding: ["Pier.md"]).map(\.note)
        XCTAssertEqual(found, ["Harbour.md"])
    }

    /// M50.F3: a passage the store holds from before a protect marker sends the note as it is now.
    func testWhatGoesIsCutFromTheNoteAsItIsNow() async throws {
        try harbourAndPier()
        try write("Open.md", "# Open\n\nOn screen.\n")
        let model = try await model()
        try write("Pier.md", "# Pier\n\nThe north pier is <!-- margin:protect -->212 metres<!-- /margin:protect --> long.\n")
        let going = await model.chatPassages([ChatPassageRef(note: "Pier.md", hash: Self.pierHash, words: 9)])
        XCTAssertEqual(going, [])
        let found = await model.chatFind("How long is the north pier?", earlier: [])
        let pier = try XCTUnwrap(found.first { $0.note == "Pier.md" })
        let sent = await model.chatPassages([ChatPassageRef(note: pier.note, hash: pier.hash, words: pier.words)])
        XCTAssertEqual(sent.map(\.text), ["# Pier\n\nThe north pier is (protected) long."])
    }

    func testAPassageGoesAsTheStoreHoldsIt() async throws {
        try harbourAndPier()
        let model = try await model()
        let going = await model.chatPassages([ChatPassageRef(note: "Pier.md", hash: Self.pierHash, words: 9)])
        XCTAssertEqual(going, [AIContextNote(title: "Pier.md › Pier", text: Self.pierSection, note: pier)])
    }

    func testAPassageCutToItsWordsGoesCut() async throws {
        try harbourAndPier()
        let model = try await model()
        let going = await model.chatPassages([ChatPassageRef(note: "Pier.md", hash: Self.pierHash, words: 4)])
        XCTAssertEqual(going.map(\.text), ["# Pier\n\nThe north"])
    }

    /// The page names passages, and native reads each again, so a changed section or a note kept out since sends nothing.
    func testAPassageWhoseSectionChangedOrWhoseNoteIsKeptOutGoesNot() async throws {
        try harbourAndPier()
        let model = try await model()
        let stale = await model.chatPassages([ChatPassageRef(note: "Pier.md", hash: String(repeating: "0", count: 64), words: 9)])
        XCTAssertEqual(stale, [])
        try write("Pier.md", "---\nai: false\n---\n# Pier\n\nThe north pier is 212 metres long.\n")
        let kept = await model.chatPassages([ChatPassageRef(note: "Pier.md", hash: Self.pierHash, words: 9)])
        XCTAssertEqual(kept, [])
    }
}

/// M50.8 through All notes: links, dates, properties and counts.
@MainActor
final class GraphAskTests: XCTestCase {
    private var base: URL!
    private var root: URL { base.appendingPathComponent("Notes") }
    private let storage = MemorySettings()

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("GraphAskTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    private func model() async throws -> AppModel {
        AppSettings(defaults: storage).aiChoice = .onDevice
        let model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("snapshots")
        model.backupsBase = base.appendingPathComponent("backups")
        model.retrievalFolder = base.appendingPathComponent("Retrieval")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.sectionBuild?.value
        return model
    }

    /// Board.md holds no word of the question, and the note that answers its first half links it.
    func testANoteTheBestHitLinksJoinsTheQuestion() async throws {
        try write("Survey.md", "# Survey\n\nThe group that ordered the decking survey is the [[Board]]. See [[Secret]].\n")
        try write("Board.md", "# Board\n\nGreta Lindqvist leads it.\n")
        try write("Secret.md", "---\nai: false\n---\n# Secret\n\nHarrowgate leads it.\n")
        try write("Kitchen.md", "# Kitchen\n\nBread rises overnight.\n")
        let model = try await model()
        let found = await model.chatFind("Who is in charge of the group that ordered the decking survey?", earlier: []).map(\.note)
        XCTAssertEqual(found, ["Survey.md", "Board.md"])
    }

    /// The count comes from the index's tags and properties, among the notes AI may read.
    func testHowManyIsCountedFromTheIndex() async throws {
        try write("Stew.md", "---\nstatus: tested\ntags: [recipes]\n---\n# Stew\n\nFish.\n")
        try write("Bread.md", "---\nstatus: tested\ntags: [recipes]\n---\n# Bread\n\nFlour.\n")
        try write("Tart.md", "---\nstatus: draft\ntags: [recipes]\n---\n# Tart\n\nLemon.\n")
        try write("Secret.md", "---\nai: false\nstatus: tested\ntags: [recipes]\n---\n# Secret\n\nSaffron.\n")
        let model = try await model()
        let counted = await model.chatCount("How many recipes are tested?")
        XCTAssertEqual(counted, "Counted from the index: 2 notes AI may read match recipes and tested.")
        let notCounted = await model.chatCount("Which recipes are tested?")
        XCTAssertNil(notCounted)
        let going = await model.chatPassages([], question: "How many recipes are tested?")
        XCTAssertEqual(going, [AIContextNote(title: "Count from the index", text: "Counted from the index: 2 notes AI may read match recipes and tested.")])
    }

    func testADateInAHowManyQuestionCountsTheNotesDatedThen() async throws {
        try write("Sync.md", "---\ndate: 2026-03-04\n---\n# Sync\n\nDecided.\n")
        try write("Plan.md", "---\ndate: 2026-03-20\n---\n# Plan\n\nPlanned.\n")
        try write("Pricing.md", "---\ndate: 2026-05-12\n---\n# Pricing\n\nPriced.\n")
        try write("Secret.md", "---\nai: false\ndate: 2026-03-01\n---\n# Secret\n\nHidden.\n")
        let model = try await model()
        let counted = await model.chatCount("How many notes are dated in March 2026?")
        XCTAssertEqual(counted, "Counted from the index: 2 notes AI may read match 2026-03.")
    }
}
