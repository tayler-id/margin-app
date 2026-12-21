import Foundation

/// The version Margin says it is (M40.F9). Main builds as the next version from the day a release
/// goes to Apple, so a build from main reads one version ahead of the newest release. Only the
/// archive `make archive` builds for a release says `MarginReleased` YES in its Info.plist.
enum AppVersion {
    static func isRelease(info: [String: Any]) -> Bool {
        info["MarginReleased"] as? String == "YES"
    }

    /// "0.1.10" in a release, and "0.1.10 (not released)" in every other build.
    static func name(info: [String: Any]) -> String {
        let version = info["CFBundleShortVersionString"] as? String ?? ""
        if version.isEmpty || isRelease(info: info) { return version }
        return "\(version) (not released)"
    }
}
