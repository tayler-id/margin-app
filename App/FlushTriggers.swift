import Foundation
import IOKit.pwr_mgt

/// Tells Margin the system is about to sleep, and holds sleep until Margin calls the closure it
/// is handed.
@MainActor protocol SleepGate: AnyObject {
    var onWillSleep: ((@escaping @MainActor () -> Void) -> Void)? { get set }
}

/// Flushes the open note before the panel orders out and before the system sleeps. Sleep waits
/// for the write, and each flush step gives up after 1 s, so sleep is held about 2 s at most.
@MainActor func flushBeforeCloseAndSleep(model: AppModel, panel: PanelController, sleep: SleepGate) {
    panel.beforeClose = { await model.flush() }
    sleep.onWillSleep = { allow in
        Task {
            await model.flush(timeout: .seconds(1))
            allow()
        }
    }
}

/// The system's sleep notifications through IORegisterForSystemPower.
@MainActor final class SystemSleepGate: SleepGate {
    // IOKit/IOMessage.h builds these with the iokit_common_msg macro, which Swift does not import.
    static let canSystemSleep: natural_t = 0xE000_0270
    static let systemWillSleep: natural_t = 0xE000_0280

    var onWillSleep: ((@escaping @MainActor () -> Void) -> Void)?
    private let allowChange: @MainActor (io_connect_t, Int) -> Void
    private var rootPort: io_connect_t = 0
    private var notifier: io_object_t = 0
    private var port: IONotificationPortRef?

    init(allowChange: @escaping @MainActor (io_connect_t, Int) -> Void = { _ = IOAllowPowerChange($0, $1) }) {
        self.allowChange = allowChange
    }

    /// Starts listening on the main run loop. Returns false if IOKit refused. A registered gate is
    /// retained for the life of the process, so IOKit never calls back into a freed one.
    func register() -> Bool {
        guard rootPort == 0 else { return true }
        rootPort = IORegisterForSystemPower(Unmanaged.passRetained(self).toOpaque(), &port, { refcon, _, messageType, argument in
            guard let refcon else { return }
            let gate = Unmanaged<SystemSleepGate>.fromOpaque(refcon).takeUnretainedValue()
            MainActor.assumeIsolated { gate.handle(messageType, argument: Int(bitPattern: argument)) }
        }, &notifier)
        guard rootPort != 0, let port else { return false }
        CFRunLoopAddSource(CFRunLoopGetMain(), IONotificationPortGetRunLoopSource(port).takeUnretainedValue(), .commonModes)
        return true
    }

    /// Idle sleep is allowed at once, because the system sends will-sleep before it goes ahead.
    /// Will-sleep waits until Margin calls the closure, or goes ahead when nothing listens.
    func handle(_ messageType: natural_t, argument: Int) {
        switch messageType {
        case Self.canSystemSleep:
            allowChange(rootPort, argument)
        case Self.systemWillSleep:
            guard let onWillSleep else { return allowChange(rootPort, argument) }
            onWillSleep { [rootPort, allowChange] in allowChange(rootPort, argument) }
        default:
            break
        }
    }
}
