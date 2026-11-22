import Foundation

/// A language a fenced block may run in (M35, D46), by the fence's first word.
enum CodeLanguage: String, Codable, Sendable, CaseIterable {
    case python, javascript, zsh, bash, swift

    init?(fence: String) {
        switch fence.lowercased() {
        case "python", "py": self = .python
        case "javascript", "js": self = .javascript
        case "zsh", "shell": self = .zsh
        case "bash", "sh": self = .bash
        case "swift": self = .swift
        default: return nil
        }
    }

    var title: String {
        switch self {
        case .python: "Python"
        case .javascript: "JavaScript"
        case .zsh, .bash: "Shell"
        case .swift: "Swift"
        }
    }

    var fileName: String {
        switch self {
        case .python: "main.py"
        case .javascript: "main.js"
        case .zsh, .bash: "main.sh"
        case .swift: "main.swift"
        }
    }
}

/// What a run gave back.
struct CodeOutput: Equatable, Sendable {
    var stdout: String
    var stderr: String
    /// The exit status, nil when the run was stopped or timed out.
    var status: Int32?
    var stoppedBy: Stop?
    var stdoutCut = false
    var stderrCut = false
    var milliseconds = 0

    enum Stop: String, Codable, Equatable, Sendable { case user, clock }
}
