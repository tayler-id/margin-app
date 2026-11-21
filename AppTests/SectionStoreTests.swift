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
        return try files.contains { try Data(contentsOf: $0).range(of: Data(word.utf8)) != nil }
    }

    private func notes(_ model: AppModel) async -> [String] {
        Array(Set(await model.storedSections().map(\.note))).sorted()
    }

    func testOnlyWhatTheRulesLetInGetsARow() async throws {
        try write("Pier.md", "# Pier\n\nThe north pier is 212 metres long.\n\n## Decking\n\nThe last forty metres need new boards.\n<!-- margin:protect -->Wexmoor holds the key.<!-- /margin:protect -->\n")
        try write("Secret.md", "---\nai: false\n---\n# Secret\n\nEmbersley wrote the code down.\n")
        try write("Private/Bank.md", "# Bank\n\nQuillmere holds the account.\n")
        try write(".margin/ai.json", #"{"exclude": ["Private"]}"#)
        let model = try await model()
        let stored = await model.storedSections()
        XCTAssertEqual(stored, [
            SectionStore.Section(note: "Pier.md", heading: "Pier", text: "# Pier\n\nThe north pier is 212 metres long.", hash: "a538a10fe2b4d57613d631cd29e7f278a0c4389541d1e508afe29a8a1177ab11"),
            SectionStore.Section(note: "Pier.md", heading: "Decking", text: "## Decking\n\nThe last forty metres need new boards.\n(protected)", hash: "24d991c67261e063156ed36b86ac3969723642a5c7bce89c73e2a37929d30085"),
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
        try write("Pier.md", "---\nai: false\n---\n# Pier\n\nHarrowgate measured the north pier.\n")
        await model.apply(FolderEvents(paths: [root.appendingPathComponent("Pier.md").path], rescan: false))
        let after = await notes(model)
        XCTAssertEqual(after, [])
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
            SectionStore.Section(note: "Harbour.md", heading: "Harbour", text: "# Harbour\n\nThe harbour opens at six.", hash: "7f337ec286f7d58f4eb7da48d64e73ecbcee5745cf7efc8c19ec93bcc9a912bd"),
        ])
    }
}
