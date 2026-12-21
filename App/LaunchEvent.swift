import AppKit

/// Whether a launch opens Margin's window (M40.5). Opening Margin from Applications or Finder shows
/// it, as Automic Vault does, and a launch at login leaves Margin in the menu bar.
enum LaunchEvent {
    /// macOS marks a launch at login on the launch's Apple event, which is how the LaunchAtLogin
    /// package reads it too.
    static func launchedAtLogin(_ event: NSAppleEventDescriptor?) -> Bool {
        guard let event, event.eventID == AEEventID(kAEOpenApplication) else { return false }
        return event.paramDescriptor(forKeyword: AEKeyword(keyAEPropData))?.enumCodeValue == OSType(keyAELaunchedAsLogInItem)
    }

    /// What a launch was, which decides whether it opens the window.
    enum Launch: String, Equatable {
        case opened = "opened, so the window opens"
        case atLogin = "at login, so no window opens"
        case isolated = "isolated, so no window opens"
    }

    /// Tests and make shot run isolated, and each opens the window itself when it means to.
    static func launch(isolated: Bool, event: NSAppleEventDescriptor?) -> Launch {
        isolated ? .isolated : launchedAtLogin(event) ? .atLogin : .opened
    }

    static func opensWindow(isolated: Bool, event: NSAppleEventDescriptor?) -> Bool {
        launch(isolated: isolated, event: event) == .opened
    }
}
