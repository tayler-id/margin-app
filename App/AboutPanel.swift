import AppKit

/// What About Margin shows under the name (M39.F3).
enum AboutPanel {
    /// The version, then the commit in the parentheses that would otherwise repeat it, since the build
    /// number is the version (M39.F2).
    static func options(info: [String: Any]) -> [NSApplication.AboutPanelOptionKey: Any] {
        let version = info["CFBundleShortVersionString"] as? String ?? ""
        let commit = info["MarginGitSHA"] as? String ?? ""
        return [.applicationVersion: version, .version: commit == "unknown" ? "" : commit]
    }
}
