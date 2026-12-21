import AppKit

/// Show in Dock (M39.6): Margin as an ordinary app with a Dock icon, or in the menu bar alone. The
/// menu bar can hide a status item behind the notch, so the Dock icon starts on.
@MainActor final class DockPresence {
    private let settings: AppSettings
    /// Sets the app's activation policy. Tests replace it, so the test runner keeps its own.
    var setPolicy: @MainActor (NSApplication.ActivationPolicy) -> Void = { _ = NSApp.setActivationPolicy($0) }

    init(settings: AppSettings) {
        self.settings = settings
    }

    func apply() {
        setPolicy(settings.showInDock ? .regular : .accessory)
    }

    func set(_ on: Bool) {
        settings.showInDock = on
        apply()
    }
}
