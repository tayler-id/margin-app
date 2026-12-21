import Foundation

/// What a notes folder says about AI, from `.margin/ai.md` and `.margin/ai.json` (SPEC "AI").
struct AIWorkspace: Equatable, Sendable {
    var instructions: String?
    var excluded: [String] = []
    /// The model each built-in command names, by its id (M41.19).
    var models: [String: String] = [:]
    /// The notes folder the rules were read from.
    var root: URL?

    /// How much a chat turn may read with Margin's note tools (M50.9).
    struct Reads: Equatable, Sendable {
        var rounds: Int
        var words: Int
    }

    /// Five rounds and 8,000 words a turn unless `.margin/ai.json` says otherwise.
    var reads = Reads(rounds: 5, words: 8000)

    /// Whether the note's path inside the folder runs through a symbolic link.
    private static func throughLink(_ path: String, in root: URL) -> Bool {
        let file = root.resolvingSymlinksInPath().appendingPathComponent(path).standardizedFileURL
        return file.resolvingSymlinksInPath().path != file.path
    }

    /// Two readings hold the same rules whatever folder each was read from.
    static func == (lhs: AIWorkspace, rhs: AIWorkspace) -> Bool {
        lhs.instructions == rhs.instructions && lhs.excluded == rhs.excluded && lhs.problem == rhs.problem && lhs.reads == rhs.reads
    }
    /// Why `.margin/ai.json` could not be read. The file may be all that keeps a note out, so
    /// every run stops until it reads.
    var problem: String?

    static func read(root: URL) -> AIWorkspace {
        let folder = root.appendingPathComponent(".margin")
        var workspace = AIWorkspace()
        workspace.root = root
        if let text = try? String(contentsOf: folder.appendingPathComponent("ai.md"), encoding: .utf8),
           !text.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            workspace.instructions = text
        }
        let file = folder.appendingPathComponent("ai.json")
        guard FileManager.default.fileExists(atPath: file.path) else { return workspace }
        switch rules(in: file) {
        case .success(let rules):
            workspace.excluded = rules.excluded
            workspace.models = rules.models
            workspace.reads = rules.reads
        case .failure(let problem): workspace.problem = problem.sentence
        }
        return workspace
    }

    private struct Problem: Error { let sentence: String }

    private static func rules(in file: URL) -> Result<(excluded: [String], models: [String: String], reads: Reads), Problem> {
        guard let data = try? Data(contentsOf: file) else { return .failure(Problem(sentence: ".margin/ai.json could not be read.")) }
        guard let json = try? JSONSerialization.jsonObject(with: data) else { return .failure(Problem(sentence: ".margin/ai.json is not valid JSON.")) }
        let list = Problem(sentence: ".margin/ai.json needs exclude to be a list of folders.")
        guard let fields = json as? [String: Any] else { return .failure(list) }
        // A misspelled key would otherwise let the folder it names reach AI.
        if let unknown = fields.keys.sorted().first(where: { !["exclude", "models", "reads"].contains($0) }) {
            return .failure(Problem(sentence: ".margin/ai.json has a field Margin does not know: \(unknown)."))
        }
        var models: [String: String] = [:]
        if let value = fields["models"] {
            guard let named = value as? [String: String] else {
                return .failure(Problem(sentence: ".margin/ai.json needs models to name a model for each command, such as {\"ai.summarize\": \"gpt-6-luna\"}."))
            }
            models = named
        }
        var reads = Reads(rounds: 5, words: 8000)
        if let value = fields["reads"] {
            guard let given = value as? [String: Any], let rounds = given["rounds"] as? Int, let words = given["words"] as? Int, rounds > 0, words > 0,
                  !(given["rounds"] is Bool), !(given["words"] is Bool) else {
                return .failure(Problem(sentence: ".margin/ai.json needs reads to give rounds and words as whole numbers above 0."))
            }
            reads = Reads(rounds: rounds, words: words)
        }
        guard let value = fields["exclude"] else { return .success(([], models, reads)) }
        guard let folders = value as? [String] else { return .failure(list) }
        return .success((folders.map(tidy).filter { !$0.isEmpty }, models, reads))
    }

    private static func tidy(_ path: String) -> String {
        path.split(separator: "/").filter { $0 != "." }.joined(separator: "/")
    }

    /// This Mac's folders ignore case. Swift's `==` already treats both accent spellings as one.
    private static func parts(of path: String) -> [String] {
        path.split(separator: "/").map { $0.lowercased() }
    }

    /// Why every note stays out of AI while the folder's rules cannot be read.
    var paused: String? {
        problem.map { "AI is paused for this folder. \($0)" }
    }

    /// Why this note stays out of AI, in words for the user. Nil when it may go.
    func refusal(note: NoteID, text: String) -> String? {
        if let paused { return paused }
        // A scan never lists a link, so a note that is one was swapped in since, and its file may be a kept-out note's (M29-P3-2).
        if let root, Self.throughLink(note.relativePath, in: root) { return "\(note.relativePath) is a link to another file, so it stays out of AI." }
        let path = Self.parts(of: note.relativePath)
        if let folder = excluded.first(where: { path.starts(with: Self.parts(of: $0)) }) {
            return "\(folder) is kept out of AI by .margin/ai.json."
        }
        return Self.optsOut(text) ? "This note says ai: false, so it stays out of AI." : nil
    }

    /// The fence and the lines inside it, reading no further than the closing fence, since this runs on every note an agent touches.
    private static func frontMatter(of text: String) -> (fence: String, lines: [String])? {
        var fence: String?
        var lines: [String] = []
        var rest = text[...]
        while true {
            let end = rest.firstIndex(where: \.isNewline) ?? rest.endIndex
            let line = rest[..<end].trimmingCharacters(in: .whitespaces)
            if let fence {
                if line == fence { return (fence, lines) }
                lines.append(line)
            } else {
                guard line == "---" || line == "+++" else { return nil }
                fence = line
            }
            guard end < rest.endIndex else { return nil }
            rest = rest[rest.index(after: end)...]
        }
    }

    /// Whether the note's front matter says `ai: false`, in YAML or `ai = false` in TOML.
    static func optsOut(_ text: String) -> Bool {
        guard let (fence, lines) = frontMatter(of: text) else { return false }
        let separator: Character = fence == "---" ? ":" : "="
        return lines.contains { line in
            let halves = line.split(separator: separator, maxSplits: 1)
            guard halves.count == 2, halves[0].trimmingCharacters(in: .whitespaces).lowercased() == "ai" else { return false }
            let value = halves[1].prefix { $0 != "#" }.trimmingCharacters(in: CharacterSet(charactersIn: " \t\"'"))
            return ["false", "no", "off"].contains(value.lowercased())
        }
    }
}

/// Whether a run may go, and what goes with it.
enum AIPreparation: Equatable, Sendable {
    case ready([AIContextNote])
    case refused(String)

    /// What the page shows before anything leaves.
    var reply: AIPrepared {
        switch self {
        case .refused(let reason): AIPrepared(refusal: reason, context: [])
        case .ready(let notes):
            AIPrepared(context: notes.map {
                AIPreparedContext(title: $0.title, words: $0.text.split(whereSeparator: \.isWhitespace).count, bytes: $0.text.utf8.count)
            })
        }
    }
}
