import XCTest
@testable import Margin

/// M41.11: Complete as I Type asks the on-device model for the rest of the sentence, and only with
/// On this Mac chosen and the switch on, in a note AI may read.
@MainActor
final class InlineCompletionTests: XCTestCase {
    private var root: URL!
    private var model: AppModel!
    private let storage = MemorySettings()
    private let pier = NoteID(relativePath: "Pier.md")

    override func setUp() async throws {
        root = FileManager.default.temporaryDirectory.appendingPathComponent("InlineCompletionTests-\(UUID().uuidString)")
        try FileManager.default.createDirectory(at: root, withIntermediateDirectories: true)
        try Data("# Pier\n\nThe pier runs forty\n".utf8).write(to: root.appendingPathComponent("Pier.md"))
        try Data("---\nai: false\n---\n# Private\n\nThe pier runs forty\n".utf8).write(to: root.appendingPathComponent("Private.md"))
        AppSettings(defaults: storage).aiChoice = .onDevice
        AppSettings(defaults: storage).completeAsYouType = true
        model = AppModel(editor: FakeEditor(), settings: AppSettings(defaults: storage))
        model.startDownload = { _ in }
        model.snapshotsBase = root.appendingPathExtension("snapshots")
        model.backupsBase = root.appendingPathExtension("backups")
        try await model.choose(root, remember: false)
        await model.stopWatching()
    }

    override func tearDown() async throws {
        try? FileManager.default.removeItem(at: root)
    }

    private func reply(_ text: String) {
        model.aiProvider = { FakeProvider(events: [.text(text), .finished(.done, nil)]) }
    }

    func testTheRequestHoldsTheHeadingAndTheParagraph() {
        let request = InlineCompletion.request(text: "The pier runs forty", heading: "Pier")
        XCTAssertEqual(request.instructions, "You finish the sentence a writer is typing in a Markdown note. Return only the words that come next, at most 30, with no quotes and no Markdown.")
        XCTAssertEqual(request.task, "Finish the last sentence of this paragraph.")
        XCTAssertEqual(request.text, "Under the heading Pier:\n\nThe pier runs forty")
        XCTAssertEqual(InlineCompletion.request(text: "The pier runs forty", heading: "").text, "The pier runs forty")
        XCTAssertNil(request.format)
    }

    /// The rest of the sentence only, on one line, at most 30 words, with the space it needs after the paragraph.
    func testTheReplyIsCutToTheSentenceAndThirtyWords() {
        XCTAssertEqual(InlineCompletion.trimmed("metres from the wall. Then it turns west.", after: "The pier runs forty"), " metres from the wall.")
        XCTAssertEqual(InlineCompletion.trimmed(" metres from the wall", after: "The pier runs forty"), " metres from the wall")
        XCTAssertEqual(InlineCompletion.trimmed(", and the lamps are lit.", after: "The pier runs forty"), ", and the lamps are lit.")
        XCTAssertEqual(InlineCompletion.trimmed("metres\nfrom the wall.", after: "The pier runs forty "), "metres from the wall.")
        XCTAssertEqual(InlineCompletion.trimmed("\"metres from the wall.\"", after: "The pier runs forty"), " metres from the wall.")
        let long = (1...40).map { "word\($0)" }.joined(separator: " ")
        XCTAssertEqual(InlineCompletion.trimmed(long, after: "Then"), " " + (1...30).map { "word\($0)" }.joined(separator: " "))
        XCTAssertEqual(InlineCompletion.trimmed("   ", after: "Then"), "")
    }

    func testTheModelWritesTheRestOfTheSentence() async {
        reply("metres from the wall. Then it turns west.")
        let completed = await model.complete(note: pier, text: "The pier runs forty", heading: "Pier")
        XCTAssertEqual(completed, AICompletion(text: " metres from the wall."))
    }

    /// Nothing runs with Claude chosen, with the switch off, or in a note kept out of AI.
    func testItStaysQuietWhereItMayNotRun() async {
        reply("metres from the wall.")
        let keptOut = await model.complete(note: NoteID(relativePath: "Private.md"), text: "The pier runs forty", heading: "Private")
        XCTAssertEqual(keptOut, AICompletion(text: ""))
        AppSettings(defaults: storage).completeAsYouType = false
        let off = await model.complete(note: pier, text: "The pier runs forty", heading: "Pier")
        XCTAssertEqual(off, AICompletion(text: ""))
        AppSettings(defaults: storage).completeAsYouType = true
        AppSettings(defaults: storage).aiChoice = .claude
        let claude = await model.complete(note: pier, text: "The pier runs forty", heading: "Pier")
        XCTAssertEqual(claude, AICompletion(text: ""))
    }

    /// The page hears of the switch only with On this Mac chosen, and it starts off.
    func testThePageHearsOfTheSwitchOnlyOnThisMac() {
        XCTAssertFalse(AppSettings(defaults: MemorySettings()).completeAsYouType)
        XCTAssertEqual(SetAI.state(choice: .onDevice, model: .opus, complete: true), SetAI(enabled: true, complete: true))
        XCTAssertEqual(SetAI.state(choice: .onDevice, model: .opus, complete: false), SetAI(enabled: true))
        XCTAssertNil(SetAI.state(choice: .claude, model: .opus, complete: true).complete)
        XCTAssertEqual(SetAI.state(choice: .off, model: .opus, complete: true), SetAI(enabled: false))
    }
}
