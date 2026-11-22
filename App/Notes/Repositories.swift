#if os(macOS)
import AppKit
#endif
import CryptoKit
import Foundation
import UniformTypeIdentifiers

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

    /// The most of a file Margin reads for a snippet or for Affected Docs…, 10 MB, past any source file
    /// a snippet quotes and short of a dump or a build product that would fill memory (M36.F4).
    static let largest = 10 * 1024 * 1024

    static func isTooLarge(_ file: URL) -> Bool {
        ((try? file.resourceValues(forKeys: [.fileSizeKey]))?.fileSize ?? 0) > largest
    }

    /// The file's text, or nil when it is past `largest` or is not UTF-8.
    static func text(of file: URL) -> String? {
        isTooLarge(file) ? nil : try? String(contentsOf: file, encoding: .utf8)
    }

    /// The first 12 hex digits of the text's SHA-256, which a snippet records (D50).
    static func sha(_ text: String) -> String {
        String(SHA256.hash(data: Data(text.utf8)).map { String(format: "%02x", $0) }.joined().prefix(12))
    }
}

/// A snippet in a note: the origin and hash its fence records, and its opening line, counted from 1 (M36.5).
struct FoundSnippet: Equatable, Sendable {
    var origin: String
    var sha: String
    var line: Int
}

/// A `repo:` link in a note, and its line, counted from 1.
struct FoundLink: Equatable, Sendable {
    var target: String
    var line: Int
}

enum SnippetScan {
    /// Each fence whose info string holds `origin=` and `sha=`, as Insert Snippet from Repository… writes one.
    static func snippets(in text: String) -> [FoundSnippet] {
        rows(in: text).compactMap { row in
            guard let info = row.opens else { return nil }
            let words = info.split(whereSeparator: \.isWhitespace)
            let value = { (key: String) in words.first { $0.hasPrefix(key) }.map { String($0.dropFirst(key.count)) } }
            guard let origin = value("origin="), let sha = value("sha="), !origin.isEmpty, !sha.isEmpty else { return nil }
            return FoundSnippet(origin: origin, sha: sha, line: row.number)
        }
    }

    /// Each Markdown link to `repo:` outside fenced code and inline code, in order.
    static func links(in text: String) -> [FoundLink] {
        rows(in: text).flatMap { row -> [FoundLink] in
            guard !row.inside, row.opens == nil else { return [] }
            return withoutCodeSpans(row.text).matches(of: /\]\(repo:([^)\s]+)\)/).map { FoundLink(target: String($0.1), line: row.number) }
        }
    }

    /// The line with each inline code span blanked: a run of backticks up to the next run of the same length.
    static func withoutCodeSpans(_ line: Substring) -> String {
        var out = ""
        var rest = line[...]
        while let open = rest.firstIndex(of: "`") {
            let run = rest[open...].prefix { $0 == "`" }
            out += rest[..<open]
            var search = run.endIndex
            var closed: Range<Substring.Index>?
            while closed == nil, let next = rest[search...].firstIndex(of: "`") {
                let candidate = rest[next...].prefix { $0 == "`" }
                if candidate.count == run.count { closed = next..<candidate.endIndex } else { search = candidate.endIndex }
            }
            guard let closed else {
                out += run
                rest = rest[run.endIndex...]
                continue
            }
            out += String(repeating: " ", count: rest[open..<closed.upperBound].count)
            rest = rest[closed.upperBound...]
        }
        return out + rest
    }

    /// The line counted from 1 that holds the text exactly, nearest `line`, as the page counts offsets
    /// to its start, or nil when no line holds it.
    static func offset(of source: String, near line: Int, in text: String) -> Int? {
        var start = 0
        var best: (distance: Int, offset: Int)?
        for (index, row) in text.components(separatedBy: "\n").enumerated() {
            let trimmed = row.hasSuffix("\r") ? String(row.dropLast()) : row
            if trimmed == source, best.map({ abs(index + 1 - line) < $0.distance }) ?? true { best = (abs(index + 1 - line), start) }
            start += row.utf16.count + 1
        }
        return best?.offset
    }

    /// Each line with its number, whether it sits inside a fence, and an opening fence's info string.
    /// A fence opens with three or more backticks or tildes indented at most three spaces, and closes
    /// with a run of the same mark at least as long, as CommonMark has it.
    static func rows(in text: String) -> [(number: Int, text: Substring, inside: Bool, opens: Substring?)] {
        var fence: (mark: Character, size: Int)?
        var found: [(number: Int, text: Substring, inside: Bool, opens: Substring?)] = []
        for (index, raw) in text.split(separator: "\n", omittingEmptySubsequences: false).enumerated() {
            let line = raw.hasSuffix("\r") ? raw.dropLast() : raw
            let indent = line.prefix { $0 == " " }.count
            let body = line.dropFirst(indent)
            let mark = body.first
            let size = body.prefix { $0 == mark }.count
            if let open = fence {
                let closes = indent <= 3 && mark == open.mark && size >= open.size && body.dropFirst(size).allSatisfy { $0 == " " || $0 == "\t" }
                if closes { fence = nil }
                found.append((index + 1, line, true, nil))
                continue
            }
            if indent <= 3, let mark, mark == "`" || mark == "~", size >= 3 {
                let info = body.dropFirst(size).trimmingCharacters(in: .whitespaces)[...]
                if !(mark == "`" && info.contains("`")) {
                    fence = (mark, size)
                    found.append((index + 1, line, false, info))
                    continue
                }
            }
            found.append((index + 1, line, false, nil))
        }
        return found
    }
}

