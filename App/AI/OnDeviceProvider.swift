import Foundation
import FoundationModels

/// Apple's model, behind a seam so no test reaches it.
struct OnDeviceBackend: Sendable {
    var availability: @Sendable () -> AIUnavailable?
    /// The reply so far, longer with each element, as the framework streams it.
    var respond: @Sendable (_ instructions: String, _ prompt: String) -> AsyncThrowingStream<String, Error>
    var tokens: @Sendable (String) async -> Int
    /// A reply in the shape `AIFormat` names, as JSON.
    var structured: @Sendable (_ format: AIFormat, _ instructions: String, _ prompt: String) async throws -> String = { _, _, _ in "{}" }
}

/// What the on-device model fills in for Review Draft. The page checks each one against the note.
@Generable struct AIFindings: Codable, Sendable {
    @Generable struct Item: Codable, Sendable {
        @Guide(description: "One of assumption, undefinedTerm, contradiction, duplicate, counterargument, noAcceptance, needsEvidence")
        var kind: String
        @Guide(description: "A short name for the problem")
        var title: String
        @Guide(description: "The exact words from the draft")
        var quote: String
        @Guide(description: "Why this is a problem, in one sentence")
        var explanation: String
        @Guide(description: "One of high, medium, low")
        var sure: String
    }

    var findings: [Item]
}

extension OnDeviceBackend {
    static func reason(for availability: SystemLanguageModel.Availability) -> AIUnavailable? {
        switch availability {
        case .available: nil
        case .unavailable(.deviceNotEligible): .deviceNotEligible
        case .unavailable(.appleIntelligenceNotEnabled): .appleIntelligenceOff
        case .unavailable: .modelNotReady
        }
    }

    /// The real model. A new session per run, since one session's transcript would fill its window.
    static let system = OnDeviceBackend(
        availability: { reason(for: SystemLanguageModel.default.availability) },
        respond: { instructions, prompt in
            AsyncThrowingStream { continuation in
                let task = Task {
                    do {
                        let session = LanguageModelSession(instructions: instructions)
                        for try await snapshot in session.streamResponse(to: prompt) { continuation.yield(snapshot.content) }
                        continuation.finish()
                    } catch {
                        continuation.finish(throwing: error)
                    }
                }
                continuation.onTermination = { _ in task.cancel() }
            }
        },
        tokens: { text in
            if #available(macOS 26.4, *), let count = try? await SystemLanguageModel.default.tokenCount(for: text) { return count }
            return OnDeviceProvider.estimate(text)
        },
        structured: { format, instructions, prompt in
            let session = LanguageModelSession(instructions: instructions)
            switch format {
            case .findings:
                let reply = try await session.respond(to: prompt, generating: AIFindings.self)
                return String(decoding: try JSONEncoder().encode(reply.content), as: UTF8.self)
            case .checks:
                let reply = try await session.respond(to: prompt, generating: AIChecks.self)
                return String(decoding: try JSONEncoder().encode(reply.content), as: UTF8.self)
            case .imageText:
                // The on-device model reads no images on macOS 26, so Describe Image runs only on Claude (M41.7).
                throw CocoaError(.featureUnsupported)
            }
        }
    )
}

/// What the on-device model fills in for Check Against. The page checks each quote against the note.
@Generable struct AIChecks: Codable, Sendable {
    @Generable struct Item: Codable, Sendable {
        @Guide(description: "The checklist item, in its own words")
        var item: String
        @Guide(description: "One of pass, fail, cannotTell")
        var status: String
        @Guide(description: "The exact words from the draft that show it, or nothing when the draft leaves it out")
        var quote: String
        @Guide(description: "Why, in one sentence")
        var explanation: String
    }

    var checks: [Item]
}

/// Runs a request on Apple's model (SPEC "AI"). Nothing leaves the Mac.
struct OnDeviceProvider: AIProvider {
    let backend: OnDeviceBackend
    /// Asked only when a piece cannot fit, so a run that fits never touches the Keychain.
    var hasClaudeKey: @Sendable () -> Bool = { false }

    func availability() async -> AIUnavailable? {
        backend.availability()
    }

