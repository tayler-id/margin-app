import Foundation

/// One `.md` file in `.margin/commands/`: a `# Title` line, then the prompt (SPEC "AI").
struct AISavedCommand: Equatable, Sendable {
    let file: String
    let title: String
    let prompt: String
    /// Why it cannot run, in words for the user.
    var problem: String?
    /// The model it names in its front matter, if any (M41.19).
    var model: String?

    var id: String { "\(Self.prefix)\(file)" }
    var row: SavedCommandRow { SavedCommandRow(id: id, title: title, problem: problem) }

    static let prefix = "ai.saved."

    static func read(root: URL) -> [AISavedCommand] {
        let folder = root.appendingPathComponent(".margin/commands")
        guard let names = try? FileManager.default.contentsOfDirectory(atPath: folder.path) else { return [] }
        return names
            .filter { !$0.hasPrefix(".") && ($0 as NSString).pathExtension.lowercased() == "md" }
            .sorted { $0.localizedStandardCompare($1) == .orderedAscending }
            .compactMap { name in
                let file = folder.appendingPathComponent(name)
                var isFolder: ObjCBool = false
                guard FileManager.default.fileExists(atPath: file.path, isDirectory: &isFolder), !isFolder.boolValue else { return nil }
                return parse(file: name, text: try? String(contentsOf: file, encoding: .utf8))
            }
    }

    static func parse(file: String, text: String?) -> AISavedCommand {
        func broken(_ reason: String) -> AISavedCommand {
            AISavedCommand(file: file, title: "\(file) (broken)", prompt: "", problem: "\(file) \(reason)")
        }
        guard let text else { return broken("is not UTF-8 text.") }
        var lines = text.split(omittingEmptySubsequences: false, whereSeparator: \.isNewline).drop { $0.allSatisfy(\.isWhitespace) }
        // M41.19: front matter before the title may name the command's model.
        var model: String?
        if lines.first?.trimmingCharacters(in: .whitespaces) == "---", let close = lines.dropFirst().firstIndex(where: { $0.trimmingCharacters(in: .whitespaces) == "---" }) {
            for line in lines[lines.index(after: lines.startIndex)..<close] where line.hasPrefix("model:") {
                let value = line.dropFirst("model:".count).trimmingCharacters(in: .whitespaces)
                model = value.trimmingCharacters(in: CharacterSet(charactersIn: "\"'"))
            }
            lines = lines[lines.index(after: close)...].drop { $0.allSatisfy(\.isWhitespace) }
        }
        guard let first = lines.first, first.hasPrefix("# ") else { return broken("needs a # title on its first line.") }
        let title = first.dropFirst(2).trimmingCharacters(in: .whitespaces)
        guard !title.isEmpty else { return broken("needs a # title on its first line.") }
        let prompt = lines.dropFirst().joined(separator: "\n").trimmingCharacters(in: .whitespacesAndNewlines)
        guard !prompt.isEmpty else { return broken("has no prompt under its title.") }
        return AISavedCommand(file: file, title: title, prompt: prompt, model: model.flatMap { $0.isEmpty ? nil : $0 })
    }
}
