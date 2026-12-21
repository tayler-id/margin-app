import FoundationModels
import XCTest
@testable import Margin

final class AISplitterTests: XCTestCase {
    private func words(_ count: Int, _ word: String = "word") -> String {
        Array(repeating: word, count: count).joined(separator: " ")
    }

    private func joined(_ pieces: [AIPiece]) -> String {
        pieces.map { $0.body + $0.gap }.joined()
    }

    func testShortTextIsOnePiece() {
        XCTAssertEqual(AISplitter.pieces(of: "one two", maxWords: 10), [AIPiece(body: "one two", gap: "")])
    }

    func testTheEndingStaysOutOfTheBody() {
        XCTAssertEqual(AISplitter.pieces(of: "one two\n\n", maxWords: 10), [AIPiece(body: "one two", gap: "\n\n")])
    }

    func testTextSplitsAtHeadingsFirst() throws {
        let text = "# One\n\n\(words(8))\n\n# Two\n\n\(words(8))\n"
        let pieces = try XCTUnwrap(AISplitter.pieces(of: text, maxWords: 12))
        XCTAssertEqual(pieces.map(\.body), ["# One\n\n\(words(8))", "# Two\n\n\(words(8))"])
        XCTAssertEqual(joined(pieces), text)
    }

    func testASectionOverTheLimitSplitsAtParagraphs() throws {
        let text = "# One\n\n\(words(8))\n\n\(words(8))\n\n\(words(8))\n"
        let pieces = try XCTUnwrap(AISplitter.pieces(of: text, maxWords: 12))
        XCTAssertEqual(pieces.count, 3)
        XCTAssertEqual(joined(pieces), text)
    }

    func testSmallPiecesShareARun() throws {
        let text = "\(words(3))\n\n\(words(3))\n\n\(words(3))\n\n\(words(3))\n"
        let pieces = try XCTUnwrap(AISplitter.pieces(of: text, maxWords: 7))
        XCTAssertEqual(pieces.count, 2)
        XCTAssertEqual(joined(pieces), text)
    }

    func testAParagraphOverTheLimitCannotSplit() {
        XCTAssertNil(AISplitter.pieces(of: words(20), maxWords: 10))
    }

    func testAHashMidLineIsNotAHeading() throws {
        let text = "\(words(8)) # not one\n\n\(words(2))\n"
        XCTAssertEqual(AISplitter.pieces(of: text, maxWords: 20)?.count, 1)
    }

    func testEveryCharacterSurvivesASplit() throws {
        let text = "Café 📝\n\n\n  indented\r\n\r\n# H\n\ntext\n\n\n"
        let pieces = try XCTUnwrap(AISplitter.pieces(of: text, maxWords: 2))
        XCTAssertEqual(joined(pieces), text)
    }
}

/// The spike's case: a 6,800-word section against the on-device window.
final class LongTextTests: XCTestCase {
    private let limit = 4096

    /// Answers with the prompt's text in capitals, and fails past the window as the framework does.
    private func windowed(_ calls: LockedCount) -> OnDeviceBackend {
        let limit = limit
        return OnDeviceBackend(
            availability: { nil },
            respond: { instructions, prompt in
                AsyncThrowingStream { continuation in
                    calls.add()
                    if OnDeviceProvider.estimate(instructions + prompt) > limit {
                        continuation.finish(throwing: LanguageModelSession.GenerationError.exceededContextWindowSize(.init(debugDescription: "test")))
                        return
                    }
                    continuation.yield(String(prompt.split(separator: "\n\n", maxSplits: 1).last ?? "").uppercased())
                    continuation.finish()
                }
            },
            tokens: { OnDeviceProvider.estimate($0) }
        )
    }

    private func collect(_ provider: OnDeviceProvider, _ text: String, context: [AIContextNote] = []) async throws -> (text: String, finish: AIEvent?) {
        var reply = ""
        var last: AIEvent?
        for try await event in provider.stream(AIRequest(instructions: "Edit.", context: context, task: "Fix.", text: text)) {
            if case .text(let piece) = event { reply += piece } else { last = event }
        }
        return (reply, last)
    }

    private var section: String {
        (0..<68).map { paragraph in (0..<100).map { "w\(paragraph)x\($0)" }.joined(separator: " ") }.joined(separator: "\n\n") + "\n"
    }

