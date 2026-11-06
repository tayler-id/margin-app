import Foundation

/// A provider that plays back `events`, for tests and for the perf probe that streams into a proposal.
struct FakeProvider: AIProvider {
    var unavailable: AIUnavailable?
    var events: [AIEvent]

    func availability() async -> AIUnavailable? {
        unavailable
    }

    func stream(_ request: AIRequest) -> AsyncThrowingStream<AIEvent, Error> {
        let events = events
        return AsyncThrowingStream { continuation in
            for event in events { continuation.yield(event) }
            continuation.finish()
        }
    }
}
