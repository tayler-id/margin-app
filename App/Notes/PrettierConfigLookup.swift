import Foundation

/// The nearest Prettier config from a note's folder upward (M24.521), as Prettier 3.9.10's own
/// search finds it: in each folder, the first of its config names that is there, where a package
/// file counts only when it has a prettier key, and the first folder with one wins.
enum PrettierConfigLookup {
    /// A file larger than this is not read.
    static let largest = 1_048_576

    /// Prettier 3.9.10's config names, in the order its search tries them in each folder.
    static let names = [
        "package.json", "package.yaml", ".prettierrc", ".prettierrc.json", ".prettierrc.yml", ".prettierrc.yaml", ".prettierrc.json5",
        ".prettierrc.js", "prettier.config.js", ".prettierrc.ts", "prettier.config.ts", ".prettierrc.mjs", "prettier.config.mjs",
        ".prettierrc.mts", "prettier.config.mts", ".prettierrc.cjs", "prettier.config.cjs", ".prettierrc.cts", "prettier.config.cts", ".prettierrc.toml",
    ]

    /// A script config is named and never read, since Margin runs no project's code.
    static func isScript(_ name: String) -> Bool {
        ["js", "ts", "mjs", "mts", "cjs", "cts"].contains((name as NSString).pathExtension)
    }

    static func find(from folder: URL, icloud: ICloudFile = .system) -> FoundPrettierConfig? {
        var directory = folder.standardizedFileURL
        var climbed: [String] = []
        while true {
            let from = climbed.reversed().joined(separator: "/")
            for name in names {
                let file = directory.appendingPathComponent(name)
                guard let values = try? file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]), values.isRegularFile == true else { continue }
                if isScript(name) { return FoundPrettierConfig(name: name, text: "", folder: from) }
                guard icloud.isHere(file) else { return FoundPrettierConfig(name: name, text: "", folder: from, problem: "\(name) is still downloading from iCloud.") }
                guard (values.fileSize ?? 0) <= largest, let data = try? Data(contentsOf: file), let text = String(data: data, encoding: .utf8) else {
                    return FoundPrettierConfig(name: name, text: "", folder: from, problem: "Margin could not read \(name).")
                }
                if name == "package.json", !hasPrettierKey(data) { continue }
                if name == "package.yaml", !text.split(whereSeparator: \.isNewline).contains(where: { $0.hasPrefix("prettier:") }) { continue }
                return FoundPrettierConfig(name: name, text: text, folder: from)
            }
            let parent = directory.deletingLastPathComponent().standardizedFileURL
            if parent.path == directory.path { return nil }
            climbed.append(directory.lastPathComponent)
            directory = parent
        }
    }

    private static func hasPrettierKey(_ data: Data) -> Bool {
        guard let object = try? JSONSerialization.jsonObject(with: data) as? [String: Any] else { return false }
        return object["prettier"] != nil
    }
}
