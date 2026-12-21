import Foundation

/// The notes folder's agent instruction files (M24.57), hidden folders among them: CLAUDE.md,
/// CLAUDE.local.md, AGENTS.md and GEMINI.md in any folder, and the rules, skills and subagents
/// of `.claude`, the rules of `.cursor` and the instructions of `.github`, as their agents' docs
/// name them on 2026-11-14.
enum AgentFiles {
    /// A file larger than this is named but not read.
    static let largest = 1_048_576
    static let mostFiles = 500
    /// Folders the search does not enter, since no agent reads instructions from them.
    static let passedOver: Set<String> = [".git", "node_modules", ".obsidian", ".trash", ".margin-snapshots", ".margin-backups"]

    static func isAgentFile(_ path: String) -> Bool {
        let parts = path.split(separator: "/").map(String.init)
        guard let name = parts.last else { return false }
        if ["CLAUDE.md", "CLAUDE.local.md", "AGENTS.md", "GEMINI.md"].contains(name) { return true }
        /// The index just past the first place `folders` stand in the path, in order.
        func after(_ folders: [String]) -> Int? {
            guard parts.count > folders.count else { return nil }
            for start in 0...(parts.count - folders.count - 1) where Array(parts[start..<start + folders.count]) == folders { return start + folders.count }
            return nil
        }
        if after([".claude", "rules"]) != nil, name.hasSuffix(".md") { return true }
        if let at = after([".claude", "skills"]), parts.count == at + 2, name == "SKILL.md" { return true }
        if let at = after([".claude", "agents"]), parts.count == at + 1, name.hasSuffix(".md") { return true }
        if after([".cursor", "rules"]) != nil, name.hasSuffix(".mdc") || name.hasSuffix(".md") { return true }
        if parts.count >= 2, parts[parts.count - 2] == ".github", name == "copilot-instructions.md" { return true }
        if after([".github", "instructions"]) != nil, name.hasSuffix(".instructions.md") { return true }
        return false
    }

    /// The instruction files under `root` by path, each read as UTF-8, and those over 1 MB by path
    /// alone, passing over the folders no agent reads from, at most `mostFiles`.
    static func find(root: URL, icloud: ICloudFile = .system) -> AgentFileList {
        let keys: [URLResourceKey] = [.isRegularFileKey, .isDirectoryKey, .fileSizeKey]
        guard let walk = FileManager.default.enumerator(at: root, includingPropertiesForKeys: keys) else { return AgentFileList(files: [], tooBig: []) }
        let base = root.standardizedFileURL.path + "/"
        var files: [AgentFile] = []
        var tooBig: [String] = []
        for case let url as URL in walk {
            let values = try? url.resourceValues(forKeys: Set(keys))
            if values?.isDirectory == true {
                if passedOver.contains(url.lastPathComponent) { walk.skipDescendants() }
                continue
            }
            let path = String(url.standardizedFileURL.path.dropFirst(base.count))
            guard values?.isRegularFile == true, isAgentFile(path) else { continue }
            guard (values?.fileSize ?? 0) <= largest else {
                tooBig.append(path)
                continue
            }
            guard icloud.isHere(url), let data = try? Data(contentsOf: url), let text = String(data: data, encoding: .utf8) else { continue }
            files.append(AgentFile(path: path, text: text))
            if files.count == mostFiles { break }
        }
        return AgentFileList(files: files.sorted { $0.path < $1.path }, tooBig: tooBig.sorted())
    }
}