    /// One session per piece, since a session's transcript counts against its window. The replies
    /// join in order, and a failure keeps what arrived.
    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        let backend = backend
        let hasClaudeKey = hasClaudeKey
        return AsyncThrowingStream { continuation in
            let task = Task {
                if let format = request.format {
                    await Self.runStructured(format, request, backend, continuation)
                    return
                }
                // Context repeats in every piece, so it comes out of each piece's room.
                let room = AISplitter.maxWords - request.context.reduce(0) { $0 + AISplitter.words(in: $1.text) }
                guard let pieces = AISplitter.pieces(of: request.text, maxWords: room) else {
                    let tail = hasClaudeKey() ? ". Choose Claude in Settings for this one." : ""
                    continuation.yield(.finished(.failed("Too long for the on-device model\(tail)"), nil))
                    continuation.finish()
                    return
                }
                var (input, output) = (0, 0)
                do {
                    for piece in pieces {
                        let part = AIRequest(instructions: request.instructions, context: request.context, task: request.task, text: piece.body)
                        let prompt = Self.prompt(for: part)
                        var sent = ""
                        for try await reply in backend.respond(request.instructions, prompt) where reply.count > sent.count {
                            continuation.yield(.text(String(reply.dropFirst(sent.count))))
                            sent = reply
                        }
                        if !piece.gap.isEmpty { continuation.yield(.text(piece.gap)) }
                        input += await backend.tokens("\(request.instructions)\n\(prompt)")
                        output += await backend.tokens(sent)
                    }
                    continuation.yield(.finished(.done, AIUsage(input: input, output: output, cacheRead: 0)))
                } catch {
                    continuation.yield(.finished(Self.finish(for: error), nil))
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    /// A review reads the draft whole, so it cannot go piece by piece.
    private static func runStructured(_ format: AIFormat, _ request: AIRequest, _ backend: OnDeviceBackend, _ continuation: AsyncThrowingStream<AIEvent, Error>.Continuation) async {
        defer { continuation.finish() }
        let room = AISplitter.maxWords - request.context.reduce(0) { $0 + AISplitter.words(in: $1.text) }
        guard AISplitter.words(in: request.text) <= room else {
            continuation.yield(.finished(.failed("Too long for the on-device model"), nil))
            return
        }
        let sent = prompt(for: request)
        do {
            let reply = try await backend.structured(format, request.instructions, sent)
            continuation.yield(.text(reply))
            let usage = await AIUsage(input: backend.tokens("\(request.instructions)\n\(sent)"), output: backend.tokens(reply), cacheRead: 0)
            continuation.yield(.finished(.done, usage))
        } catch {
            continuation.yield(.finished(finish(for: error), nil))
        }
    }

    /// A chat's earlier turns go first as plain lines, since one session holds one prompt here (M41.3).
    static func prompt(for request: AIRequest) -> String {
        let earlier = request.history.isEmpty ? [] : ["Earlier in this chat:\n" + request.history.map { "\($0.role == .user ? "You" : "Margin"): \($0.text)" }.joined(separator: "\n")]
        return (earlier + request.context.map { "\($0.title):\n\($0.text)" } + [request.task, request.text].filter { !$0.isEmpty }).joined(separator: "\n\n")
    }

    /// Below macOS 26.4 the framework cannot count tokens, and four bytes to a token is near enough for an estimate.
    static func estimate(_ text: String) -> Int {
        (text.utf8.count + 3) / 4
    }

    static func finish(for error: Error) -> AIFinish {
        if error is CancellationError { return .cancelled }
        guard let failure = error as? LanguageModelSession.GenerationError else { return .failed(error.localizedDescription) }
        switch failure {
        case .exceededContextWindowSize: return .failed("Too long for the on-device model")
        case .guardrailViolation, .refusal: return .refused("The on-device model declined this text.")
        case .unsupportedLanguageOrLocale: return .failed("The on-device model does not read this language.")
        case .assetsUnavailable: return .failed(AIUnavailable.modelNotReady.sentence)
        case .rateLimited, .concurrentRequests: return .failed("The on-device model is busy. Try again.")
        default: return .failed(failure.localizedDescription)
        }
    }
}
