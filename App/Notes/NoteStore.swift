import Foundation

/// Reads and writes the notes under one root folder. Every path it hands out is a NoteID.
actor NoteStore {
    let root: URL
    let extensions: Set<String>
    let attachmentsFolder: String

    init(root: URL, extensions: Set<String> = ["md", "markdown"], attachmentsFolder: String = "attachments") {
        self.root = root
        self.extensions = extensions
        self.attachmentsFolder = attachmentsFolder
    }

    /// Lists every note under the root. Skips hidden files and folders (which covers .git,
    /// .obsidian and .trash), node_modules, the attachments folder at the root, packages and
    /// symlinks.
    func scan() throws -> [NoteMeta] {
        let keys: Set<URLResourceKey> = [.isDirectoryKey, .isRegularFileKey, .contentModificationDateKey, .fileSizeKey]
        guard let enumerator = FileManager.default.enumerator(at: root, includingPropertiesForKeys: Array(keys), options: [.skipsPackageDescendants]) else {
            throw CocoaError(.fileReadNoSuchFile, userInfo: [NSFilePathErrorKey: root.path])
        }
        let base = root.standardizedFileURL.resolvingSymlinksInPath().path + "/"
        var notes: [NoteMeta] = []
        for case let url as URL in enumerator {
            let name = url.lastPathComponent
            let values = try url.resourceValues(forKeys: keys)
            let path = url.standardizedFileURL.resolvingSymlinksInPath().path
            guard path.hasPrefix(base) else { continue }
            let relative = String(path.dropFirst(base.count)).precomposedStringWithCanonicalMapping
            if values.isDirectory == true {
                if name.hasPrefix(".") || name == "node_modules" || relative == attachmentsFolder { enumerator.skipDescendants() }
                continue
            }
            guard values.isRegularFile == true, !name.hasPrefix("."), extensions.contains(url.pathExtension.lowercased()) else { continue }
            let file = (relative as NSString)
            notes.append(NoteMeta(
                id: NoteID(relativePath: relative),
                title: (file.lastPathComponent as NSString).deletingPathExtension,
                folder: file.deletingLastPathComponent,
                modified: values.contentModificationDate ?? .distantPast,
                size: values.fileSize ?? 0
            ))
        }
        return notes
    }

    func read(_ id: NoteID) throws -> String {
        try String(contentsOf: root.appendingPathComponent(id.relativePath), encoding: .utf8)
    }
}

/// Where the notes live, or that the panel must ask, from a Debug override, the saved setting
/// and the home folder.
enum NotesLocation: Equatable, Sendable {
    case folder(URL)
    case ask(suggested: URL)

    static func resolve(override: URL?, saved: String?, home: URL) -> NotesLocation {
        if let override { return .folder(override) }
        if let saved, !saved.isEmpty { return .folder(URL(fileURLWithPath: saved, isDirectory: true)) }
        return .ask(suggested: home.appendingPathComponent("Documents/Margin", isDirectory: true))
    }
}
