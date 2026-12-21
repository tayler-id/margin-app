#if PERF_PROBES
import AppKit
import OSLog
import QuartzCore

/// Measures one panel open, from the status item action to the first display link frame after
/// the panel is key with the search field focused. Also marks it as a signpost interval for
/// Instruments.
@MainActor final class PanelOpenProbe: NSObject {
    struct NotFocused: Error {}
    struct TimedOut: Error {}

    private let signposter = OSSignposter(subsystem: "com.tayler.margin", category: "panel")
    private var interval: (state: OSSignpostIntervalState, start: ContinuousClock.Instant)?
    private var link: CADisplayLink?
    private var waiter: CheckedContinuation<Double, any Error>?
    private var timeout: Task<Void, Never>?

    func begin() {
        interval = (signposter.beginInterval("panel open"), .now)
    }

    func opened(_ window: NSWindow, focused: Bool) {
        guard interval != nil else { return }
        guard window.isKeyWindow, focused, let view = window.contentView else {
            interval = nil
            finish(.failure(NotFocused()))
            return
        }
        link = view.displayLink(target: self, selector: #selector(frame(_:)))
        link?.add(to: .main, forMode: .common)
    }

    @objc private func frame(_ link: CADisplayLink) {
        link.invalidate()
        self.link = nil
        guard let (state, start) = interval else { return }
        signposter.endInterval("panel open", state)
        interval = nil
        finish(.success((ContinuousClock.now - start) / .milliseconds(1)))
    }

    /// Resumes the one waiting measurement and cancels its timeout, so a timeout left over from
    /// an earlier run can never fail a later one.
    private func finish(_ result: Result<Double, any Error>) {
        timeout?.cancel()
        timeout = nil
        waiter?.resume(with: result)
        waiter = nil
    }

    /// Runs `click`, which must lead to begin() and opened(), and returns the milliseconds measured.
    func measure(_ click: () -> Void) async throws -> Double {
        try await withCheckedThrowingContinuation { continuation in
            waiter = continuation
            timeout = Task { @MainActor [weak self] in
                guard (try? await Task.sleep(for: .seconds(2))) != nil, let self else { return }
                self.interval = nil
                self.link?.invalidate()
                self.finish(.failure(TimedOut()))
            }
            click()
        }
    }
}
#endif
