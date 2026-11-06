import Foundation
import FoundationModels

/// Apple's model, behind a seam so no test reaches it.
struct OnDeviceBackend: Sendable {
    var availability: @Sendable () -> AIUnavailable?
    /// The reply so far, longer with each element, as the framework streams it.
    var respond: @Sendable (_ instructions: String, _ prompt: String) -> AsyncThrowingStream<String, Error>
    var tokens: @Sendable (String) async -> Int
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
        }
    )
}

/// Runs a request on Apple's model (SPEC "AI"). Nothing leaves the Mac.
struct OnDeviceProvider: AIProvider {
    let backend: OnDeviceBackend

    func availability() async -> AIUnavailable? {
        backend.availability()
    }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        let prompt = Self.prompt(for: request)
        let backend = backend
        return AsyncThrowingStream { continuation in
            let task = Task {
                var sent = ""
                do {
                    for try await reply in backend.respond(request.instructions, prompt) where reply.count > sent.count {
                        continuation.yield(.text(String(reply.dropFirst(sent.count))))
                        sent = reply
                    }
                    let usage = await AIUsage(input: backend.tokens("\(request.instructions)\n\(prompt)"), output: backend.tokens(sent), cacheRead: 0)
                    continuation.yield(.finished(.done, usage))
                } catch {
                    continuation.yield(.finished(Self.finish(for: error), nil))
                }
                continuation.finish()
            }
            continuation.onTermination = { _ in task.cancel() }
        }
    }

    static func prompt(for request: AIRequest) -> String {
        (request.context.map { "\($0.title):\n\($0.text)" } + [request.task, request.text]).joined(separator: "\n\n")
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
