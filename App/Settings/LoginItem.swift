import Foundation
import OSLog
import ServiceManagement

/// Whether Margin opens at login. The app uses SMAppService. Tests and runs with their own notes
/// folder use a stand-in, so a build outside /Applications never registers itself.
@MainActor protocol LoginItem: AnyObject {
    var isEnabled: Bool { get }
    /// Registered, and waiting for the user to allow it in System Settings.
    var awaitsApproval: Bool { get }
    func setEnabled(_ on: Bool) throws
}

@MainActor final class SystemLoginItem: LoginItem {
    /// SMAppService's calls, so a test can stand in for them.
    struct Service {
        var register: @MainActor () throws -> Void
        var unregister: @MainActor () throws -> Void
        var status: @MainActor () -> SMAppService.Status = { SMAppService.mainApp.status }
        static let mainApp = Service(register: { try SMAppService.mainApp.register() }, unregister: { try SMAppService.mainApp.unregister() })
    }

    enum Refusal: LocalizedError, Equatable {
        case notInApplications
        var errorDescription: String? { "Launch at login works once Margin is in the Applications folder." }
    }

    private let bundle: URL
    private let service: Service

    init(bundle: URL = Bundle.main.bundleURL, service: Service = .mainApp) {
        self.bundle = bundle
        self.service = service
    }

    var isEnabled: Bool { service.status() == .enabled }
    var awaitsApproval: Bool { service.status() == .requiresApproval }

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

    /// Turning it on registers only the copy in /Applications, so a build elsewhere never adds itself
    /// to the user's login items. Turning it off is always allowed.
    func setEnabled(_ on: Bool) throws {
        guard on else { return try service.unregister() }
        guard LoginItemDefault.isInstalled(bundle) else { throw Refusal.notInApplications }
        try service.register()
    }
}

@MainActor final class MemoryLoginItem: LoginItem {
    private(set) var isEnabled = false
    var awaitsApproval = false
    func setEnabled(_ on: Bool) throws { isEnabled = on }
}

enum LoginItemDefault {
    /// What Settings says under the switch once it is on.
    /// A registration that waits for approval reads as off, so the words say where to allow it (M8-P3-2).
    @MainActor static func sentence(for item: any LoginItem) -> String? {
        item.awaitsApproval ? "Allow Margin in System Settings, under General and then Login Items." : nil
    }

    static func isInstalled(_ bundle: URL) -> Bool {
        bundle.standardizedFileURL.path.hasPrefix("/Applications/")
    }

    /// The first launch from /Applications turns launch at login on, once. Settings and the status
    /// item menu turn it off, and it stays off.
    @MainActor static func applyOnce(to item: any LoginItem, settings: AppSettings, bundle: URL) {
        guard !settings.loginItemDefaulted, isInstalled(bundle) else { return }
        // One that fails is tried again at the next launch (M8-P3-2).
        do {
            try item.setEnabled(true)
            settings.loginItemDefaulted = true
        } catch {
            Logger(subsystem: "com.tayler.margin", category: "login").error("could not turn on launch at login: \(String(describing: error), privacy: .public)")
        }
    }
}
