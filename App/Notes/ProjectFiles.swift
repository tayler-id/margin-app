import Foundation

/// A file inside the notes folder that a page check reads (M24.53), such as a front matter
/// schema or `.margin/frontmatter.json`. A path is from the notes folder, or from the note's
/// folder when it starts with `./` or `../`, and a path or a link that leads outside the notes
/// folder is refused.
enum ProjectFiles {
    /// A file larger than this is not read.
    static let largest = 1_048_576

    static func read(_ path: String, root: URL, note: NoteID, icloud: ICloudFile = .system) -> ProjectFile {
        let fromNote = path.hasPrefix("./") || path.hasPrefix("../")
        let base = fromNote ? root.appendingPathComponent(note.relativePath).deletingLastPathComponent() : root
        let file = base.appendingPathComponent(path).standardizedFileURL
        let outside = ProjectFile(problem: "Margin reads only files inside the notes folder.")
        guard file.path.hasPrefix(root.standardizedFileURL.path + "/") else { return outside }
        guard FileManager.default.fileExists(atPath: file.path) else { return ProjectFile(missing: true) }
        guard file.resolvingSymlinksInPath().path.hasPrefix(root.resolvingSymlinksInPath().path + "/") else { return outside }
        let values = try? file.resourceValues(forKeys: [.isRegularFileKey, .fileSizeKey])
        guard values?.isRegularFile == true else { return ProjectFile(problem: "\(path) is not a file.") }
        guard (values?.fileSize ?? 0) <= largest else { return ProjectFile(problem: "\(path) is over 1 MB.") }
        guard icloud.isHere(file) else { return ProjectFile(problem: "\(path) is still downloading from iCloud.") }
        guard let data = try? Data(contentsOf: file), let text = String(data: data, encoding: .utf8) else { return ProjectFile(problem: "\(path) is not UTF-8 text.") }
        return ProjectFile(text: text)
    }
}
