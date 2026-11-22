import CryptoKit
import Foundation

/// A folder of code a workspace reads from (M36.4, D50), by a name and its path.
struct Repository: Codable, Equatable, Sendable {
    var name: String
    var path: String
}

/// What a `repo:` link or a snippet's origin names: a repository, a file in it, and its lines.
struct RepositoryReference: Equatable, Sendable {
    var repository: String
    var path: String
    var lines: ClosedRange<Int>?

    init(repository: String, path: String, lines: ClosedRange<Int>?) {
        self.repository = repository
        self.path = path
        self.lines = lines
    }

    /// Reads `api/src/user.ts#L10-L20`: the repository's name, the file's path in it with its
    /// percent escapes decoded, and the lines, one or a range that does not run backward.
    init?(parsing text: String) {
        let parts = text.split(separator: "#", maxSplits: 1, omittingEmptySubsequences: false)
        let pathPart = String(parts.first ?? "")
        let decoded = pathPart.removingPercentEncoding ?? pathPart
        guard let slash = decoded.firstIndex(of: "/") else { return nil }
        let repository = String(decoded[..<slash])
        let path = String(decoded[decoded.index(after: slash)...])
        guard !repository.isEmpty, !path.isEmpty else { return nil }
        var lines: ClosedRange<Int>?
        if parts.count == 2 {
            let fragment = String(parts[1])
            guard let match = fragment.wholeMatch(of: /L(\d+)(?:-L(\d+))?/), let first = Int(match.1) else { return nil }
            let last = match.2.flatMap { Int($0) } ?? first
            guard first >= 1, first <= last else { return nil }
            lines = first...last
        }
        self.init(repository: repository, path: path, lines: lines)
    }
}

/// Reads a repository's files and never writes one. Nothing in Margin writes to a repository.
enum RepositoryRead {
    /// The file at `path` in the repository, when it is a file and it, and every link on the way to
    /// it, stays inside the repository's folder.
    static func file(in repository: Repository, path: String) -> URL? {
        guard !path.hasPrefix("/"), let root = real(repository.path) else { return nil }
        let candidate = URL(fileURLWithPath: repository.path, isDirectory: true).appendingPathComponent(path).path
        guard let resolved = real(candidate), resolved.hasPrefix(root + "/") else { return nil }
        var directory: ObjCBool = false
        guard FileManager.default.fileExists(atPath: resolved, isDirectory: &directory), !directory.boolValue else { return nil }
        return URL(fileURLWithPath: resolved)
    }

    /// The path with every link and `..` resolved, as the kernel reads it, or nil when it is not there.
    static func real(_ path: String) -> String? {
        path.withCString { realpath($0, nil) }.map { pointer in
            defer { free(pointer) }
            return String(cString: pointer)
        }
    }

    /// The text's lines `range`, counted from 1, joined by line breaks, or all of them for nil, or nil
    /// when the range runs past the end.
    static func lines(of text: String, _ range: ClosedRange<Int>?) -> String? {
        var all = text.replacingOccurrences(of: "\r\n", with: "\n").components(separatedBy: "\n")
        if all.last == "" { all.removeLast() }
        guard let range else { return all.joined(separator: "\n") }
        guard range.lowerBound >= 1, range.upperBound <= all.count else { return nil }
        return all[(range.lowerBound - 1)...(range.upperBound - 1)].joined(separator: "\n")
    }

    static func lineCount(of text: String) -> Int {
        lines(of: text, nil).map { $0.isEmpty ? 0 : $0.components(separatedBy: "\n").count } ?? 0
    }

    /// The first 12 hex digits of the text's SHA-256, which a snippet records (D50).
    static func sha(_ text: String) -> String {
        String(SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined().prefix(12))
    }
}
