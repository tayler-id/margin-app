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

    func begin() {
        interval = (signposter.beginInterval("panel open"), .now)
    }

    func opened(_ window: NSWindow, focused: Bool) {
        guard interval != nil else { return }
        guard window.isKeyWindow, focused, let view = window.contentView else {
            interval = nil
            waiter?.resume(throwing: NotFocused())
            waiter = nil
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
        waiter?.resume(returning: (ContinuousClock.now - start) / .milliseconds(1))
        waiter = nil
    }

    /// Runs `click`, which must lead to begin() and opened(), and returns the milliseconds measured.
    func measure(_ click: () -> Void) async throws -> Double {
        try await withCheckedThrowingContinuation { continuation in
            waiter = continuation
            click()
            Task { @MainActor [weak self] in
                try? await Task.sleep(for: .seconds(2))
                guard let self, let waiter = self.waiter else { return }
                self.waiter = nil
                self.interval = nil
                self.link?.invalidate()
                waiter.resume(throwing: TimedOut())
            }
        }
    }
}
#endif
