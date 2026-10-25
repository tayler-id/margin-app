import Foundation

/// Launch arguments that Debug builds accept so tests can point Margin at a temporary notes folder.
struct LaunchOptions: Equatable, Sendable {
    var notesRoot: URL?

    init(arguments: [String]) {
        if let flag = arguments.firstIndex(of: "-MarginNotesRoot"), arguments.indices.contains(flag + 1) {
            notesRoot = URL(fileURLWithPath: arguments[flag + 1], isDirectory: true)
        }
    }
}

/// URLs that Debug builds accept so tests and tools can drive the panel without a click.
enum DebugCommand: Equatable, Sendable {
    case toggle

    init?(url: URL) {
        guard url.scheme == "margin" else { return nil }
        switch url.host() {
        case "toggle": self = .toggle
        default: return nil
        }
    }
}