    func testA6800WordSectionRunsPieceByPieceAndComesBackInOrder() async throws {
        let calls = LockedCount()
        let (reply, finish) = try await collect(OnDeviceProvider(backend: windowed(calls)), section)
        XCTAssertEqual(reply, section.uppercased())
        XCTAssertGreaterThan(calls.value, 4)
        guard case .finished(.done, let usage)? = finish else { return XCTFail("\(String(describing: finish))") }
        XCTAssertGreaterThan(usage?.input ?? 0, limit, "usage adds up the pieces")
    }

    func testOnePieceIsOneCall() async throws {
        let calls = LockedCount()
        _ = try await collect(OnDeviceProvider(backend: windowed(calls)), "short note\n")
        XCTAssertEqual(calls.value, 1)
    }

    private func words(_ count: Int) -> String {
        (0..<count).map { "w\($0)" }.joined(separator: " ")
    }

    /// The instructions repeat in each piece, so they come out of the 1,500 words a piece may hold.
    func testContextLeavesLessRoomInEachPiece() async throws {
        let calls = LockedCount()
        let text = "\(words(700))\n\n\(words(700))\n"
        _ = try await collect(OnDeviceProvider(backend: windowed(calls)), text, context: [AIContextNote(title: "Project instructions", text: words(200))])
        XCTAssertEqual(calls.value, 2)
    }

    func testContextThatFillsTheWindowSaysSo() async throws {
        let calls = LockedCount()
        let (reply, finish) = try await collect(OnDeviceProvider(backend: windowed(calls)), "short note\n", context: [AIContextNote(title: "Project instructions", text: words(1500))])
        XCTAssertEqual(reply, "")
        XCTAssertEqual(finish, .finished(.failed("Too long for the on-device model"), nil))
        XCTAssertEqual(calls.value, 0)
    }

    func testThePromptCarriesTheContextBeforeTheTask() {
        let request = AIRequest(instructions: "Edit.", context: [AIContextNote(title: "Project instructions", text: "Write plainly.")], task: "Fix.", text: "words")
        XCTAssertEqual(OnDeviceProvider.prompt(for: request), "Project instructions:\nWrite plainly.\n\nFix.\n\nwords")
    }

    func testAPieceThatCannotSplitSaysSo() async throws {
        let text = (0..<2000).map { "w\($0)" }.joined(separator: " ")
        let (reply, finish) = try await collect(OnDeviceProvider(backend: windowed(LockedCount())), text)
        XCTAssertEqual(reply, "")
        XCTAssertEqual(finish, .finished(.failed("Too long for the on-device model"), nil))
    }

    func testWithAKeySetItOffersClaude() async throws {
        let text = (0..<2000).map { "w\($0)" }.joined(separator: " ")
        let (_, finish) = try await collect(OnDeviceProvider(backend: windowed(LockedCount()), hasClaudeKey: { true }), text)
        XCTAssertEqual(finish, .finished(.failed("Too long for the on-device model. Choose Claude in Settings for this one."), nil))
    }

    func testAFailureMidwayKeepsWhatArrived() async throws {
        let failing = OnDeviceBackend(
            availability: { nil },
            respond: { _, prompt in
                AsyncThrowingStream { continuation in
                    if prompt.contains("second") {
                        continuation.finish(throwing: LanguageModelSession.GenerationError.rateLimited(.init(debugDescription: "test")))
                    } else {
                        continuation.yield("FIRST")
                        continuation.finish()
                    }
                }
            },
            tokens: { $0.count }
        )
        let text = (0..<1200).map { _ in "first" }.joined(separator: " ") + "\n\n" + (0..<1200).map { _ in "second" }.joined(separator: " ")
        let (reply, finish) = try await collect(OnDeviceProvider(backend: failing), text)
        XCTAssertEqual(reply, "FIRST\n\n")
        XCTAssertEqual(finish, .finished(.failed("The on-device model is busy. Try again."), nil))
    }
}

final class LockedCount: @unchecked Sendable {
    private let lock = NSLock()
    private var count = 0
    var value: Int { lock.withLock { count } }
    func add() { lock.withLock { count += 1 } }
}