/// Affected Docs… (M36.5, D51): each snippet whose source changed or went and each `repo:` link
/// whose file went, read from the notes and the repositories, writing neither.
enum AffectedScan {
    /// `marked` holds the notes the index marks as naming a repository, the only ones read (M36.F4).
    static func rows(among notes: [NoteMeta], marked: Set<NoteID>, store: NoteStore, repositories: [Repository]) async -> [AffectedRow] {
        let ordered = notes.filter { marked.contains($0.id) }.sorted { $0.id.relativePath.localizedStandardCompare($1.id.relativePath) == .orderedAscending }
        enum Source { case gone, unread, text(String) }
        var files: [String: Source] = [:]
        let read = { (repository: Repository, path: String) -> Source in
            let key = repository.name + "/" + path
            if let held = files[key] { return held }
            let source: Source = RepositoryRead.file(in: repository, path: path).map { file in RepositoryRead.text(of: file).map { .text($0) } ?? .unread } ?? .gone
            files[key] = source
            return source
        }
        var found: [AffectedRow] = []
        for meta in ordered {
            // Most notes name no repository, so only these are scanned line by line.
            guard let text = try? await store.peek(meta.id).text, text.contains("origin=") || text.contains("repo:") else { continue }
            let lines = text.split(separator: "\n", omittingEmptySubsequences: false).map { $0.hasSuffix("\r") ? String($0.dropLast()) : String($0) }
            var rows: [AffectedRow] = []
            let add = { (line: Int, kind: AffectedRow.Kind, origin: String) in
                rows.append(AffectedRow(note: meta.id.relativePath, title: meta.title, line: line, kind: kind, origin: origin, source: lines.indices.contains(line - 1) ? lines[line - 1] : ""))
            }
            for snippet in SnippetScan.snippets(in: text) {
                guard let reference = RepositoryReference(parsing: snippet.origin) else { continue }
                guard let repository = repositories.first(where: { $0.name == reference.repository }) else {
                    add(snippet.line, .repository, snippet.origin)
                    continue
                }
                // A file past the size limit, or not text, is there but unread, so it is neither changed nor gone.
                guard case .text(let file) = read(repository, reference.path) else {
                    if case .gone = read(repository, reference.path) { add(snippet.line, .gone, snippet.origin) }
                    continue
                }
                guard let current = RepositoryRead.lines(of: file, reference.lines) else {
                    add(snippet.line, .lines, snippet.origin)
                    continue
                }
                if RepositoryRead.sha(current) != snippet.sha.lowercased() { add(snippet.line, .changed, snippet.origin) }
            }
            for link in SnippetScan.links(in: text) {
                guard let reference = RepositoryReference(parsing: link.target) else { continue }
                guard let repository = repositories.first(where: { $0.name == reference.repository }) else {
                    add(link.line, .repository, link.target)
                    continue
                }
                if case .gone = read(repository, reference.path) { add(link.line, .link, link.target) }
            }
            found += rows.sorted { $0.line < $1.line }
        }
        return found
    }
}

/// What Margin asks Launch Services when a `repo:` link opens a file (M36.F1). Tests give stand-ins.
struct LaunchServices: Sendable {
    var defaultApp: @Sendable (URL) -> URL?
    var plainTextApps: @Sendable () -> [URL]
    var plainTextApp: @Sendable () -> URL?
}

/// How a `repo:` link's file opens.
enum RepoOpening: Equatable, Sendable {
    case open(app: URL)
    case reveal
}

#if os(macOS)
extension LaunchServices {
    static let system = LaunchServices(
        defaultApp: { NSWorkspace.shared.urlForApplication(toOpen: $0) },
        plainTextApps: { NSWorkspace.shared.urlsForApplications(toOpen: .plainText) },
        plainTextApp: { NSWorkspace.shared.urlForApplication(toOpen: .plainText) }
    )
}
#endif

enum RepoOpen {
    /// Types whose app runs them when it opens them, besides apps and executables.
    static let launching: Set<String> = ["com.sun.java-archive", "com.apple.installer-package-archive", "com.apple.installer-meta-package", "com.apple.terminal.settings"]

    /// Text opens in the app macOS opens it with when that app also opens plain text, which an editor
    /// does and Terminal does not, and otherwise in the app that opens plain text, so opening a script
    /// shows it and never runs it. Anything else that would launch shows in Finder.
    static func opening(_ file: URL, apps: LaunchServices) -> RepoOpening {
        let values = try? file.resourceValues(forKeys: [.isDirectoryKey, .isPackageKey, .isExecutableKey, .contentTypeKey])
        if values?.isDirectory == true || values?.isPackage == true { return .reveal }
        let type = values?.contentType ?? UTType(filenameExtension: file.pathExtension)
        if let type, type.conforms(to: .text) {
            let editors = Set(apps.plainTextApps().map(\.standardizedFileURL))
            if let app = apps.defaultApp(file), editors.contains(app.standardizedFileURL) { return .open(app: app) }
            return apps.plainTextApp().map { .open(app: $0) } ?? .reveal
        }
        if values?.isExecutable == true { return .reveal }
        if let type, [UTType.executable, .application, .bundle, .package].contains(where: type.conforms(to:)) || launching.contains(type.identifier) { return .reveal }
        return apps.defaultApp(file).map { .open(app: $0) } ?? .reveal
    }
}
