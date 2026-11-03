import Foundation
import OSLog
import ServiceManagement

/// Whether Margin opens at login. The app uses SMAppService. Tests and runs with their own notes
/// folder use a stand-in, so a build outside /Applications never registers itself.
@MainActor protocol LoginItem: AnyObject {
    var isEnabled: Bool { get }
    func setEnabled(_ on: Bool) throws
}

@MainActor final class SystemLoginItem: LoginItem {
    var isEnabled: Bool { SMAppService.mainApp.status == .enabled }

    /// SMAppService's own word for the state, for the log.
    var status: String {
        switch SMAppService.mainApp.status {
        case .enabled: "enabled"
        case .notRegistered: "not registered"
        case .requiresApproval: "requires approval"
        case .notFound: "not found"
        @unknown default: "unknown"
        }
    }

    func setEnabled(_ on: Bool) throws {
        if on { try SMAppService.mainApp.register() } else { try SMAppService.mainApp.unregister() }
    }
}

@MainActor final class MemoryLoginItem: LoginItem {
    private(set) var isEnabled = false
    func setEnabled(_ on: Bool) throws { isEnabled = on }
}

enum LoginItemDefault {
    /// The first launch from /Applications turns launch at login on, once. Settings and the status
    /// item menu turn it off, and it stays off.
    @MainActor static func applyOnce(to item: any LoginItem, settings: AppSettings, bundle: URL) {
        guard !settings.loginItemDefaulted, bundle.standardizedFileURL.path.hasPrefix("/Applications/") else { return }
        settings.loginItemDefaulted = true
        do {
            try item.setEnabled(true)
        } catch {
            Logger(subsystem: "com.tayler.margin", category: "login").error("could not turn on launch at login: \(String(describing: error), privacy: .public)")
        }
    }
}
