import Foundation

/// M38.F1: asks the editor page for an answer at each `interval` while `watching` says to, and calls
/// `hung` when one has waited past `limit`. An HTML block's script runs on the page's own thread, so
/// one that never yields leaves the page unable to answer anything.
@MainActor
final class PageWatchdog {
    struct Timing: Sendable {
        var interval: Duration
        var limit: Duration
        static let standard = Timing(interval: .seconds(2), limit: .seconds(5))
    }

    private let timing: Timing
    private let ping: @MainActor () async -> Void
    private let watching: @MainActor () -> Bool
    private let hung: @MainActor () -> Void
    private var loop: Task<Void, Never>?
    /// When the question still waiting was asked, and which one it was, so a late answer to an old one clears nothing.
    private var asked: (at: ContinuousClock.Instant, number: Int)?
    private var number = 0

    init(timing: Timing, ping: @escaping @MainActor () async -> Void, watching: @escaping @MainActor () -> Bool, hung: @escaping @MainActor () -> Void) {
        self.timing = timing
        self.ping = ping
        self.watching = watching
        self.hung = hung
    }

    func start() {
        guard loop == nil else { return }
        loop = Task { [weak self] in
            while !Task.isCancelled {
                guard let interval = self?.timing.interval else { return }
                try? await Task.sleep(for: interval)
                self?.tick()
            }
        }
    }

    func stop() {
        loop?.cancel()
        loop = nil
        asked = nil
    }

    /// The page loaded again, so nothing it was asked before is still waiting.
    func reset() {
        asked = nil
    }

    private func tick() {
        let clock = ContinuousClock()
        if let asked {
            guard clock.now - asked.at > timing.limit else { return }
            self.asked = nil
            hung()
            return
        }
        guard watching() else { return }
        number += 1
        let mine = number
        asked = (clock.now, mine)
        Task { [weak self] in
            await self?.ping()
            if self?.asked?.number == mine { self?.asked = nil }
        }
    }
}
