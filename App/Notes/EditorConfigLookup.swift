import Foundation

/// The .editorconfig files that apply to a note's folder (M24.52), as the EditorConfig spec finds
/// them: from the folder upward, stopping after one whose preamble says root = true or at the
/// file system's root.
enum EditorConfigLookup {
    /// A file larger than this is passed over.
    static let largest = 1_048_576

    /// Each file from `folder` upward, nearest first, with `folder`'s path from that file's own
    /// folder. A file that is not UTF-8 is passed over.
    static func find(from folder: URL, icloud: ICloudFile = .system) -> [FoundEditorConfig] {
        var found: [FoundEditorConfig] = []
        var directory = folder.standardizedFileURL
        var climbed: [String] = []
        while true {
            let file = directory.appendingPathComponent(".editorconfig")
            if let values = try? file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]), values.isRegularFile == true, (values.fileSize ?? 0) <= largest,
               icloud.isHere(file), let data = try? Data(contentsOf: file), let text = String(data: data, encoding: .utf8) {
                found.append(FoundEditorConfig(text: text, folder: climbed.reversed().joined(separator: "/")))
                if declaresRoot(text) { break }
            }
            let parent = directory.deletingLastPathComponent().standardizedFileURL
            if parent.path == directory.path { break }
            climbed.append(directory.lastPathComponent)
            directory = parent
        }
        return found
    }

    /// Whether the text's preamble, the pairs before its first section, says root = true, in any case.
    static func declaresRoot(_ text: String) -> Bool {
        for line in text.split(whereSeparator: \.isNewline) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("[") { return false }
            let pair = trimmed.split(separator: "=", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespaces).lowercased() }
            if pair.count == 2, pair[0] == "root" { return pair[1] == "true" }
        }
        return false
    }
}
