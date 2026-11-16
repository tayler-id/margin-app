import AppKit
import Sparkle

/// The update Margin offers, which the footer and the status item's menu show as a button (M39.8).
struct UpdateOffer: Equatable, Sendable {
    let version: String
    var title: String { "Update to \(version)" }
}

/// Updates through Sparkle (M39.8). Sparkle checks the feed once a day. A background app should not
/// put a window over the user's work, so Margin takes Sparkle's gentle reminders and shows a button
/// instead, and the button opens Sparkle's own window, which installs the update.
@MainActor final class Updates: NSObject, SPUUpdaterDelegate, SPUStandardUserDriverDelegate {
    private(set) var offer: UpdateOffer?
    var onChange: (UpdateOffer?) -> Void = { _ in }
    /// Made on first use, so a test that never starts it makes no updater.
    private lazy var controller = SPUStandardUpdaterController(startingUpdater: false, updaterDelegate: self, userDriverDelegate: self)

    func start() {
        controller.startUpdater()
    }

    /// Whether Sparkle checks once a day, the Settings switch.
    var checksDaily: Bool {
        get { controller.updater.automaticallyChecksForUpdates }
        set { controller.updater.automaticallyChecksForUpdates = newValue }
    }

    /// Check for Updates… and the Update button both open Sparkle's window, which installs.
    @objc func checkForUpdates(_ sender: Any?) {
        controller.checkForUpdates(sender)
    }

    func found(version: String) {
        let next = UpdateOffer(version: version)
        guard offer != next else { return }
        offer = next
        onChange(next)
    }

    func skipped() {
        guard offer != nil else { return }
        offer = nil
        onChange(nil)
    }

    nonisolated var supportsGentleScheduledUpdateReminders: Bool { true }

    nonisolated func standardUserDriverShouldHandleShowingScheduledUpdate(_ update: SUAppcastItem, andInImmediateFocus immediateFocus: Bool) -> Bool { false }

    nonisolated func standardUserDriverWillHandleShowingUpdate(_ handleShowingUpdate: Bool, forUpdate update: SUAppcastItem, state: SPUUserUpdateState) {
        guard !handleShowingUpdate else { return }
        let version = update.displayVersionString
        MainActor.assumeIsolated { found(version: version) }
    }

    func updater(_ updater: SPUUpdater, userDidMake choice: SPUUserUpdateChoice, forUpdate updateItem: SUAppcastItem, state: SPUUserUpdateState) {
        if choice == .skip { skipped() }
    }
}
