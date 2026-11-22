import XCTest
@testable import Margin

/// M50.6: reciprocal rank fusion over the keyword, meaning and title lists.
final class FusionTests: XCTestCase {
    func testEachListAddsOneOverSixtyPlusTheRank() {
        // d: 1/64 + 1/61 + 1/61, c: 1/63 + 1/62, a: 1/61, b: 1/62.
        XCTAssertEqual(Fusion.fuse([["a", "b", "c", "d"], ["d", "c"], ["d"]]), ["d", "c", "a", "b"])
    }

    func testSixtyLetsTwoThirdPlacesBeatOneFirstPlace() {
        // y: 2/63 beats x and q at 1/61 each. At k = 1, y's 1/4 + 1/4 would only tie x's 1/2.
        XCTAssertEqual(Fusion.fuse([["x", "p", "y"], ["q", "r", "y"]]), ["y", "x", "q", "p", "r"])
    }

    func testATieKeepsTheOrderItemsFirstAppearedIn() {
        // a and b each score 1/61 + 1/62.
        XCTAssertEqual(Fusion.fuse([["a", "b"], ["b", "a"]]), ["a", "b"])
        XCTAssertEqual(Fusion.fuse([["b", "a"], ["a", "b"]]), ["b", "a"])
    }

    func testAnItemTwiceInOneListCountsAtItsFirstPlace() {
        // a and b each score 1/61 + 1/62 from their first places, and b appeared first. Counting a's
        // later places would put it first.
        XCTAssertEqual(Fusion.fuse([["b", "a", "a", "a"], ["a", "b"]]), ["b", "a"])
    }

    func testNoListsOrEmptyListsFuseToNothing() {
        XCTAssertEqual(Fusion.fuse([[String]]()), [])
        XCTAssertEqual(Fusion.fuse([[], [String]()]), [])
    }
}

/// Words with one meaning share a vector, so a test can ask in words a note never uses.
final class ConceptEmbedder: TextEmbedder, @unchecked Sendable {
    private static let concepts = ["vessel": "boat", "ship": "boat"]

    func vector(for text: String) throws -> [Float] {
        var vector = [Float](repeating: 0, count: 64)
        for raw in text.lowercased().split(whereSeparator: { !$0.isLetter }) {
            let word = Self.concepts[String(raw)] ?? String(raw)
            vector[word.unicodeScalars.reduce(0) { ($0 &* 31 &+ Int($1.value)) & 63 }] += 1
        }
        let length = sqrt(vector.reduce(0) { $0 + $1 * $1 })
        return length == 0 ? vector : vector.map { $0 / length }
    }
}

/// M50.6 through Ask About Notes: the keyword, meaning and title lists fused.
@MainActor
final class FusedAskTests: XCTestCase {
    private var base: URL!
    private var root: URL { base.appendingPathComponent("Notes") }
    private let storage = MemorySettings()

    override func setUp() async throws {
        base = FileManager.default.temporaryDirectory.appendingPathComponent("FusedAskTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: base)
    }

    private func write(_ path: String, _ text: String) throws {
        try Data(text.utf8).write(to: root.appendingPathComponent(path))
    }

    private func model(meaning: Bool) async throws -> AppModel {
        AppSettings(defaults: storage).aiChoice = .onDevice
        let model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = base.appendingPathComponent("snapshots")
        model.backupsBase = base.appendingPathComponent("backups")
        model.retrievalFolder = base.appendingPathComponent("Retrieval")
        model.semanticEmbedder = ConceptEmbedder()
        model.semanticFile = base.appendingPathComponent("semantic.plist")
        try await model.choose(root, remember: false)
        await model.stopWatching()
        await model.sectionBuild?.value
        if meaning {
            await model.setSemanticSearch(true)
            await model.semanticBuild?.value
        }
        return model
    }

    func testANoteOnlyMeaningFindsReachesTheQuestion() async throws {
        try write("Harbour.md", "# Harbour\n\nTides and gulls.\n\n## Dock\n\nThe vessel docked at noon.\n")
        try write("Kitchen.md", "# Kitchen\n\nBread rises overnight.\n")
        let model = try await model(meaning: true)
        let found = await model.askNotes("Where is the boat?").passages
        // The section meaning matched goes, not the note's first.
        XCTAssertEqual(found.first, AskPassage(id: NoteID(relativePath: "Harbour.md"), heading: "Dock", text: "## Dock\n\nThe vessel docked at noon."))
    }

    func testATitleThatHoldsTheWordsLiftsItsNote() async throws {
        try write("Notes.md", "Lamps by the harbour, lamps on the harbour wall, harbour lamps at dusk, lamps.\n")
        try write("Harbour.md", "The old lamps.\n")
        let model = try await model(meaning: false)
        // Only Notes.md holds "dusk", so the keyword list alone puts it first.
        let found = await model.askNotes("harbour lamps at dusk").passages.map(\.id.relativePath)
        XCTAssertEqual(found, ["Harbour.md", "Notes.md"])
    }
}
