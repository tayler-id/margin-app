import Foundation

/// A project's Vale files (M24.531), found as Vale finds its config but from the note's folder,
/// since Margin has no working directory: the nearest `.vale.ini`, `_vale.ini` or `vale.ini` in
/// that folder or one above, and the rule and vocabulary files under its StylesPath.
enum ValeLookup {
    static let names = [".vale.ini", "_vale.ini", "vale.ini"]
    /// A file larger than this is passed over.
    static let largest = 1_048_576
    /// The most files, and bytes in all, sent from a StylesPath.
    static let mostFiles = 2_000
    static let mostBytes = 8 * 1_048_576

    static func find(note: URL, icloud: ICloudFile = .system) -> ValeFiles {
        var directory = note.deletingLastPathComponent().standardizedFileURL
        var climbed = [note.lastPathComponent]
        while true {
            for name in names {
                let file = directory.appendingPathComponent(name)
                guard let values = try? file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey]), values.isRegularFile == true else { continue }
                guard (values.fileSize ?? 0) <= largest else { return ValeFiles(problem: "\(name) is over 1 MB.") }
                guard icloud.isHere(file) else { return ValeFiles(problem: "\(name) is still downloading from iCloud.") }
                guard let text = text(of: file) else { return ValeFiles(problem: "\(name) is not UTF-8 text Margin can read.") }
                let styles = stylesPath(in: text).map { directory.appendingPathComponent($0, isDirectory: true).standardizedFileURL }
                return ValeFiles(ini: ValeIniFile(text: text, path: climbed.reversed().joined(separator: "/")), files: styles.map { files(under: $0, icloud: icloud) } ?? [])
            }
            let parent = directory.deletingLastPathComponent().standardizedFileURL
            if parent.path == directory.path { return ValeFiles(missing: true) }
            climbed.append(directory.lastPathComponent)
            directory = parent
        }
    }

    /// The StylesPath the file's pairs before its first section set, as written.
    static func stylesPath(in text: String) -> String? {
        for line in text.split(whereSeparator: \.isNewline) {
            let trimmed = line.trimmingCharacters(in: .whitespaces)
            if trimmed.hasPrefix("[") { return nil }
            let pair = trimmed.split(separator: "=", maxSplits: 1).map { $0.trimmingCharacters(in: .whitespaces) }
            if pair.count == 2, pair[0] == "StylesPath", !pair[1].isEmpty { return pair[1] }
        }
        return nil
    }

    /// The .yml, .yaml and .txt files under `root`, by their paths from it in order, passing over
    /// hidden ones, and stopping at the most files or bytes.
    static func files(under root: URL, icloud: ICloudFile = .system) -> [ValeFile] {
        let keys: [URLResourceKey] = [.isRegularFileKey, .fileSizeKey]
        guard let walk = FileManager.default.enumerator(at: root, includingPropertiesForKeys: keys, options: [.skipsHiddenFiles]) else { return [] }
        let base = root.standardizedFileURL.path + "/"
        var found: [(path: String, url: URL, size: Int)] = []
        for case let url as URL in walk where ["yml", "yaml", "txt"].contains(url.pathExtension.lowercased()) {
            let values = try? url.resourceValues(forKeys: Set(keys))
            guard values?.isRegularFile == true, let size = values?.fileSize, size <= largest else { continue }
            found.append((String(url.standardizedFileURL.path.dropFirst(base.count)), url, size))
        }
        var files: [ValeFile] = []
        var bytes = 0
        for file in found.sorted(by: { $0.path < $1.path }) {
            guard files.count < mostFiles, bytes + file.size <= mostBytes else { break }
            guard icloud.isHere(file.url), let text = text(of: file.url) else { continue }
            files.append(ValeFile(path: file.path, text: text))
            bytes += file.size
        }
        return files
    }

    /// A file's text as UTF-8, read only after its size was checked.
    private static func text(of url: URL) -> String? {
        guard let data = try? Data(contentsOf: url) else { return nil }
        return String(data: data, encoding: .utf8)
    }
}
